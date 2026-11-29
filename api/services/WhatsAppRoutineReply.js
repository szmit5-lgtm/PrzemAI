"use strict";

const EXPIRES_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_AGE_MS = 60_000;
const replies = [
  [/^(?:cześć|hej|dzień dobry|dobry wieczór|witaj)[ !.]*$/iu,
    "Dzień dobry! Tu asystent PrzemAI. W czym mogę pomóc?"],
  [/^(?:co potrafisz|jakie masz możliwości|jak możesz mi pomóc)[ ?.]*$/iu,
    "Tu asystent PrzemAI. Mogę pomóc uporządkować pytania o finanse, dokumenty i inwestycje w wybranej spółce."],
  [/^(?:dziękuję|dzięki|wielkie dzięki|bardzo dziękuję)[ !.]*$/iu,
    "Proszę bardzo. Jeśli potrzebujesz pomocy, napisz do PrzemAI."],
  [/^(?:jak się masz|co słychać)[ ?.]*$/iu,
    "Tu asystent PrzemAI. Jestem gotowy pomóc."]
];
const OPT_OUT = /^(?:stop|wypisz mnie|wyłącz odpowiedzi)(?:[ !.]*)$/iu;

function routineReply(text) {
  if (typeof text !== "string" || text.length > 100 || /[\r\n]/.test(text)) return null;
  return replies.find(([pattern]) => pattern.test(text.trim().normalize("NFC")))?.[1] ?? null;
}

function autoEnabled(env = process.env) {
  return env.WHATSAPP_AUTO_REPLY_ENABLED === "true" &&
    env.WHATSAPP_OUTBOUND_ENABLED === "true" && Boolean(env.WHATSAPP_ACCESS_TOKEN);
}

async function updateConsent(db, scope, userId, enabled, threadId = null, now = Date.now()) {
  const { getBinding } = require("./WhatsAppChatService");
  const binding = await getBinding(db, scope);
  if (binding?.userId !== userId) throw Object.assign(new Error("Brak powiązania kanału."), { status: 403 });
  const autoReplyUntil = enabled ? new Date(now + EXPIRES_MS).toISOString() : null;
  const result = await db.history.updateMany({
    where: { id: binding.id, userId, report: { equals: binding.report } },
    data: { report: { ...binding.report, autoReplyUntil, autoReplyThreadId: enabled ? threadId : null } }
  });
  if (result.count !== 1) throw Object.assign(new Error("Powiązanie zmieniło się."), { status: 409 });
  return autoReplyUntil;
}

async function autoReply(db, externalMessageId, { enabled = autoEnabled(), now = Date.now, send, prepare } = {}) {
  if (!enabled) return false;
  const { getBinding, prepareDraft } = require("./WhatsAppChatService");
  const { approveAndSend, draftDigest } = require("./WhatsAppOutboundService");
  const source = await db.whatsAppMessage.findUnique({ where: { externalMessageId } });
  const expected = routineReply(source?.text);
  if (!expected || source.direction !== "INBOUND" || source.messageType !== "text" ||
      source.draftState !== null || !source.metadata?.chatUserId ||
      !Number.isSafeInteger(source.metadata.providerTimestamp)) return false;
  const age = now() - source.metadata.providerTimestamp * 1000;
  if (age < 0 || age >= MAX_AGE_MS) return false;
  const scope = { organizationId: source.organizationId, phoneNumberId: source.phoneNumberId,
    contactWaId: source.contactWaId };
  const userId = source.metadata.chatUserId;

  async function consent() {
    const binding = await getBinding(db, scope);
    return binding?.userId === userId && Date.parse(binding.report.autoReplyUntil) > now() ? binding : null;
  }

  const binding = await consent();
  if (!binding || Date.parse(binding.report.lastAutoReplyAt) > now() - MAX_AGE_MS) return false;
  const claim = await db.history.updateMany({
    where: { id: binding.id, userId, report: { equals: binding.report } },
    data: { report: { ...binding.report, lastAutoReplyAt: new Date(now()).toISOString() } }
  });
  if (!claim.count || !await consent()) return false;

  const draft = await (prepare || prepareDraft)(db, scope, userId, source,
    binding.report.autoReplyThreadId || null, { routineOnly: true });
  if (draft !== expected) return false;
  const ready = await db.whatsAppMessage.findUnique({ where: { id: source.id } });
  await (send || approveAndSend)({ db, source: ready, userId, digest: draftDigest(expected),
    assertConsent: async () => {
      const current = await consent();
      if (!current || current.report.autoReplyThreadId !== binding.report.autoReplyThreadId) throw Object.assign(new Error("Zgoda na automatyczną odpowiedź wygasła."), { status: 403 });
    } });
  return true;
}

module.exports = { OPT_OUT, autoEnabled, autoReply, routineReply, updateConsent };
