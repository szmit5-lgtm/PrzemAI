"use strict";

const { checkMigrations } = require("./preflightP1");

const ID = /^\d{15,22}$/;
const OUTBOUND_SWITCHES = [
  "TELEGRAM_NOTIFICATIONS_ENABLED", "TELEGRAM_WEBHOOK_AUTO_REGISTER",
  "WHATSAPP_OUTBOUND_ENABLED", "WHATSAPP_AUTO_REPLY_ENABLED",
  "KSEF_SYNC_ENABLED", "KSEF_DEHERUS_SYNC_ENABLED", "KSEF_OWNER_BOOT_RUN",
  "DEKONICA_MAIL_REVIEW_ONCE", "CLAUDE_DEV_ENABLED"
];
const INTEGRATION_SECRETS = [
  "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "TELEGRAM_TOKEN", "TELEGRAM_WEBHOOK_SECRET",
  "WHATSAPP_ACCESS_TOKEN", "DEKONICA_MAIL_PASSWORD", "WHATSAPP_APP_SECRET"
];

function validateEnvironment(phase, env) {
  if (!["restore-before", "restore-after", "worker"].includes(phase))
    throw new Error("INVALID_ISOLATION_PHASE");
  const expected = env.PRZEMAI_EXPECTED_CLUSTER_ID || "";
  const production = env.PRZEMAI_PRODUCTION_CLUSTER_ID || "";
  const restore = phase !== "worker";
  if (!ID.test(expected) || !ID.test(production) || !env.PRZEMAI_EXPECTED_DATABASE_NAME ||
      (restore ? expected === production : expected !== production))
    throw new Error("INVALID_CLUSTER_ATTESTATION");
  if (restore && (env.PRZEMAI_RESTORE_MODE !== "true" || env.OPENAI_DAILY_REQUEST_LIMIT !== "0" ||
      env.OPENAI_MONTHLY_BUDGET_PLN !== "0" || INTEGRATION_SECRETS.some(key => env[key]) ||
      OUTBOUND_SWITCHES.some(key => env[key] && env[key] !== "false")))
    throw new Error("RESTORE_EXTERNAL_INTEGRATIONS_NOT_ISOLATED");
  if (!restore && (env.PRZEMAI_RESTORE_MODE === "true" || env.PRZEMAI_WORKER_CUTOVER !== "approved"))
    throw new Error("WORKER_CUTOVER_NOT_APPROVED");
  return expected;
}

async function checkIsolation(db, phase, env = process.env) {
  const expected = validateEnvironment(phase, env);
  return db.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [identity] = await tx.$queryRaw`
      SELECT current_database() AS name, system_identifier::text AS cluster
      FROM pg_control_system()
    `;
    if (identity?.name !== env.PRZEMAI_EXPECTED_DATABASE_NAME || identity.cluster !== expected)
      throw new Error("CONNECTED_DATABASE_DOES_NOT_MATCH_ATTESTATION");
    const [queues] = await tx.$queryRaw`
      SELECT
        (SELECT count(*)::int FROM "Task" WHERE "source" IN ('AGENT','GENERAL_AGENT') AND "status" = 'TODO') AS queued,
        (SELECT count(*)::int FROM "Task" WHERE "source" IN ('AGENT','GENERAL_AGENT') AND "status" = 'IN_PROGRESS') AS running,
        (SELECT count(*)::int FROM "Agent" WHERE "status" = 'RUNNING') AS "runningAgents",
        (SELECT count(*)::int FROM "History" WHERE "type" = 'KALDEVA_SALES' AND "report"->>'status' = 'queued') AS "queuedSales",
        (SELECT count(*)::int FROM "History" WHERE "type" = 'KALDEVA_SALES' AND "report"->>'status' = 'running') AS "runningSales"
    `;
    if (phase === "worker" && (queues.running || queues.runningAgents || queues.runningSales))
      throw new Error("PRODUCTION_QUEUE_HAS_IN_FLIGHT_WORK");
    const pending = await checkMigrations(tx, phase === "restore-before" ? "before" : "after");
    return { phase, isolated: phase !== "worker", queues, pending };
  }, phase === "worker" ? undefined : { maxWait: 10000, timeout: 60000 });
}

async function main() {
  const phase = process.argv[2];
  validateEnvironment(phase, process.env);
  const { PrismaClient } = require("@prisma/client");
  const db = new PrismaClient();
  try { console.log(JSON.stringify(await checkIsolation(db, phase))); }
  finally { await db.$disconnect(); }
}

const isolationErrors = new Set([
  "INVALID_ISOLATION_PHASE", "INVALID_CLUSTER_ATTESTATION", "RESTORE_EXTERNAL_INTEGRATIONS_NOT_ISOLATED",
  "WORKER_CUTOVER_NOT_APPROVED", "CONNECTED_DATABASE_DOES_NOT_MATCH_ATTESTATION", "PRODUCTION_QUEUE_HAS_IN_FLIGHT_WORK",
  "MIGRATION_LEDGER_MISMATCH", "MIGRATION_LEDGER_UNFINISHED", "MIGRATION_LEDGER_DUPLICATE",
  "MIGRATION_LEDGER_UNKNOWN_MIGRATION", "MIGRATION_LEDGER_CHECKSUM_MISMATCH", "PRODUCTION_BASELINE_MISSING",
  "MIGRATION_LEDGER_GAP", "MIGRATIONS_PENDING"
]);

function safeError(error) {
  if (isolationErrors.has(error?.message)) return error.message;
  const code = error?.code || error?.errorCode;
  if (code === "P2010") {
    switch (error.meta?.code) {
      case "42501": return "ISOLATION_DATABASE_PERMISSION";
      case "42P01": case "42703": case "42883": return "ISOLATION_SCHEMA_INCOMPATIBLE";
      case "57014": return "ISOLATION_QUERY_TIMEOUT";
    }
  }
  switch (code) {
    case "MODULE_NOT_FOUND": return "ISOLATION_RUNNER_MODULE_MISSING";
    case "ENOENT": return "ISOLATION_MANIFEST_FILE_MISSING";
    case "P1000": return "ISOLATION_DATABASE_AUTHENTICATION";
    case "P1001": case "P1017": return "ISOLATION_DATABASE_UNREACHABLE";
    case "P1002": case "P2024": case "P2028": return "ISOLATION_QUERY_TIMEOUT";
    case "P1003": return "ISOLATION_DATABASE_MISSING";
    case "P1010": return "ISOLATION_DATABASE_PERMISSION";
    case "P1011": return "ISOLATION_DATABASE_TLS";
    case "P1012": return "ISOLATION_PRISMA_CONFIGURATION";
  }
  if (error?.name === "PrismaClientInitializationError") return "ISOLATION_PRISMA_INITIALIZATION";
  return "ISOLATION_CHECK_FAILED";
}

if (require.main === module) main().catch(error => {
  const code = safeError(error);
  const names = code === "MIGRATION_LEDGER_CHECKSUM_MISMATCH" && Array.isArray(error.migrations)
    ? error.migrations.filter(name => /^\d{14}_[a-zA-Z0-9_]{1,100}$/.test(name)).slice(0, 20) : [];
  console.error("P1_ISOLATION_ERROR " + code + (names.length ? " " + names.join(",") : ""));
  process.exitCode = 1;
});

module.exports = { checkIsolation, validateEnvironment, safeError };
