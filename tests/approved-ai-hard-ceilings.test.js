"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { dailyLimit, monthlyLimit, reserveBoundedAudio } = require("../lib/openAIRequestPolicy");

test("configured daily and monthly hard ceilings", () => {
  assert.equal(dailyLimit("250"), 250);
  assert.equal(dailyLimit("0"), 0);
  assert.throws(() => dailyLimit("251"), { code: "AI_BUDGET_CONFIGURATION" });
  assert.equal(monthlyLimit("200"), 200000000n);
  assert.throws(() => monthlyLimit("200.01"), { code: "AI_BUDGET_CONFIGURATION" });
});

test("audio reservation cannot bypass hard ceilings through injected limits", async () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  const quote = JSON.stringify({ validUntil: "2027-01-01T00:00:00Z", maxMicroPlnPer60Seconds: 1 });
  let calls = 0;
  const db = { $transaction: async () => { calls++; throw new Error("unexpected database access"); } };
  for (const limit of [251, -1, 1.5]) {
    await assert.rejects(reserveBoundedAudio({ db, quote, now, limit, ceiling: 200000000n }), { code: "AI_BUDGET_CONFIGURATION" });
  }
  await assert.rejects(reserveBoundedAudio({ db, quote, now, limit: 250, ceiling: 200000001n }), { code: "AI_BUDGET_CONFIGURATION" });
  await assert.rejects(reserveBoundedAudio({ db, quote, now, limit: 0, ceiling: 200000000n }), { code: "AI_ADMIN_DISABLED" });
  assert.equal(calls, 0);
});

test("zero limits disable chat before pricing or reservation, including wrapped SDK errors", async () => {
  const { openAIRequestPolicy } = require("../lib/openAIRequestPolicy");
  const { describeFailure } = require("../lib/aiFailure");
  const db = { $transaction: () => assert.fail("disabled chat must not reserve budget") };
  for (const [limit, ceiling] of [[0, 200000000n], [250, 0n]]) {
    const policy = openAIRequestPolicy({ db, limit: () => limit, monthly: () => ceiling,
      fetchRequest: () => assert.fail("disabled chat must not send") });
    await assert.rejects(policy.fetch("http://127.0.0.1/v1/responses", {}), error => {
      assert.deepEqual(describeFailure({ cause: error }), {
        code: "AI_ADMIN_DISABLED", status: 503, message: "Czat jest wyłączony"
      });
      return true;
    });
    await assert.rejects(reserveBoundedAudio({ db, limit, ceiling }), { code: "AI_ADMIN_DISABLED" });
  }
  assert.equal(describeFailure({ code: "AI_DAILY_REQUEST_LIMIT" }).status, 429);
  assert.equal(describeFailure({ code: "AI_MONTHLY_BUDGET_LIMIT" }).status, 429);
});

test("trial transport denies external hosts before reserving or sending even with a valid quote", async () => {
  const { openAIRequestPolicy } = require("../lib/openAIRequestPolicy");
  const policy = openAIRequestPolicy({
    db: { $transaction: () => assert.fail("must not reserve budget") },
    fetchRequest: () => assert.fail("must not send"),
    limit: () => 250, monthly: () => 200000000n,
    priceBounds: JSON.stringify({ "gpt-5.5": {
      input: 1, output: 1, validUntil: new Date(Date.now() + 60000).toISOString()
    } })
  });
  const request = { method: "POST", body: JSON.stringify({
    model: "gpt-5.5", max_output_tokens: 10,
    input: [{ role: "user", content: [{ type: "input_text", text: "test" }] }]
  }) };
  for (const url of ["https://api.openai.com/v1/responses", "http://127.0.0.1.example.org/v1/responses",
      "http://127.0.0.1:8080@example.org/v1/responses"]) {
    await assert.rejects(policy.fetch(url, request), { code: "AI_ADMIN_DISABLED" });
  }
});

test("trial blocks text and voice before any client, normalization or database work", async t => {
  const AIEngine = require("../core/ai/AIEngine");
  const { VoiceTranscriptionService } = require("../api/services/VoiceTranscriptionService");
  const key = process.env.OPENAI_API_KEY;
  t.after(() => {
    if (key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = key;
  });
  process.env.OPENAI_API_KEY = "synthetic";
  const engine = new AIEngine();
  await assert.rejects(engine.ask("test"), { code: "AI_ADMIN_DISABLED" });
  assert.equal(engine._client, null);
  const voice = new VoiceTranscriptionService({ normalize: () => assert.fail("must not decode audio") });
  await assert.rejects(voice.transcribe({ buffer: Buffer.alloc(20) }), { code: "AI_ADMIN_DISABLED" });
});
