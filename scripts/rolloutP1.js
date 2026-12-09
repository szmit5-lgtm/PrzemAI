"use strict";

const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
const { isAbsolute, join } = require("node:path");
const { checkMigrations, smoke } = require("./preflightP1");

const candidate = "09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7";
const rollback = "f04909be965db59b4f163cee8812816ab4fb5014";
const production = "7673220878021664822";
const staging = "7708100274115854395";
const stagingApi = "08cfb3b3-5621-47f1-8fa3-28e98bb2b480";

function requireGate(condition, code) {
  if (!condition) throw new Error(code);
}

function checkReleaseEvidence(evidence) {
  requireGate(evidence?.candidate === candidate, "RELEASE_SHA_MISMATCH");
  const { backup, rollbackImage, stage } = evidence;
  requireGate(backup?.cluster === production && backup.database === "railway" &&
    typeof backup.id === "string" && backup.id.length > 0 && backup.restoreVerified === true &&
    Date.parse(backup.expiresAt) > Date.now(), "RAILWAY_BACKUP_UNVERIFIED");
  requireGate(rollbackImage?.revision === rollback &&
    /^[^\s@]+@sha256:[0-9a-f]{64}$/.test(rollbackImage.source) &&
    rollbackImage.railwayPullVerified === true && rollbackImage.postMigrationVerified === true,
  "RAILWAY_ROLLBACK_UNVERIFIED");
  requireGate(stage?.cluster === staging && stage.apiDeployment === stagingApi &&
    stage.apiSha === candidate && stage.webSha === candidate && stage.workerSha === candidate &&
    stage.isolated === true && stage.webSmokePassed === true && stage.workerGuardPassed === true,
  "STAGING_TARGETS_UNVERIFIED");
  requireGate(evidence.productionTargetsVerified === true && evidence.singleMigrationEntryPoint === true &&
    evidence.noOutboundOrAi === true && evidence.productionCiPassed === true,
  "PRODUCTION_TARGETS_UNVERIFIED");
}

function checkSocketConnection(value) {
  const url = new URL(value);
  requireGate(url.protocol === "postgresql:" && url.hostname === "localhost" &&
    url.pathname === "/railway" && !url.hash && !url.port &&
    ["/var/run/postgresql", "/tmp"].includes(url.searchParams.get("host")) &&
    [...url.searchParams.keys()].filter(key => key === "host").length === 1 &&
    [...url.searchParams.keys()].every(key => ["host", "schema"].includes(key)) &&
    url.searchParams.getAll("schema").length <= 1 &&
    (!url.searchParams.has("schema") || url.searchParams.get("schema") === "public"),
  "TRUSTED_PRODUCTION_SOCKET_REQUIRED");
}

function checkout(root) {
  requireGate(root && isAbsolute(root), "ABSOLUTE_CANDIDATE_CHECKOUT_REQUIRED");
  const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  let head, status;
  try {
    head = git(["rev-parse", "HEAD"]);
    status = git(["status", "--porcelain"]);
  } catch { throw new Error("MIGRATOR_GIT_CHECKOUT_UNAVAILABLE"); }
  requireGate(head === candidate, "MIGRATOR_CHECKOUT_SHA_MISMATCH");
  requireGate(!status, "MIGRATOR_CHECKOUT_DIRTY");
}

