"use strict";

const { createHash } = require("node:crypto");
const { evaluateOutbound } = require("./WhatsAppPolicy");


const MESSAGE_ID = /^wamid\.[\w.+/=\-]{1,250}$/;
const transitions = {
  sent: ["CLAIMED", "ACCEPTED", "UNCONFIRMED"],
  delivered: ["CLAIMED", "ACCEPTED", "UNCONFIRMED", "SENT", "FAILED"],
  read: ["CLAIMED", "ACCEPTED", "UNCONFIRMED", "SENT", "DELIVERED", "FAILED"],
  failed: ["CLAIMED", "ACCEPTED", "UNCONFIRMED", "SENT"]
};

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

function draftDigest(text) {
  return createHash("sha256").update(text).digest("hex");
}

async function applyDeliveryStatus(tx, scope, update) {
  const from = Object.hasOwn(transitions, update?.status) ? transitions[update.status] : null;
  if (!from || typeof update.id !== "string" || !MESSAGE_ID.test(update.id)) return;
  const callbackId = update.biz_opaque_callback_data;
  const ids = [{ providerId: update.id }];
  if (typeof callbackId === "string" && /^[a-z0-9]{20,40}$/.test(callbackId))
    ids.push({ id: callbackId, providerId: null });
  await tx.whatsAppOutbound.updateMany({
    where: { OR: ids, status: { in: from }, source: scope },
    data: { providerId: update.id, status: update.status.toUpperCase() }
  });
}

async function approveAndSend({ db, source, userId, digest,
  enabled = process.env.WHATSAPP_OUTBOUND_ENABLED === "true",
  token = process.env.WHATSAPP_ACCESS_TOKEN, fetchRequest = fetch, getDraft = (...args) => require("./WhatsAppChatService").prepareDraft(...args),
  now = Date.now(), assertConsent = async () => {} }) {
  if (!enabled || !token) throw fail(503, "Wysyłka WhatsApp jest wstrzymana.");
  if (!/^\d{1,32}$/.test(source.phoneNumberId) || !/^\d{6,20}$/.test(source.contactWaId))
    throw fail(409, "Nieprawidłowe powiązanie kanału.");
  if (source.draftState !== "READY") throw fail(409, "Najpierw przygotuj szkic.");
  const timestamp = source.metadata?.providerTimestamp;
  if (!Number.isSafeInteger(timestamp) || timestamp * 1000 !== +source.receivedAt)
    throw fail(409, "Brak poprawnego czasu dostawy Meta.");
  const age = now - timestamp * 1000;
  if (!(age >= 0 && age < 24 * 60 * 60 * 1000)) throw fail(409, "Okno odpowiedzi wygasło.");
  const scope = { organizationId: source.organizationId, phoneNumberId: source.phoneNumberId,
    contactWaId: source.contactWaId };
  const draft = await getDraft(db, scope, userId, source);
  if (draftDigest(draft) !== digest) throw fail(409, "Treść szkicu się zmieniła.");
  const policy = evaluateOutbound({ text: draft, contactApproved: true, conversationEnabled: true,
    withinCustomerServiceWindow: true, globalPaused: false });
  if (policy.decision !== "ROUTINE_ELIGIBLE") throw fail(409, "Zasady wysyłki blokują tę treść.");

  let claim;
  try {
    claim = await db.whatsAppOutbound.create({ data: { sourceMessageId: source.id } });
  } catch (error) {
    if (error.code === "P2002") throw fail(409, "Ta odpowiedź została już zatwierdzona do wysyłki.");
    throw error;
  }

  // An ambiguous network result is retained. The same source can never be sent again.
  try {
    if (await getDraft(db, scope, userId, source) !== draft) throw fail(409, "Treść szkicu się zmieniła.");
    await assertConsent();
    const response = await fetchRequest(`https://graph.facebook.com/v24.0/${source.phoneNumberId}/messages`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: source.contactWaId,
        type: "text", text: { body: draft }, biz_opaque_callback_data: claim.id })
    });
    if (!response.ok) throw new Error("WhatsApp delivery unconfirmed");
    const data = await response.json();
    const providerId = data.messages?.[0]?.id;
    if (typeof providerId !== "string" || !MESSAGE_ID.test(providerId)) throw new Error("Missing delivery ID");
    await db.whatsAppOutbound.updateMany({ where: { id: claim.id, status: "CLAIMED" },
      data: { providerId, status: "ACCEPTED" } });
    return { accepted: true, delivery: "PENDING_CONFIRMATION" };
  } catch (error) {
    await db.whatsAppOutbound.updateMany({ where: { id: claim.id, status: "CLAIMED" },
      data: { status: "UNCONFIRMED" } });
    throw error;
  }
}

module.exports = { MESSAGE_ID, approveAndSend, applyDeliveryStatus, draftDigest };
