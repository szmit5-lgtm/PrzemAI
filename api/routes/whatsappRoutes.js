"use strict";
const express = require("express");
const crypto = require("crypto");
const prisma = require("../../lib/prisma");
const verifyToken = require("../middleware/verifyToken");
const { evaluateOutbound } = require("../services/WhatsAppPolicy");
const { OrganizationService } = require("../services/OrganizationService");
const { isRoomCommand, receiveWhatsApp } = require("../services/RoomBridge");
const { PAIRING, createLink, redeemLink, linkedUserId, getBinding, prepareDraft } = require("../services/WhatsAppChatService");
const { MESSAGE_ID, applyDeliveryStatus, approveAndSend, draftDigest } = require("../services/WhatsAppOutboundService");
const { OPT_OUT, autoEnabled, autoReply, routineReply, updateConsent } = require("../services/WhatsAppRoutineReply");
const router = express.Router();

// Private conversations and generated drafts must never be cached by browsers,
// shared proxies or CDNs, including on authorization failures.
router.use((req, res, next) => {
  res.set("Cache-Control", "private, no-store, max-age=0");
  res.set("Pragma", "no-cache");
  res.set("Vary", "Authorization");
  next();
});

// Meta webhook verification. Fail closed when not configured.
router.get("/webhook", (req, res) => {
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (!expected || mode !== "subscribe" || typeof token !== "string" ||
      typeof challenge !== "string" ||
      !crypto.timingSafeEqual(Buffer.from(crypto.createHash("sha256").update(token).digest("hex")),
        Buffer.from(crypto.createHash("sha256").update(expected).digest("hex")))) {
    return res.sendStatus(403);
  }
  return res.status(200).type("text/plain").send(challenge);
});

