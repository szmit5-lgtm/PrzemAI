"use strict";
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");

async function main() {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(url.hostname, "127.0.0.1");
  assert.match(url.pathname, /^\/przemai_p0_e2e_[a-z0-9_]+$/);
  const db = require("../lib/prisma");
  const express = require("express");
  const jwt = require("jsonwebtoken");
  process.env.JWT_SECRET = randomUUID();
  const app = express();
  app.use(express.json());
  app.use("/api/chat", require("../api/routes/chatRoutes"));
  app.use("/api/organizations", require("../api/routes/organizationRoutes"));
  const chat = require("../api/services/ChatService");
  let modelCalls = 0;
  chat.ai.ask = async () => { modelCalls++; throw Error("No provider in dashboard E2E"); };
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port;
    const makeUser = () => db.user.create({ data: { email: randomUUID() + "@example.test", password: "synthetic" } });
    const [owner, member, otherOwner] = await Promise.all([makeUser(), makeUser(), makeUser()]);
    const org = await db.organization.create({ data: { slug: "dekonica-" + randomUUID(), name: "Dekonica",
      memberships: { create: [{ userId: owner.id, role: "OWNER" }, { userId: member.id, role: "MEMBER" }] },
      financeLink: { create: { ownerUserId: owner.id, nip: "1234567890" } }
    } });
    const other = await db.organization.create({ data: { slug: "other-" + randomUUID(), name: "Obca firma",
      memberships: { create: { userId: otherOwner.id, role: "OWNER" } }
    } });
    const date = new Date("2024-11-21T00:00:00Z");
    const bank = await db.bankAccount.create({ data: { organizationId: org.id, iban: "PL00000000000000000000001234", label: "Rachunek testowy" } });
    await db.bankStatement.create({ data: { organizationId: org.id, bankAccountId: bank.id, statementNumber: "fixture",
      sourceHash: "fixture", closingBalance: "27331.52", periodEnd: date, importedByUserId: owner.id } });
    await db.financialDocument.createMany({ data: [
      { userId: owner.id, source: "KSEF", direction: "INCOMING", buyerNip: "1234567890", netAmount: "299", grossAmount: "367.77", issueDate: date },
      { userId: owner.id, source: "KSEF", direction: "OUTGOING", sellerNip: "1234567890", netAmount: "2050", grossAmount: "2521.50", issueDate: date },
      { userId: owner.id, source: "KSEF", direction: "OUTGOING", sellerNip: "9999999999", netAmount: "999991", issueDate: date }
    ] });
    const [mielno] = await Promise.all([
      db.organizationInvestment.create({ data: { organizationId: org.id, name: "Mielno", status: "IN_PROGRESS", progress: 43, assignedUserIds: [member.id] } }),
      db.organizationInvestment.create({ data: { organizationId: org.id, name: "Zgorzelec", status: "ON_HOLD" } }),
      db.organizationInvestment.create({ data: { organizationId: other.id, name: "Mielno poufne" } })
    ]);
    await db.task.create({ data: { userId: owner.id, source: "COMPANY", title: "Odbiór fundamentów",
      status: "DONE", tags: [], investmentId: mielno.id, investmentScoped: true, completedAt: date,
      metadata: { organizationId: org.id, result: "Protokół podpisany" } } });
    await db.organizationDocument.create({ data: { organizationId: org.id, name: "Raport Mielno.txt",
      contentType: "text/plain", sha256: randomUUID(), size: 8, content: Buffer.from("Protokol"), createdAt: date } });

    async function request(id, route, body) {
      const response = await fetch(base + route, { method: body ? "POST" : "GET",
        headers: { authorization: "Bearer " + jwt.sign({ id }, process.env.JWT_SECRET), "content-type": "application/json" },
        ...(body && { body: JSON.stringify(body) }) });
      return { status: response.status, data: await response.json() };
    }
    const path = "/api/organizations/" + org.id;
    const bankRead = await request(owner.id, path + "/bank/summary");
    const invoices = await request(owner.id, path + "/finance/summary");
    assert.equal(bankRead.status, 200);
    assert.equal(invoices.status, 200);
    assert.equal(invoices.data.data.count, 2);
    const question = "Przygotuj mi aktualne podsumowanie finansowe Dekoniki oraz status inwestycji w Mielnie i Zgorzelcu";
    const turn = { message: question, requestId: randomUUID() };
    const result = await request(owner.id, "/api/chat", turn);
    assert.equal(result.status, 200, JSON.stringify(result.data));
    const answer = result.data.answer;
    for (const part of [bankRead.data.data.accounts[0].balance, "2024-11-21", "KSeF: 2 faktur", "Zakupy", "Sprzedaż",
      "Mielno", "Zgorzelec", "Raport Mielno.txt", "Protokół podpisany"])
      assert.ok(answer.includes(part), "Missing " + part + ": " + answer);
    assert.doesNotMatch(answer, /999991|Mielno poufne/);
    assert.equal(modelCalls, 0);
    assert.equal((await request(owner.id, "/api/chat", turn)).data.answer, answer);
    const staff = await request(member.id, "/api/chat", { ...turn, requestId: randomUUID(), organizationId: org.id });
    assert.equal(staff.status, 200);
    assert.match(staff.data.answer, /Mielno/);
    assert.doesNotMatch(staff.data.answer, /Zgorzelec:|27331\.52|Raport Mielno\.txt/);
    assert.equal((await request(member.id, path + "/bank/summary")).status, 403);
    const denied = await request(member.id, "/api/chat", { ...turn, requestId: randomUUID(), organizationId: other.id });
    assert.notEqual(denied.status, 200);
    console.log("General Agent read the same bank and KSeF as the dashboard and scoped investments/documents/tasks from PostgreSQL.");
  } finally {
    server.close();
    await db.$disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
