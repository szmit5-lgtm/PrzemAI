"use strict";

// Read-only, with no call to OpenAI. Run from the candidate's API and worker
// environments after validating the database identity and deploying the schema.
const { dailyLimit, monthlyLimit, estimateRequest } = require("../lib/openAIRequestPolicy");

// The rollout must match the current pilot, independently of the global policy ceiling.
const PILOT_MONTHLY_MICRO_PLN = 200000000n;

async function checkBudget(db, env = process.env, models = ["gpt-5.5"]) {
  const requireSetting = name => {
    if (!env[name]?.trim()) throw new Error("MISSING_" + name);
    return env[name];
  };
  requireSetting("OPENAI_API_KEY");
  const daily = dailyLimit(requireSetting("OPENAI_DAILY_REQUEST_LIMIT"));
  const monthly = monthlyLimit(requireSetting("OPENAI_MONTHLY_BUDGET_PLN"));
  if (daily === 0 || monthly === 0n) throw new Error("AI_ADMIN_DISABLED");
  if (daily !== 250 || monthly !== PILOT_MONTHLY_MICRO_PLN) throw new Error("AI_APPROVED_LIMIT_MISMATCH");
  const prices = requireSetting("OPENAI_PRICE_BOUNDS_JSON");
  const costs = models.map(model => estimateRequest("https://api.openai.com/v1/responses", {
    method: "POST",
    body: JSON.stringify({
      model, max_output_tokens: 1000,
      input: [
        { role: "system", content: [{ type: "input_text", text: "Próba gotowości General Agent" }] },
        { role: "user", content: [{ type: "input_text", text: "Dane syntetyczne. ".repeat(256) }] }
      ]
    })
  }, prices));
  const cost = costs.reduce((max, value) => value > max ? value : max, 0n);
  const [usage] = await db.$queryRaw`
    SELECT
      COALESCE((SELECT "requests" FROM "OpenAIRequestBudget"
        WHERE "day" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date), 0) AS "daily",
      COALESCE((SELECT "reservedMicroPln" FROM "OpenAIMonthlyBudget"
        WHERE "month" = date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date), 0) AS "monthly"
  `;
  if (daily - Number(usage.daily) < 3) throw new Error("AI_DAILY_HEADROOM");
  if (monthly - BigInt(usage.monthly) < 3n * cost) throw new Error("AI_MONTHLY_HEADROOM");
  return { daily, monthlyMicroPln: String(monthly) };
}

const SHA_RE = /^[a-f0-9]{40}$/;
const clusterId = "7673220878021664822";
const modelNames = ["gpt-5.5", "gpt-6.1-sol", "gpt-6.1-terra", "gpt-6-astra", "gpt-6-luna"];

async function productionReport(db, env = process.env, expectedSha) {
  if (!SHA_RE.test(expectedSha || "")) throw new Error("AI_EXPECTED_SHA_INVALID");
  const deployedSha = env.RAILWAY_GIT_COMMIT_SHA;
  const shaMatches = deployedSha === expectedSha;
  const service = { PrzemAI: "api", "PrzemAI-worker-production": "worker" }[env.RAILWAY_SERVICE_NAME];
  if (!service || env.RAILWAY_PROJECT_ID !== "8b898b94-7bca-4a34-af28-8f114d776825" ||
      env.RAILWAY_ENVIRONMENT_NAME !== "production") throw new Error("AI_RUNTIME_TARGET_MISMATCH");
  return db.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [identity] = await tx.$queryRaw`
      SELECT system_identifier::text AS cluster FROM pg_control_system()
      WHERE current_setting('transaction_read_only') = 'on'
    `;
    if (identity?.cluster !== clusterId) throw new Error("AI_DB_CLUSTER_MISMATCH");
    await require("./preflightP1").checkMigrations(tx, "after");
    const configured = JSON.parse(env.OPENAI_PRICE_BOUNDS_JSON || "{}");
    const selected = await tx.userSettings.findMany({ distinct: ["aiModel"], select: { aiModel: true } });
    if (selected.some(({ aiModel }) => !modelNames.includes(aiModel))) throw new Error("AI_MODEL_UNVERIFIED");
    const models = modelNames.filter(model =>
      model === "gpt-5.5" || configured?.[model] || selected.some(row => row.aiModel === model));
    const limits = await checkBudget(tx, env, models);
    const quotes = models.map(model => {
      const { input, output, validUntil } = configured[model];
      return [model, input, output, new Date(validUntil).toISOString()];
    });
    const quoteFingerprint = require("node:crypto").createHash("sha256").update(JSON.stringify(quotes)).digest("hex");
    return { result: shaMatches ? "PASS" : "FAIL", service, releaseSha: deployedSha, shaMatches, cluster: clusterId,
      migrationsPending: 0, ...limits, quoteFingerprint, quotedModels: models,
      quoteCurrencyAndTax: "OPERATOR_ATTESTATION_REQUIRED", rollback: "RAILWAY_ATTESTATION_REQUIRED" };
  }, { timeout: 30000 });
}

