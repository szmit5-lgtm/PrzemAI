"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
global.prisma = {};
const { fromWhatsApp, fromTelegram } = require("../api/services/MessagingMediaService");
const { approveAndSend, draftDigest } = require("../api/services/WhatsAppOutboundService");
const { reserveBoundedAudio } = require("../lib/openAIRequestPolicy");

test("WhatsApp accepts bounded documents from Meta and never forwards its token to another host", async () => {
  const body = Buffer.from("fixture");
  const request = [];
  const meta = url => Response.json({ id: "42", url, mime_type: "application/pdf", file_size: body.length });
  const approved = "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=42";
  const media = { id: "42", type: "document" };
  const fetchRequest = async (url, options) => {
    request.push(url);
    assert.equal(options.redirect, "error");
    return request.length === 1 ? meta(approved) : new Response(body);
  };
  assert.deepEqual(await fromWhatsApp(media, "700", { token: "synthetic", fetchRequest,
    extract: async file => ({ name: file.originalname, text: file.buffer.toString() }) }),
  { attachment: { name: "whatsapp.pdf", text: "fixture" } });
  assert.deepEqual(request, ["https://graph.facebook.com/v24.0/42?phone_number_id=700", approved]);
  await assert.rejects(fromWhatsApp(media, "700", { token: "synthetic", fetchRequest: async url => {
    assert.match(url, /^https:\/\/graph\.facebook\.com\//);
    return meta("https://example.invalid/whatsapp_business/attachments/");
  } }), /Untrusted/);
});

test("Telegram photos stay within the supported path and media limits", async () => {
  const bytes = Buffer.from("img");
  let requests = 0;
  const mockFetch = async (_url, options) => {
    assert.equal(options.redirect, "error");
    return ++requests === 1 ? Response.json({ result: { file_path: "photos/file_1.jpg" } }) : new Response(bytes);
  };
  assert.equal(await fromTelegram({ photo: [{ file_id: "A", file_size: 3 }] }, {
    token: "mock", fetchRequest: mockFetch,
    extract: async ({ buffer }) => buffer.toString()
  }), "img");
  await assert.rejects(fromTelegram({ photo: [{ file_id: "A", file_size: 5 * 1024 * 1024 }] }, {
    token: "mock", fetchRequest: () => assert.fail("Oversized photo must not be downloaded")
  }), /Unsupported/);
});

test("WhatsApp retains ambiguous delivery and refuses a retry", async () => {
  const source = { id: "fixture", phoneNumberId: "700", organizationId: "org", contactWaId: "48123456789",
    draftState: "READY", receivedAt: new Date(1000), metadata: { providerTimestamp: 1 } };
  let status, sends = 0;
  const db = { whatsAppOutbound: {
    create: async () => {
      if (status) throw Object.assign(new Error("duplicate"), { code: "P2002" });
      status = "CLAIMED";
      return { id: "new-outbox-id" };
    },
    updateMany: async ({ data }) => { status = data.status; }
  } };
  const options = { db, source, userId: "owner", token: "mock", now: 1500, enabled: true,
    digest: draftDigest("Hej"), getDraft: async () => "Hej",
    fetchRequest: async () => { sends++; throw new Error("timeout"); } };
  await assert.rejects(approveAndSend({ ...options, enabled: false }), { status: 503 });
  await assert.rejects(approveAndSend({ ...options, now: 1000 + 86400000 }), { status: 409 });
  await assert.rejects(approveAndSend({ ...options, source: { ...source, metadata: {} } }), { status: 409 });
  assert.equal(sends, 0);
  await assert.rejects(approveAndSend(options), /timeout/);
  assert.equal(status, "UNCONFIRMED");
  await assert.rejects(approveAndSend(options), { status: 409 });
  assert.equal(sends, 1);
});

test("bounded voice shares the daily and monthly reservation and fails closed without a quote", async () => {
  const query = [];
  const db = { $transaction: async callback => callback({
    $queryRaw: async (parts, ...values) => { query.push({ sql: parts.join(""), values }); return [{ ok: 1 }]; }
  }) };
  const quote = JSON.stringify({ validUntil: "2030-01-01", maxMicroPlnPer60Seconds: 300 });
  await assert.rejects(reserveBoundedAudio({ db, quote: "{}", limit: 1, ceiling: 400n }), { code: "AI_PRICE_UNAVAILABLE" });
  await assert.rejects(reserveBoundedAudio({ db, quote, limit: 1, ceiling: 299n }), { code: "AI_MONTHLY_BUDGET_LIMIT" });
  assert.equal(query.length, 0);
  await reserveBoundedAudio({ db, quote, limit: 1, ceiling: 400n });
  assert.match(query[0].sql, /OpenAIRequestBudget/);
  assert.match(query[1].sql, /OpenAIMonthlyBudget/);
  assert.deepEqual(query[1].values, [300n, 300n, 400n, 400n]);
});

test("WhatsApp validates voice bytes before using the transcription budget", async () => {
  const bytes = Buffer.from("voice");
  const { createHash } = require("node:crypto");
  const hash = createHash("sha256").update(bytes).digest("base64");
  async function decode(sha256, file_size = bytes.length) {
    return fromWhatsApp({ id: "42", type: "audio" }, "700", {
      token: "synthetic",
      fetchRequest: async url => url.startsWith("https://graph.facebook.com/")
        ? Response.json({ id: "42", url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=42",
          mime_type: "Audio/Ogg; codecs=opus", file_size, sha256 })
        : new Response(bytes),
      transcriber: { transcribe: async ({ buffer }) => {
        assert.ok([hash, Buffer.from(hash, "base64").toString("hex")].includes(sha256));
        assert.equal(file_size, bytes.length);
        return buffer.toString();
      } }
    });
  }
  assert.deepEqual(await decode(hash), { transcript: "voice" });
  assert.deepEqual(await decode(Buffer.from(hash, "base64").toString("hex")), { transcript: "voice" });
  await assert.rejects(decode("AAAA"), /integrity/);
  await assert.rejects(decode(hash, 1), /limit/);
});
