"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const service = {
  calls: [],
  async chat(userId, message, conversationId, { organizationId }) {
    this.calls.push({ userId, message, conversationId, organizationId });
    return { conversationId: "conversation-1", answer: "OK", message: { id: "message-1" } };
  }
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  const source = parent?.filename?.replaceAll("\\", "/") || "";
  if (source.endsWith("/api/controllers/ChatController.js") &&
      request === "../services/ChatService") return service;
  return originalLoad.call(this, request, parent, isMain);
};
let ChatController;
try {
  ChatController = require("../api/controllers/ChatController");
} finally {
  Module._load = originalLoad;
}

function response() {
  return {
    statusCode: 200, body: null, headers: {},
    set(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}
const controller = new ChatController();

test("chat rejects non-string and empty messages without calling AI", async () => {
  service.calls = [];
  for (const message of [null, "", "  ", { text: "hello" }, 123]) {
    const res = response();
    await controller.chat({ user: { id: "u1" }, body: { message } }, res);
    assert.equal(res.statusCode, 400);
  }
  assert.equal(service.calls.length, 0);
});

test("chat rejects overlong messages before invoking AI", async () => {
  service.calls = [];
  const res = response();
  await controller.chat({ user: { id: "u1" }, body: { message: "a".repeat(12001) } }, res);
  assert.equal(res.statusCode, 413);
  assert.equal(service.calls.length, 0);
});

test("chat rejects invalid conversation IDs", async () => {
  service.calls = [];
  const res = response();
  await controller.chat({ user: { id: "u1" }, body: { message: "test", conversationId: { id: "x" } } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(service.calls.length, 0);
});

test("chat uses authenticated user ID and valid conversation ID", async () => {
  service.calls = [];
  const res = response();
  await controller.chat({ user: { id: "u1" }, body: { message: "Czy są faktury?", conversationId: "c1", organizationId: "org1", userId: "other" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.answer, "OK");
  assert.deepEqual(service.calls, [{ userId: "u1", message: "Czy są faktury?", conversationId: "c1", organizationId: "org1" }]);
  assert.equal(res.headers["Cache-Control"], "private, no-store");
});

test("chat rejects invalid company scope before dispatch", async () => {
  service.calls = [];
  const res = response();
  await controller.chat({ user: { id: "u1" },
    body: { message: "Czy są faktury?", organizationId: { id: "org1" } } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(service.calls.length, 0);
});

test("WWW returns the shared AI policy failure without exposing provider details", async () => {
    const original = service.chat;
    try {
        service.chat = async () => { throw new Error("transport details", {
            cause: Object.assign(new Error("internal configuration"), { code: "AI_BUDGET_CONFIGURATION" })
        }); };
        const res = response();
        await controller.chat({ user: { id: "operator" }, body: { message: "Cześć" } }, res);
        assert.equal(res.statusCode, 503);
        assert.equal(res.body.code, "AI_BUDGET_CONFIGURATION");
        assert.match(res.body.error, /Konfiguracja limitów AI/);
        assert.equal(res.headers["Cache-Control"], "private, no-store");
    } finally { service.chat = original; }
});

test("WWW presents disabled chat separately from a spent allowance", async t => {
  const original = service.chat;
  t.after(() => { service.chat = original; });
  service.chat = async () => {
    throw new Error("SDK wrapper", { cause: { code: "AI_ADMIN_DISABLED" } });
  };
  const res = response();
  await controller.chat({ user: { id: "operator" }, body: { message: "Cześć" } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, "AI_ADMIN_DISABLED");
  assert.equal(res.body.error, "Czat jest wyłączony");
});
