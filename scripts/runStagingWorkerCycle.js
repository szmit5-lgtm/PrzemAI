"use strict";

const { checkWorker } = require("./check-staging-isolation");
const { workerOwnerScope } = require("../lib/workerOwnerScope");
const { dueAgents } = require("../lib/workerDueAgents");

function verifyOptions(env) {
  checkWorker(env);
  const ownerId = workerOwnerScope(env);
  const email = env.PRZEMAI_STAGING_FIXTURE_EMAIL;
  if (!ownerId || !/^[^\s@]+@[^\s@]+\.invalid$/i.test(email || "")) {
    throw new Error("STAGING_WORKER_FIXTURE_REQUIRED");
  }
  return { ownerId, email };
}

async function runCycle(db, env = process.env) {
  const { ownerId, email } = verifyOptions(env);
  return db.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [instance] = await tx.$queryRaw`
      SELECT system_identifier::text AS cluster FROM pg_control_system()
      WHERE current_setting('transaction_read_only') = 'on'
    `;
    if (instance?.cluster !== "7708100274115854395") {
      throw new Error("STAGING_WORKER_CLUSTER_MISMATCH");
    }
    const owner = await tx.user.findUnique({ where: { id: ownerId }, select: { email: true } });
    if (owner?.email !== email) throw new Error("STAGING_WORKER_FIXTURE_UNVERIFIED");
    // Run the same due-agent selection as the recurring scheduler. Keep it
    // read-only and never load the task runner or any integration modules.
    const due = await dueAgents(tx, ownerId);
    return { result: "PASS", cycles: 1, users: 1, due: due.length };
  }, { maxWait: 5000, timeout: 15000 });
}

async function main() {
  let db;
  try {
    verifyOptions(process.env);
    const { PrismaClient } = require("@prisma/client");
    db = new PrismaClient({ log: [] });
    const result = await runCycle(db);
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
