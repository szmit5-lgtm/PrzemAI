"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");

const source = fs.readFileSync(path.join(__dirname, "../api/routes/whatsappRoutes.js"), "utf8");
function createHarness(env = { WHATSAPP_APP_SECRET: "test-only-secret",
  WHATSAPP_ORGANIZATION_ID: "dekonica-id", WHATSAPP_PHONE_NUMBER_ID: "meta-phone-id" }) {
  const posts = new Map();
  const records = new Map();
  const room = [];
  const prisma = {
    whatsAppOutbound: { updateMany: async () => ({ count: 0 }) },
    organization: { findFirst: async ({ where }) => where.id === "dekonica-id" && where.status === "ACTIVE" ? { id: where.id } : null },
    whatsAppMessage: { createMany: async ({ data }) => {
      if (records.has(data.externalMessageId)) return { count: 0 };
      records.set(data.externalMessageId, data);
      return { count: 1 };
    } }
  };
  prisma.$transaction = callback => callback(prisma);
  const router = { use() {}, get() {}, post(route, handler) { posts.set(route, handler); }, put() {} };
  const mocks = {
    express: { Router: () => router },
    crypto,
    "../../lib/prisma": prisma,
    "../middleware/verifyToken": (_req, _res, next) => next(),
    "../services/OrganizationService": {},
    "../services/RoomBridge": {
      isRoomCommand: require("../api/services/RoomBridge").isRoomCommand,
      receiveWhatsApp: async (_db, data, text, timestamp) => room.push({ data, text, timestamp })
    },
    "../services/WhatsAppChatService": { PAIRING: /^Pairing /, linkedUserId: async () => null },
    "../services/WhatsAppOutboundService": require("../api/services/WhatsAppOutboundService"),
    "../services/WhatsAppRoutineReply": require("../api/services/WhatsAppRoutineReply"),
    "../services/WhatsAppPolicy": { evaluateOutbound: () => ({}) }
  };
  vm.runInNewContext(source, {
    require(name) { if (!(name in mocks)) throw new Error("Unexpected dependency: " + name); return mocks[name]; },
    module: { exports: {} }, Buffer, process: { env },
    console: { error() {}, info() {} }
  }, { filename: "whatsappRoutes.js" });
  async function send(body, { signed = true } = {}) {
    const rawBody = Buffer.from(JSON.stringify(body));
    const signature = signed
      ? "sha256=" + crypto.createHmac("sha256", "test-only-secret").update(rawBody).digest("hex")
      : "sha256=" + "0".repeat(64);
    const response = {
      code: null, sendStatus(status) { this.code = status; return this; },
      status(status) { this.code = status; return this; },
      set() { return this; }, json() { return this; }
    };
    await posts.get("/webhook")({ body, rawBody, get: () => signature }, response);
    return response.code;
  }
  const message = (id = "wamid.ABC/+=123") => ({
    id, from: "48123456789", type: "text", text: { body: "Cześć" }, timestamp: "1795958400"
  });
  const payload = value => ({ object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: {
      metadata: { phone_number_id: "meta-phone-id" }, ...value
    } }] }] });
  return { send, records, message, payload, room };
}

test("signed WhatsApp messages with Meta base64-like IDs are stored once after retries", async () => {
  const h = createHarness();
  const delivery = h.payload({ messages: [h.message()] });
  assert.equal(await h.send(delivery), 200);
  assert.equal(await h.send(delivery), 200);
  assert.equal(h.records.size, 1);
  assert.equal(h.records.get("wamid.ABC/+=123").organizationId, "dekonica-id");
  assert.equal(h.records.get("wamid.ABC/+=123").text, "Cześć");
});

test("signed status-only webhook is acknowledged without creating a message", async () => {
  const h = createHarness();
  assert.equal(await h.send(h.payload({ statuses: [{ id: "wamid.ABC", status: "delivered" }] })), 200);
  assert.equal(h.records.size, 0);
});

test("incorrect signature is forbidden and wrong phone ID is not inserted", async () => {
  const h = createHarness();
  const delivery = h.payload({ messages: [h.message()] });
  assert.equal(await h.send(delivery, { signed: false }), 403);
  delivery.entry[0].changes[0].value.metadata.phone_number_id = "another-tenant-phone";
  assert.equal(await h.send(delivery), 200);
  assert.equal(h.records.size, 0);
});

test("webhook fails closed without an explicit organization/number binding", async () => {
  const h = createHarness({ WHATSAPP_APP_SECRET: "test-only-secret" });
  assert.equal(await h.send(h.payload({ messages: [h.message()] })), 503);
  assert.equal(h.records.size, 0);
});

test("signed direct project posts are routed once, with no draft or readable company inbox copy", async () => {
  const h = createHarness();
  const body = "/projekt m1 ?Podsumuj";
  const send = (id, changes, options) => h.send(h.payload({ messages: [
    { ...h.message(id), text: { body }, ...changes }
  ] }), options);
  assert.equal(await send("wamid.1", {}, { signed: false }), 403);
  assert.equal(await send("wamid.2", { context: { forwarded: true } }), 200);
  assert.equal(await send("wamid.3", { group_id: "group" }), 200);
  assert.equal(h.room.length, 0);
  assert.equal(await send("wamid.1"), 200);
  assert.equal(await send("wamid.1"), 200);
  assert.equal(h.room.length, 1);
  assert.equal(h.room[0].text, body);
  assert.equal(h.room[0].timestamp, 1795958400);
  assert.equal(h.room[0].data.organizationId, "dekonica-id");
  assert.equal(h.records.size, 3);
  for (const data of h.records.values()) {
    assert.equal(data.messageType, "project");
    assert.equal(data.text, null);
    assert.equal(data.metadata, undefined);
  }
});