async function databaseSnapshot(db, phase, migrationDir, tunnel = false) {
  return db.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [identity] = await tx.$queryRaw`
      SELECT system_identifier::text AS cluster FROM pg_control_system()
      WHERE current_database() = 'railway'
        AND (CASE WHEN ${tunnel} THEN inet_server_addr() = '127.0.0.1'::inet
                  ELSE inet_server_addr() IS NULL END)
        AND current_setting('transaction_read_only') = 'on'
    `;
    requireGate(identity?.cluster === production, "PRODUCTION_CLUSTER_OR_TRANSPORT_MISMATCH");
    const [queues] = await tx.$queryRaw`
      SELECT
        (SELECT count(*)::int FROM "Task" WHERE "source" IN ('AGENT','GENERAL_AGENT') AND "status" = 'TODO') AS queued,
        (SELECT count(*)::int FROM "Task" WHERE "source" IN ('AGENT','GENERAL_AGENT') AND "status" = 'IN_PROGRESS') AS running,
        (SELECT count(*)::int FROM "Agent" WHERE "status" = 'RUNNING') AS "runningAgents",
        (SELECT count(*)::int FROM "History" WHERE "type" = 'KALDEVA_SALES' AND "report"->>'status' = 'queued') AS "queuedSales",
        (SELECT count(*)::int FROM "History" WHERE "type" = 'KALDEVA_SALES' AND "report"->>'status' = 'running') AS "runningSales"
    `;
    const pending = await checkMigrations(tx, phase, migrationDir);
    requireGate(phase !== "before" || pending.length === 7, "UNEXPECTED_PENDING_MIGRATIONS");
    return { pending, queues };
  }, { maxWait: 10000, timeout: 60000 });
}

function drained({ queues }) {
  requireGate(queues.running === 0 && queues.runningAgents === 0 && queues.runningSales === 0,
    "PRODUCTION_WORK_IN_FLIGHT");
}

async function rollout({ operation, snapshot, migrate, smokeTest, apply }) {
  checkReleaseEvidence(await operation("evidence"));
  const initial = await snapshot("before");
  if (!apply) return { result: "READY_FOR_APPROVED_WINDOW", queues: initial.queues };

  // The provider adapter must hold the release lock until the process exits.
  requireGate(await operation("acquireLock") === true, "PRODUCTION_RELEASE_LOCK_UNAVAILABLE");
  checkReleaseEvidence(await operation("evidence"));
  let migrationStarted = false;
  try {
    requireGate(await operation("quiesce") === true, "PRODUCTION_NOT_QUIESCED");
    const before = await snapshot("before");
    drained(before);
    migrationStarted = true;
    await migrate();
    const after = await snapshot("after");
    drained(after);
    requireGate(before.queues.queued === after.queues.queued &&
      before.queues.queuedSales === after.queues.queuedSales, "PRODUCTION_QUEUE_COUNTS_CHANGED");
    requireGate(await operation("deployApi") === candidate, "PRODUCTION_API_SHA_UNVERIFIED");
    requireGate(await operation("promoteWeb") === candidate, "PRODUCTION_WEB_SHA_UNVERIFIED");
    await smokeTest();
    drained(await snapshot("after"));
    requireGate(await operation("startOneWorker") === candidate, "PRODUCTION_WORKER_UNVERIFIED");
    requireGate(await operation("functionalSmoke") === true, "PRODUCTION_FUNCTIONAL_SMOKE_FAILED");
    requireGate(await operation("resume") === true, "PRODUCTION_RESUME_FAILED");
    return { result: "PASS", candidate };
  } catch (error) {
    // Rollback runs under maintenance and never changes the migrated schema.
    try {
      requireGate(await operation("contain") === true, "PRODUCTION_CONTAINMENT_UNVERIFIED");
      if (migrationStarted) {
        drained(await snapshot("after"));
        requireGate(await operation("rollbackApps") === rollback, "PRODUCTION_ROLLBACK_UNVERIFIED");
        await smokeTest();
      }
    } catch {
      throw new Error("CUTOVER_FAILED_MANUAL_RECOVERY_REQUIRED");
    }
    throw error;
  }
}