function compareProductionReports(api, worker) {
  return api?.service === "api" && worker?.service === "worker" && ["releaseSha", "cluster", "daily", "monthlyMicroPln", "quoteFingerprint"].every(key => api[key] === worker[key]) &&
    [api, worker].every(report => report.result === "PASS" && report.shaMatches === true &&
      report.cluster === clusterId && SHA_RE.test(report.releaseSha || "") && report.migrationsPending === 0 &&
      report.daily === 250 && report.monthlyMicroPln === String(PILOT_MONTHLY_MICRO_PLN) && /^[a-f0-9]{64}$/.test(report.quoteFingerprint));
}

async function main(args) {
  if (args[0] === "--compare" && args.length === 3) {
    const { readFile } = require("node:fs/promises");
    const [api, worker] = await Promise.all(args.slice(1).map(async file => JSON.parse(await readFile(file, "utf8"))));
    if (!compareProductionReports(api, worker)) throw new Error("AI_SHARED_BUDGET_MISMATCH");
    console.log("AI_SHARED_BUDGET_PASS");
    return;
  }
  if (args.length && (args.length !== 2 || args[0] !== "--production" || !SHA_RE.test(args[1])))
    throw new Error("AI_BUDGET_ARGUMENT_INVALID");
  const db = require("../lib/prisma");
  try {
    if (args.length) {
      const report = await productionReport(db, process.env, args[1]);
      console.log(JSON.stringify(report));
      if (report.result !== "PASS") process.exitCode = 1;
    } else {
      await checkBudget(db);
      console.log("AI_BUDGET_READY_FOR_SYNTHETIC_THREE_PART_PLAN");
    }
  } finally { await db.$disconnect(); }
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  const safe = /^(?:MISSING_OPENAI_(?:API_KEY|DAILY_REQUEST_LIMIT|MONTHLY_BUDGET_PLN|PRICE_BOUNDS_JSON)|AI_(?:ADMIN_DISABLED|APPROVED_LIMIT_MISMATCH|DAILY_HEADROOM|MONTHLY_HEADROOM|DB_CLUSTER_MISMATCH|RUNTIME_TARGET_MISMATCH|MODEL_UNVERIFIED|SHARED_BUDGET_MISMATCH|BUDGET_ARGUMENT_INVALID|EXPECTED_SHA_INVALID)|MIGRATIONS_PENDING|MIGRATION_LEDGER_[A-Z_]+|PRODUCTION_BASELINE_MISSING)$/;
  const code = error.code === "AI_PRICE_UNAVAILABLE" || error.code === "AI_BUDGET_CONFIGURATION" ? error.code : null;
  console.error(JSON.stringify({ result: "FAIL", reason: code || (safe.test(error.message) ? error.message : "AI_BUDGET_CHECK_FAILED") }));
  process.exitCode = 1;
});

module.exports = { checkBudget, productionReport, compareProductionReports };
