"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const OpenAI = require("openai");
const { toFile } = require("openai/uploads");
const { openAIRequestPolicy, reserveBoundedAudio, monthlyLimit } = require("../lib/openAIRequestPolicy");
const { describeFailure } = require("../lib/aiFailure");

const keys = ["OPENAI_DAILY_REQUEST_LIMIT", "OPENAI_MONTHLY_BUDGET_PLN"];
const validUntil = "2099-01-01T00:00:00Z";
const priceBounds = JSON.stringify({"gpt-5.5": { input: 1, output: 1, validUntil }});
const quote = JSON.stringify({maxMicroPlnPer60Seconds: 1, validUntil});
const url = "https://api.openai.com/v1/responses";
const init = {method:"POST", body:JSON.stringify({
  model:"gpt-5.5", max_output_tokens:10,
  input:[{role:"user", content:[{type:"input_text", text:"synthetic"}]}]
})};

function setLimits(daily, monthly) {
  [daily, monthly].forEach((value, i) => {
    if (value === undefined) delete process.env[keys[i]];
    else process.env[keys[i]] = value;
  });
}
async function isolatedEnv(fn) {
  const values = keys.map(key => process.env[key]);
  try { await fn(); } finally { setLimits(...values); }
}
function blocked() {
  return {
    db: {$transaction() { assert.fail("Unexpected ledger reservation"); }},
    priceBounds,
    fetchRequest() { assert.fail("Unexpected provider transport"); }
  };
}

test("unconfigured, zero, invalid or stale pilot fails closed for text and voice before provider or ledger", () => isolatedEnv(async () => {
  for (const [daily, monthly, code] of [
    [undefined,"200","AI_DAILY_REQUEST_LIMIT"],
    ["250",undefined,"AI_MONTHLY_BUDGET_LIMIT"],
    ["0","200","AI_DAILY_REQUEST_LIMIT"],
    ["250","0","AI_MONTHLY_BUDGET_LIMIT"],
    ["bad","200","AI_BUDGET_CONFIGURATION"],
    ["251","200","AI_BUDGET_CONFIGURATION"],
    ["250","500","AI_BUDGET_CONFIGURATION"],
    ["250","200.01","AI_BUDGET_CONFIGURATION"]
  ]) {
    setLimits(daily, monthly);
    const options = blocked();
    await assert.rejects(openAIRequestPolicy(options).fetch(url, init), {code});
    await assert.rejects(reserveBoundedAudio({db:options.db, quote}), {code});
  }
  assert.equal(monthlyLimit("500"), 500000000n);
}));

test("configured 200 PLN pilot permits both providers only after shared reservation", () => isolatedEnv(async () => {
  setLimits("250", "200");
  let reservations = 0, transports = 0;
  const db = {$transaction: async fn => {
    await fn({$queryRaw: async () => [{}]});
    reservations++;
  }};
  const policy = openAIRequestPolicy({db, priceBounds, fetchRequest: async () => {
    assert.equal(reservations, 1);
    transports++;
    return {ok:true};
  }});
  await policy.fetch(url, init);
  await reserveBoundedAudio({db, quote});
  assert.equal(reservations, 2);
  assert.equal(transports, 1);
}));

test("actual SDK refuses unpriced OCR and legacy audio before transport with pilot enabled", () => isolatedEnv(async () => {
  setLimits("250", "200");
  const sdk = new OpenAI({apiKey:"synthetic-not-real", ...openAIRequestPolicy(blocked())});
  const scan = {model:"gpt-5.5", max_output_tokens:4096, input:[{role:"user", content:[
    {type:"input_text", text:"synthetic scan"},
    {type:"input_file", filename:"document.pdf", file_data:"data:application/pdf;base64,ZmFrZQ=="}
  ]}]};
  await assert.rejects(sdk.responses.create(scan), e => describeFailure(e)?.code === "AI_UNMETERED_REQUEST");
  const file = await toFile(Buffer.from("synthetic"), "voice.wav", {type:"audio/wav"});
  await assert.rejects(sdk.audio.transcriptions.create({file, model:"gpt-4o-mini-transcribe"}), e => describeFailure(e)?.code === "AI_UNMETERED_REQUEST");
}));
