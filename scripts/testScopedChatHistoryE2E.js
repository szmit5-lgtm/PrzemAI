"use strict";

// Real Express + JWT + Prisma/PostgreSQL scoped-history acceptance test.
// Only disposable, local CI PostgreSQL is allowed. No paid calls or real data.
const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { once } = require("node:events");
const fixture = new URL(process.env.DATABASE_URL || "invalid:");
assert.equal(fixture.href, "postgresql://postgres:local-ci-only@127.0.0.1:5432/przemai_p0_e2e_ci");
assert.equal(process.env.NODE_ENV, "test");
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.OPENAI_API_KEY = "";
process.env.OPENAI_DAILY_REQUEST_LIMIT = "0";
process.env.OPENAI_MONTHLY_BUDGET_PLN = "0";

const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../lib/prisma");
const router = require("../api/routes/chatRoutes");
const chat = require("../api/services/ChatService");
// Every operation in this suite is read-only or must reject before any AI call.
chat.ai.ask = async () => { throw new Error("Unexpected AI invocation"); };

async function main() {
  const run = randomUUID();
  const user = async label => db.user.create({data: {email: label + "-" + run + "@example.test", password: "synthetic-fixture"}});
  const owner = await user("owner");
  const member = await user("member");
  const outsider = await user("outsider");
  const org = async label => db.organization.create({data: {
    name: label, slug: label + "-" + run,
    memberships: {create: [{userId: owner.id, role: "OWNER"}, {userId: member.id, role: "MEMBER"}]}
  }});
  const companyA = await org("test-company-a");
  const companyB = await org("test-company-b");
  const personal = {workspaceScope: "personal"};
  const a = {organizationId: companyA.id};
  const b = {organizationId: companyB.id};

  const thread = async (label, attrs, scopes) => db.chatConversation.create({data: {
    userId: owner.id, title: label, ...attrs,
    messages: {create: scopes.map((metadata, i) => ({
      role: i === 0 ? "user" : "assistant",
      content: label + "-message-" + i, ...(metadata != null && {metadata})
    }))}
  }});
  const privateThread = await thread("private-fixture", {}, [personal, personal]);
  const aThread = await thread("a-fixture", {}, [a, a]);
  const bThread = await thread("b-fixture", {}, [b, b]);
  const mixed = await thread("mixed-fixture", {}, [a,b]);
  const untagged = await thread("legacy-fixture", {}, [null,null]);
  const archived = await thread("archived-fixture", {archivedAt: new Date()}, [personal, personal]);
  const telegram = await thread("telegram-fixture", {channel:"TELEGRAM"}, [a,a]);
  const foreign = await thread("foreign-fixture", {userId: member.id}, [a,a]);

  const app = express();
  app.use(express.json());
  app.use("/api/chat", router);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/api/chat";
  const request = async (path, actor = owner, body) => {
    const response = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...(actor && {Authorization:"Bearer " + jwt.sign({id:actor.id}, process.env.JWT_SECRET, {expiresIn:"5m"})}),
        ...(body && {"Content-Type":"application/json"})
      },
      ...(body && {body:JSON.stringify(body)})
    });
    const data = await response.json();
    return {status:response.status, data, cache:response.headers.get("cache-control")};
  };
  let passed = 0;
  const checkList = async (path, id) => {
    const r = await request(path);
    assert.equal(r.status, 200);
    assert.equal(r.cache, "private, no-store");
    assert.deepEqual(r.data.conversations.map(x=>x.id), [id]);
    assert.deepEqual(Object.keys(r.data.conversations[0]).sort(), ["id","lastMessageAt","title"]);
    passed++;
  };
  const get = async (path, status, actor = owner, label) => {
    const r = await request(path, actor);
    assert.equal(r.status, status);
    if (status === 200) {
      assert.equal(r.cache, "private, no-store");
      assert.deepEqual(r.data.conversation.messages.map(row=>row.content).sort(), [label+"-message-0",label+"-message-1"]);
    } else {
      assert.equal(r.data.success,false);
      assert.equal(r.data.conversation,undefined);
      assert.equal(r.data.conversations,undefined);
    }
    passed++;
  };
  const aPath = id => "/history/company" + (id ? "/"+id:"") + "?organizationId="+companyA.id;
  const bPath = id => "/history/company" + (id ? "/"+id:"") + "?organizationId="+companyB.id;
  const snapshot = () => db.chatMessage.findMany({
    where:{conversationId:{in:[privateThread.id,aThread.id,bThread.id,mixed.id,untagged.id,archived.id,telegram.id,foreign.id]}},
    orderBy:{id:"asc"}
  });

  try {
    const before = await snapshot();
    await checkList("/history/personal", privateThread.id);
    await checkList(aPath(), aThread.id);
    await checkList(bPath(), bThread.id);
    await get("/history/personal/"+privateThread.id,200,owner,"private-fixture");
    await get(aPath(aThread.id),200,owner,"a-fixture");
    await get(bPath(bThread.id),200,owner,"b-fixture");
    for (const t of [aThread,bThread,mixed,untagged,archived,telegram,foreign]) await get("/history/personal/"+t.id,404);
    for (const t of [privateThread,bThread,mixed,untagged,archived,telegram,foreign]) await get(aPath(t.id),404);
    await get(aPath(aThread.id),404,member); // valid membership but wrong conversation owner
    await get(aPath(),403,outsider);
    await get(aPath(aThread.id),403,outsider);
    await get("/history/company",400);
    await get("/history/personal?organizationId="+companyA.id,400);
    await get("/history/personal",401,null);
    // Membership revocation must fail immediately, even for an existing thread.
    await db.organizationMembership.update({where:{organizationId_userId:{organizationId:companyA.id,userId:owner.id}},data:{status:"INACTIVE"}});
    await get(aPath(),403);
    await get(aPath(aThread.id),403);
    await checkList("/history/personal",privateThread.id);
    await checkList(bPath(),bThread.id);
    // Wrong-scope mutations must reject before persistence or AI.
    const rejected = [
      await request("/personal",owner,{message:"fixture",conversationId:bThread.id}),
      await request("/",owner,{message:"fixture",conversationId:privateThread.id,organizationId:companyB.id})
    ];
    for (const r of rejected) {assert.equal(r.status,404); assert.equal(r.data.success,false); passed++;}
    assert.deepEqual(await snapshot(), before);
    passed++;
    console.log("Scoped-history real PostgreSQL and HTTP:",passed,"assertion groups passed; no paid AI calls.");
  } finally {
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>db.$disconnect());
