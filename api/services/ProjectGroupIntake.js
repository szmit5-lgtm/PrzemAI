"use strict";
const crypto = require("node:crypto");

// Pure intake planner. Not a webhook, not mounted, and not a permission grant.
// Only a trusted, signature-verified group adapter may construct these arguments.
// Bindings and identity must be resolved from authoritative server records, never
// from webhook text, a group name, a browser-selected company or AI output.
const validId = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const groupId = v => Number.isSafeInteger(v) && v < 0;
const positiveId = v => Number.isSafeInteger(v) && v > 0;
const mediaId = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,512}$/.test(v);
const deny = reason => ({ accepted: false, reason });
const keywords = [
  ["SAFETY", /\b(?:BHP|wypadek|zagrożenie|niebezpiecz\p{L}*)\b/iu],
  ["ISSUE", /(?:^|[^\p{L}])(?:usterk\p{L}*|awari\p{L}*|przeciek\p{L}*|nieszczelnoś\p{L}*|uszkodz\p{L}*|do poprawy)(?!\p{L})/iu],
  ["CHANGE", /(?:^|[^\p{L}])(?:zmian\p{L}*|rewizj\p{L}*|roboty dodatkowe)(?!\p{L})/iu],
  ["COST", /(?:^|[^\p{L}])(?:koszt\p{L}*|faktur\p{L}*|wydatek|wydatk\p{L}*)(?!\p{L})/iu],
  ["PROGRESS", /(?:^|[^\p{L}])(?:postęp\p{L}*|wykonan\p{L}*|zakończon\p{L}*|odbiór|odbior\p{L}*)(?!\p{L})/iu]
];

function prepareTelegramGroupIntake({ update, authenticatedBotId, binding, actor, access, now = new Date() } = {}) {
  const msg = update?.message; // edits and channel posts are deliberately unsupported
  if (!msg || !["group", "supergroup"].includes(msg.chat?.type) ||
    !groupId(msg.chat?.id) || !positiveId(msg.message_id) ||
    !positiveId(msg.from?.id) || msg.from.is_bot !== false || msg.sender_chat ||
    !Number.isSafeInteger(update.update_id) || update.update_id < 0) return deny("UNSUPPORTED_MESSAGE");
  if (msg.forward_origin || msg.is_automatic_forward || msg.has_protected_content || msg.chat.has_protected_content)
    return deny("FORWARD_OR_PROTECTED_CONTENT");
  if (!validId(authenticatedBotId) || !binding || binding.enabled !== true ||
    binding.participantsInformed !== true || binding.provider !== "TELEGRAM" ||
    binding.botId !== authenticatedBotId || binding.groupId !== String(msg.chat.id) ||
    !validId(binding.id) || !validId(binding.organizationId) || !validId(binding.investmentId))
    return deny("GROUP_NOT_AUTHORIZED");
  if (!actor || actor.active !== true || actor.telegramUserId !== String(msg.from.id) ||
    actor.botId !== authenticatedBotId || !validId(actor.userId))
    return deny("SENDER_NOT_LINKED");
  // The actual DB query must also enforce the active tenant, membership and
  // project assignment, inside the same transaction that persists the intake.
  if (!access || access.activeOrganization !== true || access.activeMembership !== true ||
    access.organizationId !== binding.organizationId || access.investmentId !== binding.investmentId ||
    access.userId !== actor.userId || !["OWNER", "ADMIN", "MEMBER"].includes(access.role) ||
    (access.role === "MEMBER" && access.assigned !== true))
    return deny("PROJECT_ACCESS_DENIED");
  const received = now.getTime();
  const activeSince = Date.parse(binding.activeSince);
  if (!Number.isFinite(received) || !Number.isFinite(activeSince) ||
    !positiveId(msg.date) || msg.date >= 4102444800 ||
    msg.date * 1000 < activeSince || msg.date * 1000 > received + 5 * 60 * 1000 ||
    received - msg.date * 1000 > 7 * 86400000)
    return deny("OUTSIDE_INTAKE_WINDOW");
  const text = (typeof msg.text === "string" ? msg.text : typeof msg.caption === "string" ? msg.caption : "").trim();
  if (text.length > 4000 || text.includes("\0") || text.startsWith("/")) return deny("INVALID_OR_COMMAND");
  let evidence = null;
  if (msg.photo !== undefined) {
    if (!Array.isArray(msg.photo) || msg.photo.length < 1 || msg.photo.length > 10)
      return deny("INVALID_PHOTO");
    // All Telegram sizes refer to one photo. Choose largest bounded candidate.
    const options = msg.photo.filter(p => mediaId(p?.file_id) && mediaId(p?.file_unique_id) &&
      positiveId(p.width) && positiveId(p.height) && p.width <= 10000 && p.height <= 10000 &&
      (!Object.hasOwn(p, "file_size") || (positiveId(p.file_size) && p.file_size <= 10 * 1024 * 1024)));
    if (!options.length) return deny("INVALID_PHOTO");
    const photo = options.sort((a, b) => b.width*b.height-a.width*a.height)[0];
    evidence = { type: "PHOTO_REFERENCE", fileId: photo.file_id, uniqueFileId: photo.file_unique_id,
      status: "NOT_DOWNLOADED_OR_ANALYZED" };
  }
  if (!text && !evidence) return deny("NO_SUPPORTED_CONTENT");
  const suggestedCategories = keywords.filter(([, re]) => re.test(text)).map(([key]) => key);
  if (!suggestedCategories.length && !evidence && !/^\s*#(?:budowa|raport|zgłoszenie)(?:\s|$)/iu.test(text))
    return deny("NO_CLEAR_PROJECT_SIGNAL");
  // One source message maps to one receipt regardless of repeated webhook delivery.
  // A unique DB constraint, not this hash alone, must enforce idempotency.
  const sourceKey = crypto.createHash("sha256").update(JSON.stringify([
    "TELEGRAM", authenticatedBotId, String(msg.chat.id), String(msg.message_id)
  ])).digest("hex");
  return { accepted: true, draft: {
    sourceKey, bindingId: binding.id, organizationId: binding.organizationId,
    investmentId: binding.investmentId, reportedByUserId: actor.userId,
    channel: "TELEGRAM_GROUP", sourceMessageId: String(msg.message_id),
    observedAt: new Date(msg.date * 1000).toISOString(),
    receivedAt: now.toISOString(), text, evidence,
    suggestedCategories: suggestedCategories.length ? suggestedCategories : ["OBSERVATION"],
    reviewStatus: "NEW_UNVERIFIED",
    requiresHumanReview: true
  }};
}

module.exports = { prepareTelegramGroupIntake };