// Persist only messages from the explicitly configured Meta number and tenant.
// Fail closed on missing binding; return 503 so Meta can retry after configuration.
router.post("/webhook", async (req, res) => {
  const secret = process.env.WHATSAPP_APP_SECRET;
  const raw = req.rawBody;
  const header = req.get("x-hub-signature-256") || "";
  if (!secret || !Buffer.isBuffer(raw) || !/^sha256=[a-f0-9]{64}$/i.test(header)) {
    return res.sendStatus(403);
  }
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");
  if (!crypto.timingSafeEqual(Buffer.from(header.toLowerCase()), Buffer.from(expected))) {
    return res.sendStatus(403);
  }
  if (req.body?.object !== "whatsapp_business_account") return res.sendStatus(404);
  const organizationId = process.env.WHATSAPP_ORGANIZATION_ID;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!organizationId || !phoneNumberId) {
    console.error("[WhatsApp] WEBHOOK_BINDING_MISSING");
    return res.sendStatus(503);
  }
  try {
    const org = await prisma.organization.findFirst({
      where: { id: organizationId, status: "ACTIVE" }, select: { id: true }
    });
    if (!org) {
      console.error("[WhatsApp] WEBHOOK_ORGANIZATION_INACTIVE_OR_MISSING");
      return res.sendStatus(503);
    }
    const entries = req.body.entry;
    if (!Array.isArray(entries) || entries.length > 100) return res.sendStatus(400);
    const deliveries = [];
    const statusUpdates = [];
    for (const entry of entries) {
      if (!Array.isArray(entry?.changes) || entry.changes.length > 100) return res.sendStatus(400);
      for (const change of entry.changes) {
        if (change?.field !== "messages" || change.value?.metadata?.phone_number_id !== phoneNumberId) continue;
        const { messages, statuses } = change.value;
        if (Array.isArray(statuses)) {
          if (statuses.length + statusUpdates.length > 100) return res.sendStatus(400);
          statusUpdates.push(...statuses);
          if (messages === undefined) continue;
        }
        if (!Array.isArray(messages) || deliveries.length + messages.length > 100) return res.sendStatus(400);
        for (const message of messages) {
          if (typeof message?.id !== "string" || !MESSAGE_ID.test(message.id) ||
              typeof message.from !== "string" || !/^\d{6,20}$/.test(message.from)) return res.sendStatus(400);
          const messageType = typeof message.type === "string" ? message.type.slice(0, 40) : "unknown";
          const body = messageType === "text" && typeof message.text?.body === "string"
            ? message.text.body.slice(0, 16000) : null;
          const media = ["image", "document", "audio"].includes(messageType) &&
            /^\d{1,32}$/.test(message[messageType]?.id || "") ? { id: message[messageType].id, type: messageType } : null;
          const text = body ?? (media ? String(message[messageType].caption || "").slice(0, 12000) : null);
          // Keep the command out of the company inbox, drafts and automatic replies.
          // Persist only its deduplication receipt. Never import forwarded or group text.
          const room = isRoomCommand(text);
          const direct = !message.group_id && !message.context?.group_id &&
            !message.context?.forwarded && !message.context?.frequently_forwarded;
          const pairing = PAIRING.exec(body?.trim() || "");
          const timestamp = Number(message.timestamp);
          const providerTimestamp = Number.isSafeInteger(timestamp) && timestamp > 0 && timestamp < 4102444800
            ? timestamp : null;
          const receivedAt = providerTimestamp ? new Date(providerTimestamp * 1000) : new Date();
          deliveries.push({
            code: direct ? pairing?.[1] : null, media: room ? null : media, providerTimestamp,
            roomText: room && direct ? body : null,
            data: { organizationId, phoneNumberId, contactWaId: message.from,
              externalMessageId: message.id, messageType: room ? "project" : pairing ? "pairing" : messageType,
              text: room || pairing ? null : text, receivedAt }
          });
        }
      }
    }
    if (deliveries.length || statusUpdates.length) {
      const queued = [];
      const insertedCount = await prisma.$transaction(async tx => {
        let count = 0;
        for (const { code, media, providerTimestamp, data, roomText } of deliveries) {
          if ((data.messageType === "text" && data.text) || media) {
            const chatUserId = await linkedUserId(tx, data);
            if (chatUserId) data.metadata = { chatUserId, ...(media && { media }), ...(providerTimestamp && { providerTimestamp }) };
          }
          const inserted = await tx.whatsAppMessage.createMany({ data, skipDuplicates: true });
          count += inserted.count;
          if (inserted.count && roomText) await receiveWhatsApp(tx, data, roomText, providerTimestamp);
          if (inserted.count && code) await redeemLink(tx, data, code);
          const userId = data.metadata?.chatUserId;
          if (inserted.count && userId && data.messageType === "text" && typeof data.text === "string") {
            if (OPT_OUT.test(data.text.trim())) await updateConsent(tx, data, userId, false);
            else if (autoEnabled() && routineReply(data.text)) queued.push(data.externalMessageId);
          }
        }
        for (const update of statusUpdates) await applyDeliveryStatus(tx, { organizationId, phoneNumberId }, update);
        return count;
      });
      if (deliveries.length) console.info("[WhatsApp] WEBHOOK_ACCEPTED", { received: deliveries.length, inserted: insertedCount });
      if (queued.length) res.once("finish", () => {
        void (async () => {
          for (const id of queued) {
            try { await autoReply(prisma, id); }
            catch (error) { console.error("[WhatsApp] Automatic reply stopped", error.code || error.name); }
          }
        })();
      });
    }
    return res.sendStatus(200);
  } catch (error) {
    // No PII in logs. Retry on database or migration failures.
    console.error("WhatsApp webhook persistence failed:", error?.code || "UNKNOWN");
    return res.sendStatus(503);
  }
});

// Tenant-scoped inbox. Never use the browser-selected company as authorization.
router.get("/organizations/:organizationId/messages", verifyToken, async (req, res) => {
  const organizationId = req.params.organizationId;
  try {
    const membership = await prisma.organizationMembership.findFirst({
      where: { organizationId, userId: req.user.id, status: "ACTIVE",
        organization: { status: "ACTIVE" } },
      select: { id: true }
    });
    if (!membership) return res.sendStatus(403);
    const contactWaId = typeof req.query.contact === "string" ? req.query.contact : null;
    if (contactWaId && !/^\d{6,20}$/.test(contactWaId))
      return res.status(400).json({ success: false, error: "Nieprawidłowy kontakt." });
    const take = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const data = await prisma.whatsAppMessage.findMany({
      where: { organizationId, messageType: { notIn: ["project", "pairing"] }, ...(contactWaId ? { contactWaId } : {}) },
      orderBy: [{ receivedAt: "desc" }, { id: "desc" }], take,
      select: { id: true, contactWaId: true, direction: true, messageType: true,
        text: true, receivedAt: true }
    });
    return res.json({ success: true, data });
  } catch (error) {
    console.error("WhatsApp inbox read failed:", error?.code || "UNKNOWN");
    return res.status(503).json({ success: false, error: "Skrzynka chwilowo niedostępna." });
  }
});

