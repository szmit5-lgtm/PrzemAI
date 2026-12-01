"use strict";

const { checkWorker } = require("./check-staging-isolation");
const { workerOwnerScope } = require("../lib/workerOwnerScope");
const { dueAgents } = require("../lib/workerDueAgents");

function verifyOptions(env, discover = false) {
  checkWorker(env);
  if (discover) {
    if (env.WORKER_OWNER_USER_ID !== undefined || env.PRZEMAI_STAGING_FIXTURE_EMAIL !== undefined) throw new Error("STAGING_WORKER_DISCOVERY_CONFLICT");
    return null;
  }
  const ownerId = workerOwnerScope(env);
  const email = env.PRZEMAI_STAGING_FIXTURE_EMAIL;
  if (!ownerId || !/^[^\s@]+@[^\s@]+\.invalid$/i.test(email || "")) {
    throw new Error("STAGING_WORKER_FIXTURE_REQUIRED");
  }
  return { ownerId, email };
}

async function runCycle(db, env = process.env, discover = false) {
  const scope = verifyOptions(env, discover);
  return db.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [instance] = await tx.$queryRaw`
      SELECT system_identifier::text AS cluster FROM pg_control_system()
      WHERE current_setting('transaction_read_only') = 'on'
    `;
    if (instance?.cluster !== "7708100274115854395") {
      throw new Error("STAGING_WORKER_CLUSTER_MISMATCH");
    }
    let ownerId;
    if (discover) {
      const candidates = await tx.user.findMany({ where: { email: { endsWith: "@example.invalid" }, password: "disabled-synthetic-account" }, select: { id: true }, take: 2 });
      if (candidates.length !== 1 || typeof candidates[0].id !== "string" || !candidates[0].id) throw new Error("STAGING_WORKER_FIXTURE_NOT_UNIQUE");
      ownerId = candidates[0].id;
    } else {
      ownerId = scope.ownerId;
      const owner = await tx.user.findUnique({ where: { id: ownerId }, select: { email: true } });
      if (owner?.email !== scope.email) throw new Error("STAGING_WORKER_FIXTURE_UNVERIFIED");
    }
    // Run the same due-agent selection as the recurring scheduler. Keep it
    // read-only and never load the task runner or any integration modules.
    const due = await dueAgents(tx, ownerId);
    return { result: "PASS", cycles: 1, users: 1, due: due.length };
  }, { maxWait: 5000, timeout: 15000 });
}

async function main() {
  let db;
  try {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args.length === 1 && args[0] !== "--discover-fixture")) throw new Error("STAGING_WORKER_ARGUMENT_INVALID");
    const discover = args.length === 1;
    verifyOptions(process.env, discover);
    const { PrismaClient } = require("@prisma/client");
    db = new PrismaClient({ log: [] });
    const result = await runCycle(db, process.env, discover);
    await db.$disconnect();
    console.log(JSON.stringify(result));
  } catch {
    await db?.$disconnect().catch(() => {});
    console.error(JSON.stringify({ result: "FAIL", reason: "STAGING_WORKER_CYCLE_UNVERIFIED" }));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  const deadline = setTimeout(() => {
    console.error(JSON.stringify({ result: "FAIL", reason: "STAGING_WORKER_CYCLE_TIMEOUT" }));
    process.exit(1);
  }, 30000);
  main().finally(() => clearTimeout(deadline));
}
module.exports = { runCycle };
