"use strict";

const { readdir, readFile } = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { checkBudget } = require("./check-ai-release-budget");

async function checkMigrations(db, phase, dir = path.join(__dirname, "../prisma/migrations")) {
  const dirs = (await readdir(dir, { withFileTypes: true })).filter(entry => entry.isDirectory())
    .map(entry => entry.name).sort();
  const manifest = new Map(await Promise.all(dirs.map(async name => [name, createHash("sha256")
    .update(await readFile(path.join(dir, name, "migration.sql"))).digest("hex")])));
  const applied = await db.$queryRaw`
    SELECT migration_name AS name, checksum, finished_at IS NOT NULL AS finished
    FROM "_prisma_migrations" WHERE rolled_back_at IS NULL
  `;
  const seen = new Set();
  const mismatches = [];
  for (const row of applied) {
    if (!row.finished) throw new Error("MIGRATION_LEDGER_UNFINISHED");
    if (seen.has(row.name)) throw new Error("MIGRATION_LEDGER_DUPLICATE");
    if (!manifest.has(row.name)) throw new Error("MIGRATION_LEDGER_UNKNOWN_MIGRATION");
    if (manifest.get(row.name) !== row.checksum) mismatches.push(row.name);
    seen.add(row.name);
  }
  if (mismatches.length) {
    const error = new Error("MIGRATION_LEDGER_CHECKSUM_MISMATCH");
    error.migrations = mismatches.filter(name => /^\d{14}_[a-zA-Z0-9_]{1,100}$/.test(name)).sort();
    throw error;
  }
  if (!seen.has("20261113225000_whatsapp_messages")) throw new Error("PRODUCTION_BASELINE_MISSING");
  const pending = dirs.filter(name => !seen.has(name));
  if (phase === "after" && pending.length) throw new Error("MIGRATIONS_PENDING");
  if (pending.length && dirs.slice(dirs.indexOf(pending[0])).some(name => seen.has(name)))
    throw new Error("MIGRATION_LEDGER_GAP");
  return pending;
}

function origin(key) {
  const url = new URL(process.env[key]);
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash ||
      url.username || url.password) throw new Error("INVALID_SMOKE_ORIGIN");
  return url.origin;
}

async function smoke() {
  const api = origin("PRZEMAI_SMOKE_API");
  const web = origin("PRZEMAI_SMOKE_WEB");
  const get = url => fetch(url, { redirect: "manual", signal: AbortSignal.timeout(8000) });
  const health = await get(api + "/health");
  if (!health.ok || (await health.json()).status !== "ok") throw new Error("API_HEALTH_FAILED");
  if ((await get(api + "/api/chat")).status !== 401) throw new Error("ANONYMOUS_CHAT_NOT_DENIED");
  for (const route of ["/login", "/privacy", "/terms", "/data-deletion"]) {
    const response = await get(web + route);
    if (!response.ok || !(response.headers.get("content-type") || "").includes("text/html"))
      throw new Error("PUBLIC_ROUTE_FAILED");
  }
}

async function main() {
  const phase = process.argv[2];
  if (!["before", "after", "smoke"].includes(phase)) throw new Error("PASS_BEFORE_AFTER_OR_SMOKE");
  if (phase === "smoke") {
    await smoke();
    console.log(JSON.stringify({ smoke: "PASS" }));
    return;
  }

  const { EXPECTED_DATABASE_NAME, EXPECTED_WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ORGANIZATION_ID,
    WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN } = process.env;
  if (!EXPECTED_DATABASE_NAME || !process.env.DATABASE_URL) throw new Error("DATABASE_IDENTITY_REQUIRED");
  if (!WHATSAPP_APP_SECRET || !WHATSAPP_VERIFY_TOKEN || !WHATSAPP_ORGANIZATION_ID ||
      !/^\d{1,32}$/.test(WHATSAPP_PHONE_NUMBER_ID || "") ||
      WHATSAPP_PHONE_NUMBER_ID !== EXPECTED_WHATSAPP_PHONE_NUMBER_ID) throw new Error("WHATSAPP_BINDING_MISMATCH");
  const db = require("../lib/prisma");
  try {
    const pending = await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [database] = await tx.$queryRaw`SELECT current_database() AS name`;
      if (database.name !== EXPECTED_DATABASE_NAME) throw new Error("DATABASE_IDENTITY_MISMATCH");
      const org = await tx.organization.findUnique({ where: { id: WHATSAPP_ORGANIZATION_ID },
        select: { name: true, displayName: true, status: true } });
      if (org?.status !== "ACTIVE" || ![org.name, org.displayName].some(name => /^dekonica\b/i.test(name?.trim() || "")))
        throw new Error("DEKONICA_BINDING_MISMATCH");
      const migrations = await checkMigrations(tx, phase);
      if (phase === "after") await checkBudget(tx);
      return migrations;
    });
    console.log(JSON.stringify({ phase, whatsappBinding: "PASS", pending }));
  } finally { await db.$disconnect(); }
}

if (require.main === module) main().catch(error => {
  console.error(/^[A-Z][A-Z0-9_]{2,80}$/.test(error.message) ? error.message : error.code || "PREFLIGHT_FAILED");
  process.exitCode = 1;
});
module.exports = { checkMigrations, smoke };