// Read-only conversation summaries for a tenant-scoped inbox.
// No outbound API is exposed; drafts are generated locally for human review.
router.get("/organizations/:organizationId/conversations", verifyToken, async (req, res) => {
  const organizationId = req.params.organizationId;
  try {
    const membership = await prisma.organizationMembership.findFirst({
      where: { organizationId, userId: req.user.id, status: "ACTIVE",
        organization: { status: "ACTIVE" } }, select: { id: true }
    });
    if (!membership) return res.sendStatus(403);
    const contacts = await prisma.whatsAppMessage.groupBy({
      by: ["contactWaId"], where: { organizationId, messageType: { notIn: ["project", "pairing"] } },
      _max: { receivedAt: true }, _count: { _all: true },
      orderBy: { _max: { receivedAt: "desc" } }, take: 50
    });
    return res.json({ success: true, data: contacts.map(item => ({
      contactWaId: item.contactWaId,
      lastMessageAt: item._max.receivedAt,
      messageCount: item._count._all
    })) });
  } catch (error) {
    console.error("WhatsApp conversations failed:", error?.code || "UNKNOWN");
    return res.status(503).json({ success: false, error: "Rozmowy chwilowo niedostępne." });
  }
});

router.post("/organizations/:organizationId/link-code", verifyToken, async (req, res) => {
  const { organizationId } = req.params;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!phoneNumberId || organizationId !== process.env.WHATSAPP_ORGANIZATION_ID)
    return res.sendStatus(403);
  try {
    return res.status(201).json({ success: true, data: await createLink(prisma, req.user.id, organizationId, phoneNumberId) });
  } catch (error) {
    if (error.status === 403) return res.sendStatus(403);
    console.error("[WhatsApp] Link creation failed", error?.code || "UNKNOWN");
    return res.sendStatus(503);
  }
});

router.post("/organizations/:organizationId/draft-preview", verifyToken, async (req, res) => {
  const { organizationId } = req.params;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const { contactWaId, conversationId } = req.body || {};
  if (conversationId != null && (typeof conversationId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(conversationId)))
    return res.sendStatus(400);
  if (typeof contactWaId !== "string" || !/^\d{6,20}$/.test(contactWaId))
    return res.status(400).json({ success: false, error: "Nieprawidłowy kontakt." });
  if (!phoneNumberId || organizationId !== process.env.WHATSAPP_ORGANIZATION_ID)
    return res.sendStatus(403);
  try {
    await new OrganizationService({ db: prisma }).membership(req.user.id, organizationId);
    const scope = { organizationId, phoneNumberId, contactWaId };
    const last = await prisma.whatsAppMessage.findFirst({
      where: { ...scope, direction: "INBOUND", messageType: { in: ["text", "image", "document", "audio"] }, text: { not: null } },
      orderBy: [{ receivedAt: "desc" }, { id: "desc" }]
    });
    if (!last || (!last.text?.trim() && !last.metadata?.media)) return res.sendStatus(404);
    const draft = await prepareDraft(prisma, scope, req.user.id, last, conversationId);
    const delivery = await prisma.whatsAppOutbound.findUnique({
      where: { sourceMessageId: last.id }, select: { status: true }
    });
    return res.json({ success: true, contactWaId, sourceMessageId: last.id,
      draft, draftDigest: draftDigest(draft), requiresHumanApproval: true,
      deliveryStatus: delivery?.status ?? null, sent: ["SENT", "DELIVERED", "READ"].includes(delivery?.status),
      policy: evaluateOutbound({ text: draft, globalPaused: true }) });
  } catch (error) {
    if (error.status === 403 || error.status === 409) return res.sendStatus(error.status);
    console.error("WhatsApp draft preview failed:", error?.code || "UNKNOWN");
    return res.status(503).json({ success: false, error: "Podgląd szkicu niedostępny." });
  }
});

