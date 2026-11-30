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

test("isolation diagnostics classify known Prisma failures and suppress provider text", () => {
  const { safeError } = require("../scripts/checkP1Isolation");
  assert.equal(safeError({ code: "P2010", meta: { code: "42501", message: "private" } }), "ISOLATION_DATABASE_PERMISSION");
  assert.equal(safeError({ code: "P2010", meta: { code: "42P01" } }), "ISOLATION_SCHEMA_INCOMPATIBLE");
  assert.equal(safeError({ code: "P2028" }), "ISOLATION_QUERY_TIMEOUT");
  assert.equal(safeError({ errorCode: "P1001" }), "ISOLATION_DATABASE_UNREACHABLE");
  assert.equal(safeError({ message: "PRIVATE_VALUE", code: "SECRET_TOKEN" }), "ISOLATION_CHECK_FAILED");
});

test("migration check rejects unknown, altered, unfinished and duplicate ledger entries", async () => {
  const { checkMigrations } = require("../scripts/preflightP1");
  const { readFileSync } = require("node:fs");
  const { createHash } = require("node:crypto");
  const name = "20261113225000_whatsapp_messages";
  const checksum = createHash("sha256").update(readFileSync(require.resolve("../prisma/migrations/" + name + "/migration.sql"))).digest("hex");
  const row = { name, checksum, finished: true };
  for (const [rows, code] of [
    [[{ ...row, name: "unknown" }], "MIGRATION_LEDGER_UNKNOWN_MIGRATION"],
    [[{ ...row, checksum: "altered" }], "MIGRATION_LEDGER_CHECKSUM_MISMATCH"],
    [[{ ...row, finished: false }], "MIGRATION_LEDGER_UNFINISHED"],
    [[row, row], "MIGRATION_LEDGER_DUPLICATE"]
  ]) {
    await assert.rejects(checkMigrations({ $queryRaw: async () => rows }, "before"), { message: code });
  }
});

test("ledger comparison reports CRLF and preflight accepts only equivalent line endings", async () => {
  const { matchingBytes, compareLedger } = require("../scripts/compareP1MigrationLedger");
  const { createHash } = require("node:crypto");
  const { execFileSync } = require("node:child_process");
  const candidate = "fd8abc556f5fb8c76f8abe19eb5fe3add15be1f3";
  const production = "198d58c5b96c3cde83424280443ed62d9be7cb0f";
  const name = "20261113225000_whatsapp_messages";
  const bytes = execFileSync("git", ["show", candidate + ":prisma/migrations/" + name + "/migration.sql"]);
  const crlf = bytes.toString().replace(/\r?\n/g, "\r\n");
  const checksum = createHash("sha256").update(crlf).digest("hex");
  assert.equal(matchingBytes(bytes, checksum), "CRLF");
  const result = compareLedger([{ name, checksum, finished: true }, { name: "private-name", finished: true }], candidate, production);
  assert.deepEqual(result.differences, [{ migration: name, candidateMatch: "CRLF", recordedMatch: "CRLF", historyMatch: null }]);
  assert.equal(result.unknown, 1);
  const { checkMigrations } = require("../scripts/preflightP1");
  const files = execFileSync("git", ["ls-tree", "-r", "--name-only", production, "prisma/migrations/"], { encoding: "utf8" })
    .trim().split("\n").filter(file => file.endsWith("/migration.sql"));
  const baseline = files.map(file => ({
    name: file.split("/")[2],
    checksum: createHash("sha256").update(execFileSync("git", ["show", production + ":" + file])).digest("hex"),
    finished: true
  }));
  const check = value => checkMigrations({
    $queryRaw: async () => baseline.map(row => row.name === name ? { ...row, checksum: value } : row)
  }, "before");
  const lf = createHash("sha256").update(bytes).digest("hex");
  assert.deepEqual(await check(checksum), await check(lf));
  const changedSql = createHash("sha256").update(crlf + "SELECT 1;\r\n").digest("hex");
  await assert.rejects(check(changedSql), { message: "MIGRATION_LEDGER_CHECKSUM_MISMATCH", migrations: [name] });

  assert.doesNotMatch(JSON.stringify(result), /private-name/);
});
