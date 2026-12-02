"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { runCycle } = require("../scripts/runStagingWorkerCycle");

const env = {
  RAILWAY_PROJECT_ID: "8b898b94-7bca-4a34-af28-8f114d776825",
  RAILWAY_ENVIRONMENT_ID: "64404202-9c65-4076-a917-111e6448281a",
  RAILWAY_ENVIRONMENT_NAME: "staging",
  RAILWAY_SERVICE_ID: "1f155ed3-d2b7-4d65-b476-c040d02d8fa6",
  DATABASE_URL: "postgresql://test:test@postgres-vycl.railway.internal:5432/railway",
  KSEF_SYNC_ENABLED: "false",
  KSEF_DEHERUS_SYNC_ENABLED: "false",
  CLAUDE_DEV_ENABLED: "false",
  WHATSAPP_SEND_ENABLED: "false",
  WORKER_OWNER_USER_ID: "test-owner",
  PRZEMAI_STAGING_FIXTURE_EMAIL: "fixture@example.invalid"
};

function fixture(cluster = "7708100274115854395", email = env.PRZEMAI_STAGING_FIXTURE_EMAIL) {
  const events = [];
  const db = { $transaction: async fn => {
    events.push("transaction");
    return fn({
      $executeRaw: async strings => { assert.match(strings[0], /READ ONLY/); events.push("read-only"); },
      $queryRaw: async () => [{ cluster }],
      user: { findUnique: async ({ where }) => { assert.equal(where.id, env.WORKER_OWNER_USER_ID); return { email }; } },
      agent: { findMany: async ({ where, take }) => {
        assert.equal(where.userId, env.WORKER_OWNER_USER_ID);
        assert.equal(take, 50);
        events.push("cycle");
        return [];
      } }
    });
  } };
  return { events, db };
}

test("one read-only cycle is scoped to the verified staging fixture", async () => {
  const { events, db } = fixture();
  assert.deepEqual(await runCycle(db, env), { result: "PASS", cycles: 1, users: 1, due: 0 });
  assert.deepEqual(events, ["transaction", "read-only", "cycle"]);
});

test("production and a mismatched fixture never enter the cycle", async () => {
  const production = fixture("7673220878021664822");
  await assert.rejects(runCycle(production.db, env), /CLUSTER_MISMATCH/);
  const wrongOwner = fixture(undefined, "another@example.invalid");
  await assert.rejects(runCycle(wrongOwner.db, env), /FIXTURE_UNVERIFIED/);
  for (const { events } of [production, wrongOwner]) assert.ok(!events.includes("cycle"));
});

test("missing operator scope or configured integrations stop before reaching the database", async () => {
  const { db, events } = fixture();
  await assert.rejects(runCycle(db, { ...env, WORKER_OWNER_USER_ID: "" }));
  await assert.rejects(runCycle(db, { ...env, OPENAI_API_KEY: "fixture" }), /ISOLATION_UNVERIFIED/);
  assert.deepEqual(events, []);
});

test("passionate-learning may run the worker probe without loosening the API guard", async () => {
  const { check } = require("../scripts/check-staging-isolation");
  const { db, events } = fixture();
  const worker = { ...env, RAILWAY_SERVICE_ID: "3fdad42e-10fc-4408-a901-df94bb416285" };
  assert.throws(() => check(worker), /ISOLATION_UNVERIFIED/);
  assert.equal((await runCycle(db, worker)).cycles, 1);
  await assert.rejects(runCycle(db, { ...worker, RAILWAY_ENVIRONMENT_NAME: "production" }), /ISOLATION_UNVERIFIED/);
  assert.equal(events.filter(event => event === "cycle").length, 1);
});

