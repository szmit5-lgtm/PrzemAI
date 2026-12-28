"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { dailyLimit, monthlyLimit, reserveBoundedAudio } = require("../lib/openAIRequestPolicy");

test("configured daily and monthly hard ceilings", () => {
  assert.equal(dailyLimit("250"), 250);
  assert.equal(dailyLimit("0"), 0);
  assert.throws(() => dailyLimit("251"), { code: "AI_BUDGET_CONFIGURATION" });
  assert.equal(monthlyLimit("500"), 500000000n);
  assert.throws(() => monthlyLimit("500.01"), { code: "AI_BUDGET_CONFIGURATION" });
});

test("audio reservation cannot bypass hard ceilings through injected limits", async () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  const quote = JSON.stringify({ validUntil: "2027-01-01T00:00:00Z", maxMicroPlnPer60Seconds: 1 });
  let calls = 0;
  const db = { $transaction: async () => { calls++; throw new Error("unexpected database access"); } };
  for (const limit of [251, -1, 1.5]) {
    await assert.rejects(reserveBoundedAudio({ db, quote, now, limit, ceiling: 500000000n }), { code: "AI_BUDGET_CONFIGURATION" });
  }
  await assert.rejects(reserveBoundedAudio({ db, quote, now, limit: 250, ceiling: 500000001n }), { code: "AI_BUDGET_CONFIGURATION" });
  await assert.rejects(reserveBoundedAudio({ db, quote, now, limit: 0, ceiling: 500000000n }), { code: "AI_DAILY_REQUEST_LIMIT" });
  assert.equal(calls, 0);
});
