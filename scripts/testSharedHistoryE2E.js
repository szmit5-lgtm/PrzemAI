"use strict";

const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createHmac, randomUUID } = require("node:crypto");

async function main() {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.match(url.pathname, /^\/przemai_p0_e2e_[a-z0-9_]+$/);
  assert.equal(url.search + url.hash, "");

  const db = require("../lib/prisma");
  const express = require("express");
  const jwt = require("jsonwebtoken");
  const app = express();
  process.env.JWT_SECRET = randomUUID();
  const secret = randomUUID();
  process.env.WHATSAPP_APP_SECRET = secret;
  process.env.WHATSAPP_PHONE_NUMBER_ID = "test-phone";
  process.env.WHATSAPP_HISTORY_LINK_ENABLED = "true";
  app.use(express.json({ verify: (req, _res, bytes) => { req.rawBody = Buffer.from(bytes); } }));
  app.use("/api/whatsapp", require("../api/routes/whatsappRoutes"));
  app.use("/api/telegram", require("../api/routes/telegramRoutes"));
  app.use("/api/history", require("../api/routes/historyRoutes"));
  app.use("/api/chat", require("../api/routes/chatRoutes"));
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    const [owner, other] = await Promise.all(["owner", "other"].map(role => db.user.create({
      data: { email: role + "-" + randomUUID() + "@example.test", password: "synthetic" }
    })));
    const org = await db.organization.create({ data: {
      name: "Link E2E", slug: "link-" + randomUUID(),
      memberships: { create: { userId: owner.id, role: "OWNER" } }
    } });
    process.env.WHATSAPP_ORGANIZATION_ID = org.id;
    const thread = await db.chatConversation.create({ data: {
      userId: owner.id, title: "Historia firmowa",
      messages: { create: { role: "user", content: "Tekst z WWW", createdAt: new Date(0), metadata: { organizationId: org.id } } }
    } });
    const contact = "48123456789";
    const authenticated = (user, route, method, body) => fetch(base + route, {
      method, headers: { Authorization: "Bearer " + jwt.sign({ id: user.id }, process.env.JWT_SECRET),
        "Content-Type": "application/json" }, body: body && JSON.stringify(body)
    });
    const webhook = (text, id = "wamid." + randomUUID(), from = contact, key = secret, attachment = {}) => {
      const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages",
        value: { metadata: { phone_number_id: "test-phone" }, messages: [{ id, from, timestamp: String(Math.floor(Date.now() / 1000) - 5), type: "text", text: { body: text }, ...attachment }] }
      }] }] });
      return fetch(base + "/whatsapp/webhook", { method: "POST", headers: {
        "Content-Type": "application/json", "X-Hub-Signature-256": "sha256=" + createHmac("sha256", key).update(body).digest("hex")
      }, body });
    };
    const link = "/whatsapp/organizations/" + org.id + "/history-link";
    const details = "/chat/" + thread.id + "?organizationId=" + org.id;
    const request = { conversationId: thread.id, contact };
    const isLinked = async user => {
      const result = await authenticated(user, link + "/status", "POST", request);
      assert.equal(result.status, 200);
      return (await result.json()).data.linked;
    };
    assert.equal((await authenticated(other, link, "POST", request)).status, 403);
    const pairing = await authenticated(owner, link, "POST", request);
    assert.equal(pairing.status, 201);
    const { data: { message: code } } = await pairing.json();
    assert.equal((await webhook(code, undefined, contact, "wrong-signature")).status, 403);
    assert.equal((await webhook(code, undefined, "48987654321")).status, 200);
    assert.equal(await isLinked(owner), false);
    assert.equal((await webhook("Przed powiązaniem")).status, 200);
    assert.equal((await webhook(code)).status, 200);
    assert.equal(await isLinked(owner), true);
    assert.equal(await isLinked(other), false);
    const delivery = "wamid." + randomUUID();
    for (let i = 0; i < 2; i++) assert.equal((await webhook("Tekst z WhatsApp", delivery)).status, 200);

    const { handleCommand } = require("../api/services/TelegramBridgeService");
    const telegramUserId = String(Number.parseInt(randomUUID().replace(/-/g, "").slice(0, 7), 16) + 1000);
    await db.history.create({ data: { userId: owner.id, type: "TELEGRAM_LINK", title: "Test",
      filename: "", report: { status: "LINKED", telegramUserId } } });
    const selection = { conversationId: thread.id, organizationId: org.id };
    assert.equal((await authenticated(other, "/telegram/thread", "POST", selection)).status, 403);
    assert.equal((await authenticated(owner, "/telegram/thread", "POST", selection)).status, 200);
    const telegramId = Number(telegramUserId);
    const reply = await handleCommand({ db, update: { message: {
      text: "Tekst z Telegrama", message_id: 1,
      from: { id: telegramId }, chat: { id: telegramId, type: "private" }
    } }, chat: async (userId, content, id, options) => {
      assert.equal(userId, owner.id);
      assert.equal(id, thread.id);
      assert.equal(options.organizationId, org.id);
      assert.equal(options.sharedWebThread, true);
      await db.chatMessage.create({ data: { conversationId: id, role: "user", content, metadata: { organizationId: org.id } } });
      return { answer: "Odpowiedź syntetyczna" };
    } });
    assert.equal(reply.text, "Odpowiedź syntetyczna");

    const response = await authenticated(owner, details, "GET");
    assert.equal(response.status, 200);
    const { conversation } = await response.json();
    assert.deepEqual(conversation.messages.map(item => item.content), ["Tekst z WWW", "Tekst z WhatsApp", "Tekst z Telegrama"]);
    assert.equal((await authenticated(other, details, "GET")).status, 403);
    assert.equal(await db.whatsAppMessage.count({ where: { organizationId: org.id } }), 1);
    assert.equal(conversation.messages[1].metadata.origin, "WHATSAPP");
    const chat = require("../api/services/ChatService");
    let generationCount = 0;
    chat.ai.ask = async ({ user }) => {
      generationCount++;
      for (const text of ["Tekst z WWW", "Tekst z WhatsApp", "Tekst z Telegrama"]) assert.ok(user.includes(text));
      return "Szkic syntetyczny do akceptacji.";
    };
    const privateSource = await db.history.findFirst({
      where: { userId: owner.id, type: "WHATSAPP_THREAD_INBOUND" }, select: { id: true }
    });
    assert.ok(privateSource);
    const analyses = await (await authenticated(owner, "/history", "GET")).json();
    assert.ok(analyses.items.every(item => item.id !== privateSource.id));
    assert.equal((await authenticated(owner, "/history/" + privateSource.id, "GET")).status, 404);

    const route = "/whatsapp/organizations/" + org.id + "/history-draft";
    const draftRequest = { conversationId: thread.id, turnId: conversation.messages[1].id };
    const draft = await authenticated(owner, route, "POST", draftRequest);
    assert.equal(draft.status, 200);
    const { data: first } = await draft.json();
    assert.equal(first.sent, false);
    const cached = await authenticated(owner, route, "POST", draftRequest);
    assert.deepEqual((await cached.json()).data, first);
    assert.equal(generationCount, 1);
    assert.equal((await authenticated(other, route, "POST", draftRequest)).status, 403);
    const readMedia = require("../api/services/WhatsAppMediaService");
    const actualReadMedia = readMedia.readMedia;
    const fixtures = [
      ["document", "application/pdf", "101"],
      ["image", "image/jpeg", "102"],
      ["audio", "audio/ogg", "103"]
    ];
    const resolved = [];
    readMedia.readMedia = async media => {
      const [kind, mime, id] = fixtures.find(entry => entry[2] === media.id);
      const buffer = Buffer.from((kind === "audio" ? "OggS" : kind === "image" ? "JPEG" : "%PDF") + "-------synthetic");
      return actualReadMedia(media, {
        token: "synthetic", fetchRequest: async target => {
          if (target.startsWith("https://graph.facebook.com/"))
            return Response.json({ url: "https://lookaside.fbsbx.com/" + id, mime_type: mime, file_size: buffer.length });
          assert.equal(target, "https://lookaside.fbsbx.com/" + id);
          return new Response(buffer);
        },
        extractor: async file => { resolved.push(kind); return { name: file.originalname, text: "Odczyt " + kind }; },
        transcriber: { async transcribe() { resolved.push(kind); return "Odczyt " + kind; } }
      });
    };
    for (const [kind, mime_type, id] of fixtures) {
      const caption = "Zsyntetyzowany temat " + kind;
      assert.equal((await webhook(null, undefined, contact, secret, { type: kind, [kind]: { id, mime_type, caption } })).status, 200);
      const latest = await (await authenticated(owner, details, "GET")).json();
      const turn = latest.conversation.messages.find(item => item.content === caption || item.content === "Załącznik WhatsApp: " + kind);
      assert.ok(turn);
      assert.equal((await authenticated(owner, route, "POST", { ...draftRequest, turnId: turn.id })).status, 200);
    }
    assert.deepEqual(resolved, ["document", "image", "audio"]);
    assert.equal(generationCount, 4);
    assert.equal(await db.whatsAppMessage.count({ where: { organizationId: org.id, direction: "OUTBOUND" } }), 0);
    assert.equal((await authenticated(owner, link, "DELETE", request)).status, 200);
    assert.equal(await isLinked(owner), false);
    assert.equal((await webhook("Tekst z WhatsApp", delivery)).status, 200);
    assert.equal((await webhook("Po odłączeniu")).status, 200);
    assert.equal(await db.whatsAppMessage.count({ where: { organizationId: org.id } }), 2);
    assert.equal(await db.chatMessage.count({ where: { conversationId: thread.id } }), 10);
    console.log("Shared history E2E: signed provider identity, scopes, shared-context draft and replay, revocation, no sends");
  } finally {
    await new Promise(resolve => server.close(resolve));
    await db.$disconnect();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