router.post("/organizations/:organizationId/routine-replies/status", verifyToken, async (req, res) => {
  const { organizationId } = req.params;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const contactWaId = req.body?.contactWaId;
  if (typeof contactWaId !== "string" || !/^\d{6,20}$/.test(contactWaId)) return res.sendStatus(400);
  if (!phoneNumberId || organizationId !== process.env.WHATSAPP_ORGANIZATION_ID) return res.sendStatus(403);
  try {
    await new OrganizationService({ db: prisma }).membership(req.user.id, organizationId);
    const binding = await getBinding(prisma, { organizationId, phoneNumberId, contactWaId });
    if (!binding || binding.userId !== req.user.id) return res.sendStatus(403);
    const expiresAt = binding.report.autoReplyUntil || null;
    return res.json({ success: true, available: autoEnabled(),
      enabled: Date.parse(expiresAt) > Date.now(), expiresAt, conversationId: binding.report.autoReplyThreadId || null });
  } catch (error) {
    if (error.status === 403) return res.sendStatus(403);
    console.error("[WhatsApp] Automatic reply status failed", error.code || error.name);
    return res.sendStatus(503);
  }
});

router.put("/organizations/:organizationId/routine-replies", verifyToken, async (req, res) => {
  const { organizationId } = req.params;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const { contactWaId, enabled, conversationId } = req.body || {};
  if (conversationId != null && (typeof conversationId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(conversationId)))
    return res.sendStatus(400);
  if (typeof contactWaId !== "string" || !/^\d{6,20}$/.test(contactWaId) || typeof enabled !== "boolean")
    return res.sendStatus(400);
  if (!phoneNumberId || organizationId !== process.env.WHATSAPP_ORGANIZATION_ID)
    return res.sendStatus(403);
  try {
    await new OrganizationService({ db: prisma }).membership(req.user.id, organizationId);
    if (enabled && conversationId)
      await require("../services/ChatService").assertSharedWebThread(req.user.id, conversationId, organizationId);
    const expiresAt = await updateConsent(prisma, { organizationId, phoneNumberId, contactWaId },
      req.user.id, enabled, conversationId);
    return res.json({ success: true, expiresAt });
  } catch (error) {
    if ([403, 409].includes(error.status)) return res.sendStatus(error.status);
    console.error("[WhatsApp] Automatic reply preferences failed", error.code || error.name);
    return res.sendStatus(503);
  }
});

router.post("/organizations/:organizationId/approve-send", verifyToken, async (req, res) => {
  const { organizationId } = req.params;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const { sourceMessageId, digest, approve } = req.body || {};
  if (approve !== true || typeof sourceMessageId !== "string" || !/^[a-z0-9]{20,40}$/.test(sourceMessageId) ||
      typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) return res.sendStatus(400);
  if (!phoneNumberId || organizationId !== process.env.WHATSAPP_ORGANIZATION_ID)
    return res.sendStatus(403);
  try {
    await new OrganizationService({ db: prisma }).membership(req.user.id, organizationId);
    const source = await prisma.whatsAppMessage.findFirst({
      where: { id: sourceMessageId, organizationId, phoneNumberId, direction: "INBOUND" }
    });
    if (!source) return res.sendStatus(404);
    return res.status(202).json(await approveAndSend({ db: prisma, source, userId: req.user.id, digest }));
  } catch (error) {
    if ([403, 409, 503].includes(error.status)) return res.status(error.status).json({ success: false, error: error.message });
    console.error("[WhatsApp] Outbound delivery unconfirmed", error.code || error.name);
    return res.sendStatus(503);
  }
});

router.get("/status", verifyToken, (_req, res) => res.json({
  success: true,
  mode: "SEMI_AUTOMATIC",
  phase: "PERSISTENCE_CONFIGURED_WHEN_MIGRATED",
  connected: false,
  persistenceConfigured: Boolean(process.env.WHATSAPP_ORGANIZATION_ID && process.env.WHATSAPP_PHONE_NUMBER_ID),
  sendingEnabled: process.env.WHATSAPP_OUTBOUND_ENABLED === "true" && Boolean(process.env.WHATSAPP_ACCESS_TOKEN),
  webhookConfigured: Boolean(process.env.WHATSAPP_VERIFY_TOKEN && process.env.WHATSAPP_APP_SECRET),
  groupsRealtimeSupported: false
}));

router.post("/policy-preview", verifyToken, (req, res) => {
  const text = req.body?.text;
  if (typeof text !== "string" || text.length > 4096) {
    return res.status(400).json({ success: false, error: "Nieprawidłowa treść wiadomości." });
  }
  return res.json({ success: true, ...evaluateOutbound({
    text, globalPaused: true, contactApproved: false, conversationEnabled: false
  }) });
});
module.exports = router;
