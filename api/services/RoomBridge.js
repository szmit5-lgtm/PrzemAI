"use strict";

const { createHash, randomUUID } = require("node:crypto");
const { OrganizationInvestmentService } = require("./OrganizationInvestmentService");
const { OrganizationError } = require("./OrganizationService");
const { getBinding } = require("./WhatsAppChatService");

// These records are intentionally invisible to Telegram's general agent, task
// notifications and outbound report delivery. The code only grants project input.
const ROOM_CODE = "ROOM_TELEGRAM_CODE";
const ROOM_LINK = "ROOM_TELEGRAM_LINK";
const digest = (...parts) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const isRoomCommand = text => typeof text === "string" && /^\/projekt/i.test(text.trim());

async function createRoomLink({ db, userId, organizationId, investmentId, now = new Date() }) {
  if (typeof investmentId !== "string" || !/^[\w-]{1,128}$/.test(investmentId))
    throw new OrganizationError("Wybierz inwestycję.");
  await new OrganizationInvestmentService({ db }).requireInvestment(userId, organizationId, investmentId);
  const code = randomUUID();
  const expiresAt = new Date(now.getTime() + 600000).toISOString();
  await db.history.create({ data: {
    id: digest(ROOM_CODE, code), userId, type: ROOM_CODE, filename: "", title: "Kod Telegram do projektu",
    report: { status: "PENDING", expiresAt, organizationId, investmentId }
  } });
  return { text: "/projekt_polacz " + code, expiresAt };
}

async function revokeRoomLinks({ db, userId, organizationId, investmentId }) {
  if (typeof investmentId !== "string" || !/^[\w-]{1,128}$/.test(investmentId))
    throw new OrganizationError("Wybierz inwestycję.");
  return db.$transaction(async tx => {
    await new OrganizationInvestmentService({ db: tx }).requireInvestment(userId, organizationId, investmentId);
    // Invalidate pending codes before revoking bindings to serialize against a claim.
    for (const [type, status] of [[ROOM_CODE, "PENDING"], [ROOM_LINK, "LINKED"]]) {
      await tx.history.updateMany({
        where: {
          type, userId,
          AND: Object.entries({ status, organizationId, investmentId })
            .map(([key, value]) => ({ report: { path: [key], equals: value } }))
        },
        data: { report: { status: "REVOKED", organizationId, investmentId } }
      });
    }
  });
}

async function pairTelegram(db, telegramUserId, code, existing, now) {
  const id = digest(ROOM_CODE, code);
  const link = await db.history.findUnique({ where: { id } });
  if (link?.type !== ROOM_CODE || link.report?.status !== "PENDING" ||
      !(Date.parse(link.report.expiresAt) > now.getTime()) || (existing && existing.userId !== link.userId)) return;
  const { organizationId, investmentId } = link.report;
  await new OrganizationInvestmentService({ db }).requireInvestment(link.userId, organizationId, investmentId);
  const claim = await db.history.updateMany({
    where: { id, type: ROOM_CODE, report: { path: ["status"], equals: "PENDING" } },
    data: { report: { status: "USED" } }
  });
  if (!claim.count) return;
  const bindingId = digest(ROOM_LINK, telegramUserId, investmentId);
  const report = { status: "LINKED", organizationId, investmentId, linkedAt: now.toISOString() };
  const restored = await db.history.updateMany({
    where: { id: bindingId, type: ROOM_LINK, userId: link.userId, report: { path: ["status"], equals: "REVOKED" } },
    data: { report }
  });
  if (!restored.count) await db.history.createMany({ skipDuplicates: true, data: {
    id: bindingId, type: ROOM_LINK, userId: link.userId,
    title: "Telegram · dostęp do rozmowy projektu", filename: "",
    report
  } });
}

function parseCommand(text) {
  if (text.length > 4096) return null;
  const match = /^\/projekt\s+([\w-]{1,128})\s+([\s\S]+)$/i.exec(text.trim());
  return match && !match[2].includes("\0") ? { investmentId: match[1], text: match[2] } : null;
}

function sentAfterLink(timestamp, binding) {
  return Number.isSafeInteger(timestamp) && timestamp * 1000 >= Date.parse(binding?.report?.linkedAt);
}

async function silentOnDenial(action) {
  try {
    await action();
  } catch (error) {
    // Invalid commands and revoked access are terminal. Retry transient errors
    // through the existing webhook, rolling back its receipt and the post.
    if (!(error instanceof OrganizationError && [400, 403, 404].includes(error.status))) throw error;
  }
}

async function append(db, userId, organizationId, command, channel, externalId) {
  await require("./ProjectRoom").postMessage(
    { db, userId, organizationId, investmentId: command.investmentId },
    { text: command.text, channel, externalId }
  );
}

// Called only for a verified private chat, before any agent, media or reply path.
async function receiveTelegram({ db, msg, text, telegramUserId, findBinding, now }) {
  if (!Number.isSafeInteger(msg.message_id) || msg.message_id <= 0 ||
      !msg.text || msg.forward_origin || msg.forward_date || msg.via_bot || msg.sender_chat) return;
  const code = /^\/projekt_polacz\s+([0-9a-f-]{36})$/.exec(text)?.[1];
  const command = parseCommand(text);
  if (!code && !command) return;
  await db.$transaction(async tx => silentOnDenial(async () => {
    const existing = await findBinding(tx, telegramUserId);
    if (existing && existing.report?.status !== "LINKED") return;
    if (code) return pairTelegram(tx, telegramUserId, code, existing, now);
    const link = await tx.history.findUnique({ where: { id: digest(ROOM_LINK, telegramUserId, command.investmentId) } });
    if (link && (link.type !== ROOM_LINK || (existing && existing.userId !== link.userId))) return;
    const binding = link || existing;
    if (binding?.report?.status !== "LINKED" || !sentAfterLink(msg.date, binding)) return;
    const userId = binding.userId;
    const messageId = String(msg.message_id);
    const claim = await tx.telegramChatReceipt.createMany({
      data: { telegramUserId, messageId, userId }, skipDuplicates: true
    });
    if (!claim.count) return;
    // Existing global pairings have no tenant. Resolve the explicit project ID
    // only within active memberships. postMessage checks live project access.
    const project = await tx.organizationInvestment.findFirst({
      where: { id: command.investmentId, ...(link && { organizationId: link.report.organizationId }),
        organization: { status: "ACTIVE", memberships: { some: { userId, status: "ACTIVE" } } } },
      select: { organizationId: true }
    });
    if (project) await append(tx, userId, project.organizationId, command, "TELEGRAM",
      digest("TELEGRAM", telegramUserId, messageId));
  }));
}

// Already inside the signed Meta webhook transaction, after a unique receipt.
async function receiveWhatsApp(db, scope, text, providerTimestamp) {
  const command = parseCommand(text);
  if (!command) return;
  const binding = await getBinding(db, scope);
  if (!binding || (binding.report?.status && binding.report.status !== "LINKED") ||
      !sentAfterLink(providerTimestamp, binding)) return;
  await silentOnDenial(() => append(db, binding.userId, scope.organizationId, command, "WHATSAPP",
    digest("WHATSAPP", scope.phoneNumberId, scope.contactWaId, scope.externalMessageId)));
}

module.exports = { createRoomLink, revokeRoomLinks, isRoomCommand, receiveTelegram, receiveWhatsApp };
