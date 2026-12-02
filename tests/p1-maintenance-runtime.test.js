"use strict";

const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const { createFence } = require("../scripts/p1MaintenanceRuntime");

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + server.address().port;
}

test("all API origins are fenced before handler invocation, including webhook POST", async t => {
  const calls = [];
  const { publicServer, internalServer } = createFence((req, res) => {
    calls.push(req.url);
    res.end("backend");
  }, "p1-window-02");
  t.after(() => { publicServer.close(); internalServer.close(); });
  const external = await listen(publicServer);
  const internal = await listen(internalServer);
  for (const host of ["api.przemai.pl", "przemai-production.up.railway.app"]) {
    for (const [method, route] of [["GET", "/health"], ["POST", "/api/whatsapp/webhook"],
      ["POST", "/api/telegram/webhook"], ["OPTIONS", "/api/chat"], ["DELETE", "/api/chat/fixture"]]) {
      const response = await fetch(external + route, { method, headers: { Host: host } });
      assert.equal(response.status, 503);
      assert.equal(response.headers.get("x-przemai-maintenance"), "p1-window-02");
      assert.equal(response.headers.get("cache-control"), "no-store");
      await response.text();
    }
  }
  assert.deepEqual(calls, []);
  assert.equal((await fetch(internal + "/api/chat")).status, 200);
  assert.equal((await fetch(internal + "/api/chat", { method: "POST" })).status, 404);
  assert.equal((await fetch(internal + "/api/telegram/webhook")).status, 404);
  assert.deepEqual(calls, ["/api/chat"]);

  const control = "/__przemai_maintenance/";
  assert.equal((await fetch(external + control + "open", { method: "POST" })).status, 503);
  assert.equal((await fetch(internal + control + "open", { method: "POST" })).status, 204);
  assert.equal((await fetch(external + control + "close", { method: "POST" })).status, 404);
  assert.equal(await (await fetch(external + "/health")).text(), "backend");
  assert.equal((await fetch(internal + control + "close", { method: "POST" })).status, 204);
  assert.equal((await fetch(external + "/health")).status, 503);
  assert.deepEqual(await (await fetch(internal + control + "status")).json(),
    { windowId: "p1-window-02", closed: true, active: 0 });
});

test("a new runtime starts closed even after a prior instance was reopened", t => {
  const fence = createFence(() => assert.fail("backend ran"), "p1-window-02");
  t.after(() => { fence.publicServer.close(); fence.internalServer.close(); });
  return listen(fence.publicServer).then(async origin => {
    assert.equal((await fetch(origin + "/health")).status, 503);
  });
});

test("fence-only mode cannot open or execute the application", async t => {
  const { publicServer, internalServer } = createFence(
    () => assert.fail("backend ran"),
    "p1-window-02",
    { fenceOnly: true }
  );
  t.after(() => { publicServer.close(); internalServer.close(); });
  const external = await listen(publicServer);
  const internal = await listen(internalServer);
  assert.equal((await fetch(internal + "/__przemai_maintenance/open", { method: "POST" })).status, 409);
  assert.equal((await fetch(internal + "/api/chat")).status, 404);
  assert.equal((await fetch(external + "/health")).status, 503);
});
