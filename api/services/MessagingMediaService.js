"use strict";

const { MAX_FILE, extractAttachment } = require("./ChatAttachmentService");
const { VoiceTranscriptionService } = require("./VoiceTranscriptionService");

const AUDIO_LIMIT = 2 * 1024 * 1024;
const MIME_BY_TYPE = {
  image: { "image/jpeg": "jpg", "image/png": "png" },
  document: {
    "application/pdf": "pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx"
  },
  audio: { "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a" }
};

async function boundedBody(response, limit) {
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > limit)
    throw new Error("Media unavailable");
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw new Error("Media exceeds limit");
    chunks.push(chunk);
  }
  if (!size) throw new Error("Empty media");
  return Buffer.concat(chunks);
}

async function fromWhatsApp(media, phoneNumberId, {
  fetchRequest = fetch, token = process.env.WHATSAPP_ACCESS_TOKEN, extract = extractAttachment,
  transcriber = new VoiceTranscriptionService()
} = {}) {
  if (!token || !/^\d{1,32}$/.test(media?.id || "") || !/^\d{1,32}$/.test(phoneNumberId))
    throw new Error("Invalid WhatsApp media");
  const headers = { authorization: "Bearer " + token };
  const options = { headers, redirect: "error", signal: AbortSignal.timeout(10000) };
  const metadataResponse = await fetchRequest(
    `https://graph.facebook.com/v24.0/${media.id}?phone_number_id=${phoneNumberId}`, options);
  const data = JSON.parse((await boundedBody(metadataResponse, 16384)).toString());
  const mime = String(data.mime_type || "").split(";")[0];
  const extension = MIME_BY_TYPE[media.type]?.[mime];
  const limit = media.type === "audio" ? AUDIO_LIMIT : MAX_FILE;
  if (!extension || String(data.id) !== media.id || !Number.isSafeInteger(Number(data.file_size)) ||
      Number(data.file_size) < 1 || Number(data.file_size) > limit) throw new Error("Unsupported WhatsApp media");

  const url = new URL(data.url);
  if (url.origin !== "https://lookaside.fbsbx.com" || url.username || url.password ||
      !url.pathname.startsWith("/whatsapp_business/attachments/"))
    throw new Error("Untrusted WhatsApp media location");
  const buffer = await boundedBody(await fetchRequest(url.href, options), limit);
  if (buffer.length !== Number(data.file_size)) throw new Error("WhatsApp media size mismatch");
  return media.type === "audio"
    ? { transcript: await transcriber.transcribe({ buffer, filename: "audio." + extension, contentType: mime }) }
    : { attachment: await extract({ buffer, originalname: "whatsapp." + extension }) };
}

async function fromTelegram(message, { fetchRequest = fetch, token = process.env.TELEGRAM_TOKEN,
  extract = extractAttachment } = {}) {
  const photo = message.photo?.at(-1);
  const media = message.document || photo;
  const name = message.document?.file_name || "telegram.jpg";
  if (!token || !/^[a-zA-Z0-9_-]{1,256}$/.test(media?.file_id || "") ||
      !Number.isSafeInteger(media.file_size) || media.file_size < 1 || media.file_size > MAX_FILE ||
      !/\.(pdf|docx|xlsx|jpe?g|png)$/i.test(name)) throw new Error("Unsupported Telegram media");
  const options = { redirect: "error", signal: AbortSignal.timeout(10000) };
  const response = await fetchRequest(`https://api.telegram.org/bot${token}/getFile?file_id=${media.file_id}`, options);
  const metadata = JSON.parse((await boundedBody(response, 16384)).toString());
  const filePath = metadata.result?.file_path;
  if (!/^(?:documents|photos)\/[a-zA-Z0-9_-]+\.(?:pdf|docx|xlsx|jpe?g|png)$/i.test(filePath || ""))
    throw new Error("Unsupported Telegram location");
  const buffer = await boundedBody(await fetchRequest(`https://api.telegram.org/file/bot${token}/${filePath}`, options), MAX_FILE);
  if (buffer.length !== media.file_size) throw new Error("Telegram media size mismatch");
  return extract({ buffer, originalname: name });
}

module.exports = { boundedBody, fromWhatsApp, fromTelegram };
