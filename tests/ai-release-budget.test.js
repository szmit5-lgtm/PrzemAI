"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { checkBudget } = require("../scripts/check-ai-release-budget");

test("release budget verifies a three-part plan without calling OpenAI", async () => {
  const env = {
    OPENAI_API_KEY: "synthetic",
    OPENAI_DAILY_REQUEST_LIMIT: "250",
    OPENAI_MONTHLY_BUDGET_PLN: "200",
    OPENAI_PRICE_BOUNDS_JSON: JSON.stringify({
      "gpt-5.5": { input: 1, output: 1, validUntil: new Date(Date.now() + 60000).toISOString() }
    })
  };
  const usage = { daily: 0, monthly: 0n };
  const db = { $queryRaw: async () => [usage] };
  assert.deepEqual(await checkBudget(db, env), { daily: 250, monthlyMicroPln: "200000000" });
  for (const change of [{ OPENAI_DAILY_REQUEST_LIMIT: "249" }, { OPENAI_MONTHLY_BUDGET_PLN: "199.99" }, { OPENAI_MONTHLY_BUDGET_PLN: "500" }]) {
    await assert.rejects(checkBudget(db, { ...env, ...change }), /AI_APPROVED_LIMIT_MISMATCH/);
  }
  for (const change of [{ OPENAI_DAILY_REQUEST_LIMIT: "0" }, { OPENAI_MONTHLY_BUDGET_PLN: "0" }]) {
    await assert.rejects(checkBudget({ $queryRaw: () => assert.fail("disabled AI must not query usage") }, { ...env, ...change }), /AI_ADMIN_DISABLED/);
  }
  usage.daily = 248;
  await assert.rejects(checkBudget(db, env), /AI_DAILY_HEADROOM/);
  usage.daily = 0;
  usage.monthly = 200000000n;
  await assert.rejects(checkBudget(db, env), /AI_MONTHLY_HEADROOM/);
  await assert.rejects(checkBudget(db, { ...env, OPENAI_API_KEY: "" }), /MISSING_OPENAI_API_KEY/);
  await assert.rejects(checkBudget(db, { ...env, OPENAI_PRICE_BOUNDS_JSON: "{}" }), { code: "AI_PRICE_UNAVAILABLE" });
});

test("the approved gross ceiling is configurable up to 500 PLN and fails closed above it", () => {
  const { monthlyLimit, dailyLimit } = require("../lib/openAIRequestPolicy");
  assert.equal(monthlyLimit("500"), 500000000n);
  assert.equal(monthlyLimit("499.99"), 499990000n);
  assert.throws(() => monthlyLimit("500.01"), { code: "AI_BUDGET_CONFIGURATION" });
  assert.throws(() => dailyLimit("invalid"), { code: "AI_BUDGET_CONFIGURATION" });
});

test("the OpenAI SDK wraps the local configuration failure without sending a request", async () => {
  const OpenAI = require("openai");
  const { openAIRequestPolicy, monthlyLimit } = require("../lib/openAIRequestPolicy");
  const { describeFailure } = require("../lib/aiFailure");
  const client = new OpenAI({
    apiKey: "synthetic",
    ...openAIRequestPolicy({
      limit: () => 1,
      monthly: () => monthlyLimit("501"),
      fetchRequest: () => assert.fail("Invalid configuration must not reach OpenAI")
    })
  });
  await assert.rejects(client.responses.create({ model: "gpt-5.5", input: "synthetic" }), error => {
    assert.equal(error.constructor.name, "APIConnectionError");
    assert.equal(describeFailure(error)?.code, "AI_BUDGET_CONFIGURATION");
    return true;
  });
});

test("zero budget and malformed prices fail without reservations or provider requests", async () => {
  const { openAIRequestPolicy } = require("../lib/openAIRequestPolicy");
  const options = { limit: () => 1, monthly: () => 500000000n, priceBounds: "{",
    db: { $transaction: () => assert.fail("no reservation") },
    fetchRequest: () => assert.fail("no provider request") };
  const url = "https://api.openai.com/v1/responses";
  const request = { method: "POST", body: JSON.stringify({
    model: "gpt-5.5", max_output_tokens: 10,
    input: [{ role: "user", content: [{ type: "input_text", text: "test" }] }]
  }) };
  await assert.rejects(openAIRequestPolicy(options).fetch(url, request), { code: "AI_PRICE_UNAVAILABLE" });
  await assert.rejects(openAIRequestPolicy({ ...options, monthly: () => 0n }).fetch(url, request),
    { code: "AI_MONTHLY_BUDGET_LIMIT" });
});

test("production reports reject drift, incorrect SHA or cluster, and values other than the exact 200 PLN pilot", () => {
  const { compareProductionReports } = require("../scripts/check-ai-release-budget");
  const api = { result: "PASS", service: "api", shaMatches: true,
    releaseSha: "a".repeat(40), cluster: "7673220878021664822",
    migrationsPending: 0, daily: 250, monthlyMicroPln: "200000000", quoteFingerprint: "a".repeat(64) };
  const worker = { ...api, service: "worker" };
  assert.equal(compareProductionReports(api, worker), true);
  assert.equal(compareProductionReports(api, api), false);
  for (const change of [{ daily: 249 }, { daily: 251 }, { monthlyMicroPln: "199990000" }, { monthlyMicroPln: "500000000" }]) {
    assert.equal(compareProductionReports({ ...api, ...change }, { ...worker, ...change }), false);
  }
  for (const change of [{ daily: 99 }, { monthlyMicroPln: "500000000" }, { quoteFingerprint: "b".repeat(64) }, { shaMatches: false },
    { cluster: "7708100274115854395" }, { migrationsPending: 1 },
    { releaseSha: "b".repeat(40) }, { releaseSha: "not-a-sha" }]) {
    assert.equal(compareProductionReports(api, { ...worker, ...change }), false);
  }
  assert.equal(compareProductionReports({ ...api, monthlyMicroPln: "500000001" },
    { ...worker, monthlyMicroPln: "500000001" }), false);
});


test("runtime verifier requires the explicitly approved deployment SHA", async () => {
  const { productionReport } = require("../scripts/check-ai-release-budget");
  await assert.rejects(productionReport({}, {}, undefined), /AI_EXPECTED_SHA_INVALID/);
  await assert.rejects(productionReport({}, {}, "not-a-sha"), /AI_EXPECTED_SHA_INVALID/);
});
