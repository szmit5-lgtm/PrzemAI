"use strict";

const id = /^[0-9]{15,22}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function verifyTarget(env, expected) {
  const keys = ["RAILWAY_PROJECT_ID", "RAILWAY_ENVIRONMENT_ID", "RAILWAY_SERVICE_ID"];
  if (expected.length !== keys.length ||
      keys.some((key, index) => !uuid.test(expected[index]) || env[key] !== expected[index])) {
    throw new Error("RAILWAY_CLUSTER_PROBE_TARGET_MISMATCH");
  }
  const database = new URL(env.DATABASE_URL);
  if (!["postgresql:", "postgres:"].includes(database.protocol)) {
    throw new Error("RAILWAY_CLUSTER_PROBE_DATABASE_URL_INVALID");
  }
}

async function readCluster(db) {
  return db.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [row] = await tx.$queryRaw`
      SELECT system_identifier::text AS cluster FROM pg_control_system()
      WHERE current_setting('transaction_read_only') = 'on'
    `;
    if (typeof row?.cluster !== "string" || !id.test(row.cluster)) {
      throw new Error("RAILWAY_CLUSTER_PROBE_RESULT_INVALID");
    }
    return row.cluster;
  }, { maxWait: 5000, timeout: 10000 });
}

async function main() {
  let db;
  try {
    verifyTarget(process.env, process.argv.slice(2));
    const { PrismaClient } = require("@prisma/client");
    db = new PrismaClient({ log: [] });
    const cluster = await readCluster(db);
    await db.$disconnect();
    console.log(JSON.stringify({ result: "PASS", cluster }));
  } catch {
    await db?.$disconnect().catch(() => {});
    console.error(JSON.stringify({ result: "FAIL", reason: "RAILWAY_CLUSTER_PROBE_FAILED" }));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  const deadline = setTimeout(() => {
    console.error(JSON.stringify({ result: "FAIL", reason: "RAILWAY_CLUSTER_PROBE_TIMEOUT" }));
    process.exit(1);
  }, 20000);
  main().finally(() => clearTimeout(deadline));
}
module.exports = { verifyTarget, readCluster };