async function main() {
  const [mode, root, adapterPath, approval, ...extras] = process.argv.slice(2);
  requireGate(!extras.length && (
    (["probe-migrator", "probe-after"].includes(mode) && !adapterPath) ||
    (mode === "migrate-quiesced" && adapterPath === candidate && !approval) ||
    (mode === "check" && adapterPath && !approval) ||
    (mode === "apply" && adapterPath && approval === candidate)
  ), "INVALID_ROLLOUT_INVOCATION");
  if (["check", "apply"].includes(mode)) {
    requireGate(isAbsolute(adapterPath), "ABSOLUTE_TRUSTED_ADAPTER_REQUIRED");
    const adapter = require(adapterPath);
    if (adapter.snapshot && adapter.migrate) {
      console.log(JSON.stringify(await rollout({
        apply: mode === "apply",
        operation: name => adapter[name]({ candidate, rollback, production, staging }),
        snapshot: adapter.snapshot, migrate: adapter.migrate, smokeTest: smoke
      })));
      return;
    }
  }
  checkout(root);
  const tunnel = process.env.P1_VERIFIED_SSH_TUNNEL_PORT;
  if (tunnel) {
    const url = new URL(process.env.DATABASE_URL);
    requireGate(/^\d{4,5}$/.test(tunnel) && url.protocol === "postgresql:" &&
      url.hostname === "127.0.0.1" && url.port === tunnel && url.pathname === "/railway" &&
      !url.hash && !url.search, "TRUSTED_PRODUCTION_TUNNEL_REQUIRED");
  } else checkSocketConnection(process.env.DATABASE_URL);
  const dependency = createRequire(join(root, "package.json"));
  let db, prismaCli;
  try {
    const { PrismaClient } = dependency("@prisma/client");
    prismaCli = dependency.resolve("prisma/build/index.js");
    db = new PrismaClient({ log: [] });
  } catch { throw new Error("MIGRATOR_PRISMA_RUNTIME_MISSING_OR_INCOMPATIBLE"); }
  const snapshot = phase => databaseSnapshot(db, phase, join(root, "prisma/migrations"), !!tunnel);
  const migrate = () => execFileSync(process.execPath, [
    prismaCli, "migrate", "deploy", "--schema", join(root, "prisma/schema.prisma")
  ], { cwd: root, stdio: "ignore" });
  try {
    if (mode === "migrate-quiesced") {
      drained(await snapshot("before"));
      migrate();
      console.log(JSON.stringify({ result: "PRIVATE_MIGRATION_APPLIED", ...(await snapshot("after")) }));
      return;
    }
    if (mode === "probe-migrator" || mode === "probe-after") {
      console.log(JSON.stringify({ result: "PRIVATE_MIGRATOR_VERIFIED", ...(await snapshot(mode === "probe-after" ? "after" : "before")) }));
      return;
    }
    requireGate(isAbsolute(adapterPath), "ABSOLUTE_TRUSTED_ADAPTER_REQUIRED");
    const adapter = require(adapterPath);
    const result = await rollout({
      apply: mode === "apply",
      operation: name => adapter[name]({ candidate, rollback, production, staging }),
      snapshot,
      migrate,
      smokeTest: smoke
    });
    console.log(JSON.stringify(result));
  } finally {
    await db.$disconnect();
  }
}

const databaseErrors = new Map([
  ["P1000", "MIGRATOR_DATABASE_AUTH_FAILED"],
  ["P1001", "MIGRATOR_TUNNEL_OR_DATABASE_UNREACHABLE"],
  ["P1002", "MIGRATOR_DATABASE_TIMEOUT"],
  ["P1010", "MIGRATOR_DATABASE_ACCESS_DENIED"],
  ["P1011", "MIGRATOR_DATABASE_TLS_FAILED"],
  ["P1012", "MIGRATOR_PRISMA_SCHEMA_INVALID"],
  ["P1017", "MIGRATOR_TUNNEL_CONNECTION_CLOSED"],
  ["P2021", "MIGRATOR_SCHEMA_MISSING"],
  ["P2038", "MIGRATOR_PRISMA_RUNTIME_MISSING_OR_INCOMPATIBLE"]
]);

function privateMigratorError(error) {
  const prismaCode = error?.code || error?.errorCode;
  if (prismaCode === "P2010") {
    if (error?.meta?.code === "42501") return "MIGRATOR_DATABASE_ACCESS_DENIED";
    if (error?.meta?.code === "42P01") return "MIGRATOR_SCHEMA_MISSING";
  }
  return databaseErrors.get(prismaCode) ||
    (/^[A-Z][A-Z0-9_]{2,80}$/.test(error?.message) ? error.message : "P1_ROLLOUT_BLOCKED");
}

if (require.main === module) main().catch(error => {
  console.error(privateMigratorError(error));
  process.exitCode = 1;
});

module.exports = { checkReleaseEvidence, checkSocketConnection, databaseSnapshot, privateMigratorError, rollout };
