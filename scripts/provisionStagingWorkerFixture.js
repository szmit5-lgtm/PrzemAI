"use strict";

const { checkWorker } = require("./check-staging-isolation");
const { runCycle } = require("./runStagingWorkerCycle");

const id = "przemai-staging-worker-fixture-v1";
const email = "przemai-staging-worker-fixture@example.invalid";
const password = "disabled-synthetic-account";

function verifyTarget(env) {
  checkWorker(env);
  if (env.RAILWAY_SERVICE_ID !== "3fdad42e-10fc-4408-a901-df94bb416285" ||
      env.WORKER_OWNER_USER_ID !== undefined || env.PRZEMAI_STAGING_FIXTURE_EMAIL !== undefined) {
    throw new Error("STAGING_FIXTURE_TARGET_UNVERIFIED");
  }
}

async function provision(db, env = process.env) {
  verifyTarget(env);
  return db.$transaction(async tx => {
    const [instance] = await tx.$queryRaw`
      SELECT system_identifier::text AS cluster FROM pg_control_system()
      WHERE current_database() = 'railway'
    `;
    if (instance?.cluster !== "7708100274115854395") {
      throw new Error("STAGING_FIXTURE_CLUSTER_MISMATCH");
    }
    // Serialize concurrent runs. The unique id and email still protect against
    // other database clients that do not participate in this lock.
    await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(7708, 413859)`;
    const existing = await tx.user.findMany({
      where: { OR: [{ id }, { email }, { email: { endsWith: "@example.invalid" }, password }] },
      select: { id: true, email: true, password: true, role: true },
      take: 2
    });
    if (existing.length) {
      const [row] = existing;
      if (existing.length !== 1 || row.id !== id || row.email !== email ||
          row.password !== password || row.role !== "user") {
        throw new Error("STAGING_FIXTURE_CONFLICT");
      }
      return "existing";
    }
    // This marker is not a bcrypt hash, so password authentication fails.
    await tx.user.create({ data: { id, email, password, role: "user" }, select: { id: true } });
    return "created";
  }, { isolationLevel: "ReadCommitted", maxWait: 5000, timeout: 15000 });
}

async function main() {
  let db;
  const deadline = setTimeout(() => {
    console.error('{"result":"FAIL","reason":"STAGING_FIXTURE_TIMEOUT"}');
    process.exit(1);
  }, 45000);
  try {
    verifyTarget(process.env);
    const { PrismaClient } = require("@prisma/client");
    db = new PrismaClient({ log: [] });
    const fixture = await provision(db);
    const result = await runCycle(db, process.env, true);
    await db.$disconnect();
    console.log(JSON.stringify({ ...result, fixture, cluster: "7708100274115854395" }));
  } catch {
    await db?.$disconnect().catch(() => {});
    console.error('{"result":"FAIL","reason":"STAGING_FIXTURE_OR_CYCLE_UNVERIFIED"}');
    process.exitCode = 1;
  } finally { clearTimeout(deadline); }
}

if (require.main === module) main();
module.exports = { provision, main };
