"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { checkIsolation, validateEnvironment } = require("../scripts/checkP1Isolation");

const production = "7444444444444444444";
const restore = "7555555555555555555";
const isolation = {
  PRZEMAI_PRODUCTION_CLUSTER_ID: production,
  PRZEMAI_EXPECTED_CLUSTER_ID: restore,
  PRZEMAI_EXPECTED_DATABASE_NAME: "fixture_restore",
  PRZEMAI_RESTORE_MODE: "true",
  OPENAI_DAILY_REQUEST_LIMIT: "0",
  OPENAI_MONTHLY_BUDGET_PLN: "0"
};

test("restore preflight rejects inherited integration secrets and reused production identity", () => {
  assert.equal(validateEnvironment("restore-before", isolation), restore);
  assert.throws(() => validateEnvironment("restore-before",
    { ...isolation, PRZEMAI_EXPECTED_CLUSTER_ID: production }), /INVALID_CLUSTER_ATTESTATION/);
  for (const forbidden of [{ OPENAI_API_KEY: "mock" }, { TELEGRAM_WEBHOOK_AUTO_REGISTER: "true" },
    { WHATSAPP_AUTO_REPLY_ENABLED: "true" }]) {
    assert.throws(() => validateEnvironment("restore-after", { ...isolation, ...forbidden }),
      /RESTORE_EXTERNAL_INTEGRATIONS_NOT_ISOLATED/);
  }
});

test("an attested name cannot override an observed production cluster", async () => {
  let reads = 0;
  const db = { $transaction: callback => callback({
    $executeRaw: async ([query]) => assert.equal(query, "SET TRANSACTION READ ONLY"),
    $queryRaw: async () => { reads++; return [{ name: "fixture_restore", cluster: production }]; }
  }) };
  await assert.rejects(checkIsolation(db, "restore-before", isolation),
    /CONNECTED_DATABASE_DOES_NOT_MATCH_ATTESTATION/);
  assert.equal(reads, 1);
});

test("the worker cannot start against a copy or with tasks still in flight", async () => {
  const env = { ...isolation, PRZEMAI_EXPECTED_CLUSTER_ID: production,
    PRZEMAI_RESTORE_MODE: "false", PRZEMAI_WORKER_CUTOVER: "approved" };
  assert.throws(() => validateEnvironment("worker", { ...env, PRZEMAI_EXPECTED_CLUSTER_ID: restore }),
    /INVALID_CLUSTER_ATTESTATION/);
  let reads = 0;
  const db = { $transaction: callback => callback({
    $executeRaw: async () => {},
    $queryRaw: async () => ++reads === 1 ? [{ name: "fixture_restore", cluster: production }] : [{ running: 1 }]
  }) };
  await assert.rejects(checkIsolation(db, "worker", env), /PRODUCTION_QUEUE_HAS_IN_FLIGHT_WORK/);
  assert.equal(reads, 2);
});