test("cluster probe binds the runtime target and returns only a valid cluster identifier", async () => {
  const { verifyTarget, readCluster } = require("../scripts/readRailwayPostgresCluster");
  const expected = [env.RAILWAY_PROJECT_ID, env.RAILWAY_ENVIRONMENT_ID, env.RAILWAY_SERVICE_ID];
  assert.doesNotThrow(() => verifyTarget(env, expected));
  assert.throws(() => verifyTarget({ ...env, RAILWAY_SERVICE_ID: "" }, expected), /TARGET_MISMATCH/);
  const { db, events } = fixture();
  assert.equal(await readCluster(db), "7708100274115854395");
  assert.deepEqual(events, ["transaction", "read-only"]);
  await assert.rejects(readCluster(fixture("not-a-cluster").db), /RESULT_INVALID/);
});

test("explicit discovery only accepts one disabled synthetic fixture after cluster verification", async () => {
  const { WORKER_OWNER_USER_ID, PRZEMAI_STAGING_FIXTURE_EMAIL, ...discoveryEnv } = env;
  for (const [cluster, candidates, expected] of [
    ["7708100274115854395", [{id:"synthetic-id"}], null],
    ["7708100274115854395", [], /FIXTURE_NOT_UNIQUE/],
    ["7708100274115854395", [{id:"a"},{id:"b"}], /FIXTURE_NOT_UNIQUE/],
    ["7673220878021664822", [{id:"synthetic-id"}], /CLUSTER_MISMATCH/]
  ]) {
    const events = [];
    const db = { $transaction: async fn => fn({
      $executeRaw: async strings => { assert.match(strings[0], /READ ONLY/); events.push("read-only"); },
      $queryRaw: async () => [{cluster}],
      user: {findMany: async query => {
        assert.deepEqual(query, {where:{email:{endsWith:"@example.invalid"},password:"disabled-synthetic-account"},select:{id:true},take:2});
        events.push("discover"); return candidates;
      }},
      agent: {findMany: async ({where}) => {assert.equal(where.userId,"synthetic-id"); events.push("cycle"); return [];}}
    })};
    if (expected) {
      await assert.rejects(runCycle(db, discoveryEnv, true), expected);
      assert.ok(!events.includes("cycle"));
      if (cluster !== "7708100274115854395") assert.ok(!events.includes("discover"));
    } else {
      assert.deepEqual(await runCycle(db, discoveryEnv, true), {result:"PASS",cycles:1,users:1,due:0});
      assert.deepEqual(events, ["read-only","discover","cycle"]);
    }
  }
  await assert.rejects(runCycle({}, env, true), /DISCOVERY_CONFLICT/);
});

test("staging fixture provisioning creates exactly one account and is safe to repeat", async () => {
  const { provision } = require("../scripts/provisionStagingWorkerFixture");
  const target = { ...env, RAILWAY_SERVICE_ID: "3fdad42e-10fc-4408-a901-df94bb416285" };
  delete target.WORKER_OWNER_USER_ID;
  delete target.PRZEMAI_STAGING_FIXTURE_EMAIL;
  const rows = [];
  let cluster = "7708100274115854395";
  let locked = false;
  const db = { $transaction: fn => fn({
    $queryRaw: async strings => {
      if (strings[0].includes("pg_control_system")) { locked = false; return [{ cluster }]; }
      assert.match(strings[0], /pg_advisory_xact_lock/);
      locked = true;
      return [{ locked: 1 }];
    },
    user: {
      findMany: async () => { assert.equal(locked, true); return rows; },
      create: async ({ data }) => { rows.push(data); return data; }
    }
  }) };
  assert.equal(await provision(db, target), "created");
  assert.equal(await provision(db, target), "existing");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].role, "user");
  assert.equal(rows[0].password, "disabled-synthetic-account");
  rows[0].role = "admin";
  await assert.rejects(provision(db, target), /FIXTURE_CONFLICT/);
  assert.equal(rows[0].role, "admin");
  cluster = "7673220878021664822";
  await assert.rejects(provision(db, target), /CLUSTER_MISMATCH/);
  assert.equal(locked, false);
  await assert.rejects(provision(db, { ...target, RAILWAY_SERVICE_ID: env.RAILWAY_SERVICE_ID }), /TARGET_UNVERIFIED/);
  assert.equal(rows.length, 1);
});
