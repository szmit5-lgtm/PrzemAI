"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { checkReleaseEvidence, checkSocketConnection, rollout } = require("../scripts/rolloutP1");

const candidate = "09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7";
const rollback = "f04909be965db59b4f163cee8812816ab4fb5014";

function fixture(overrides = {}) {
  const events = [];
  const evidence = {
    candidate,
    backup: { cluster: "7673220878021664822", database: "railway", id: "fixture",
      expiresAt: "2099-01-01T00:00:00Z", restoreVerified: true },
    rollbackImage: { revision: rollback, source: "fixture/rollback@sha256:" + "a".repeat(64),
      railwayPullVerified: true, postMigrationVerified: true },
    stage: { cluster: "7708100274115854395", apiDeployment: "08cfb3b3-5621-47f1-8fa3-28e98bb2b480",
      apiSha: candidate, webSha: candidate, workerSha: candidate, isolated: true,
      webSmokePassed: true, workerGuardPassed: true },
    productionTargetsVerified: true, singleMigrationEntryPoint: true, noOutboundOrAi: true,
    productionCiPassed: true
  };
  const responses = {
    evidence, acquireLock: true, quiesce: true, deployApi: candidate, promoteWeb: candidate,
    startOneWorker: candidate, functionalSmoke: true, resume: true, contain: true, rollbackApps: rollback,
    ...overrides
  };
  const options = {
    apply: true,
    operation: async name => { events.push(name); return responses[name]; },
    snapshot: async phase => {
      events.push(phase);
      return { queues: { running: 0, runningAgents: 0, runningSales: 0, queued: 1, queuedSales: 1 } };
    },
    migrate: async () => { events.push("migrate"); },
    smokeTest: async () => { events.push("smoke"); }
  };
  return { evidence, events, options };
}

test("missing or expired provider evidence fails closed", async () => {
  const { evidence, events, options } = fixture();
  evidence.backup.expiresAt = "2026-01-01";
  await assert.rejects(rollout(options), /RAILWAY_BACKUP_UNVERIFIED/);
  assert.deepEqual(events, ["evidence"]);
  evidence.backup.expiresAt = "2099-01-01";
  evidence.rollbackImage.railwayPullVerified = false;
  assert.throws(() => checkReleaseEvidence(evidence), /RAILWAY_ROLLBACK_UNVERIFIED/);
  evidence.rollbackImage.railwayPullVerified = true;
  evidence.stage.workerSha = undefined;
  assert.throws(() => checkReleaseEvidence(evidence), /STAGING_TARGETS_UNVERIFIED/);
});

test("migrator accepts only an unambiguous production socket connection", () => {
  const local = "postgresql://user:fixture@localhost/railway?host=%2Fvar%2Frun%2Fpostgresql";
  checkSocketConnection(local);
  for (const bad of [local.replace("localhost", "remote.invalid"), local + "&host=/tmp",
    local + "&sslmode=disable", local.replace("/railway", "/staging")]) {
    assert.throws(() => checkSocketConnection(bad), /TRUSTED_PRODUCTION_SOCKET_REQUIRED/);
  }
});

test("readiness mode never quiesces or starts a deployment", async () => {
  const { events, options } = fixture();
  assert.equal((await rollout({ ...options, apply: false })).result, "READY_FOR_APPROVED_WINDOW");
  assert.deepEqual(events, ["evidence", "before"]);
});

test("rollout drains queues before migration and starts one worker after smoke", async () => {
  const { events, options } = fixture();
  assert.equal((await rollout(options)).result, "PASS");
  assert.deepEqual(events, ["evidence", "before", "acquireLock", "evidence", "quiesce", "before",
    "migrate", "after", "deployApi", "promoteWeb", "smoke", "after", "startOneWorker", "functionalSmoke", "resume"]);
});

test("in-flight work blocks migration and keeps traffic contained", async () => {
  const { events, options } = fixture();
  options.snapshot = async () => ({ queues: { running: 1, runningAgents: 0, runningSales: 0 } });
  await assert.rejects(rollout(options), /PRODUCTION_WORK_IN_FLIGHT/);
  assert.deepEqual(events, ["evidence", "acquireLock", "evidence", "quiesce", "contain"]);
});

test("failure after migration reverts apps without reopening traffic", async () => {
  const { events, options } = fixture({ promoteWeb: "unexpected" });
  await assert.rejects(rollout(options), /PRODUCTION_WEB_SHA_UNVERIFIED/);
  assert.deepEqual(events.slice(-4), ["contain", "after", "rollbackApps", "smoke"]);
  assert.ok(!events.includes("resume"));
});

test("failed migration with pending SQL never attempts application rollback", async () => {
  const { events, options } = fixture();
  const snapshot = options.snapshot;
  options.migrate = async () => { throw new Error("PRISMA_FAILED"); };
  options.snapshot = phase => phase === "after" ? Promise.reject(new Error("MIGRATIONS_PENDING")) : snapshot(phase);
  await assert.rejects(rollout(options), /CUTOVER_FAILED_MANUAL_RECOVERY_REQUIRED/);
  assert.equal(events.at(-1), "contain");
  assert.ok(!events.includes("rollbackApps"));
});

test("queue count drift after migration blocks opening the new API", async () => {
  const { events, options } = fixture();
  options.snapshot = async phase => ({ queues: { running: 0, runningAgents: 0, runningSales: 0,
    queued: phase === "before" ? 1 : 0, queuedSales: 0 } });
  await assert.rejects(rollout(options), /PRODUCTION_QUEUE_COUNTS_CHANGED/);
  assert.ok(!events.includes("deployApi"));
  assert.ok(!events.includes("resume"));
});

test("staging WWW must proxy API requests exclusively to the staging origin", () => {
  const { verifyProxyRoutes } = require("../scripts/railwayVercelP1.cjs");
  const origin = "https://stage.up.railway.app";
  assert.doesNotThrow(() => verifyProxyRoutes([{ dest: origin + "/api/$1" }], origin));
  assert.throws(() => verifyProxyRoutes(undefined, origin), /STAGING_WEB_ROUTES_UNAVAILABLE/);
  assert.throws(() => verifyProxyRoutes([{ dest: "/api/$1" }], origin), /STAGING_WEB_REWRITE_UNAVAILABLE/);
  assert.throws(() => verifyProxyRoutes([
    { dest: origin + "/api/$1" }, { dest: "https://production.up.railway.app/api/$1" }
  ], origin), /STAGING_WEB_PROXY_NOT_ISOLATED/);
  assert.throws(() => verifyProxyRoutes([{ dest: "https://user@stage.up.railway.app/api/$1" }], origin),
    /STAGING_WEB_PROXY_NOT_ISOLATED/);
});

test("the private migrator exposes known reason codes and never forwards provider text", () => {
  const { privateMigratorError } = require("../scripts/rolloutP1");
  const { localMigratorFailure } = require("../scripts/railwayVercelP1.cjs");
  const message = "cannot connect with postgresql://operator:password@localhost";
  const reason = privateMigratorError({ errorCode: "P1001", message });
  assert.equal(reason, "MIGRATOR_TUNNEL_OR_DATABASE_UNREACHABLE");
  assert.equal(localMigratorFailure({ stderr: reason + "\n" }), reason);
  assert.equal(localMigratorFailure({ stderr: reason + "\n" + message }), "LOCAL_PRIVATE_MIGRATOR_FAILED");
  assert.equal(privateMigratorError({ message }), "P1_ROLLOUT_BLOCKED");
});
