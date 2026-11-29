"use strict";
const { extractAttachment, MAX_FILE } = require("./ChatAttachmentService");
const { VoiceTranscriptionService } = require("./VoiceTranscriptionService");
const types = new Map([
  ["application/pdf", ["document", "pdf"]],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", ["document", "docx"]],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ["document", "xlsx"]],
  ["image/jpeg", ["image", "jpg"]],
  ["image/png", ["image", "png"]],
  ["audio/ogg", ["audio", "ogg"]]
]);

function mediaReference(message) {
  const kind = message?.type;
  const item = message?.[kind];
  const mime = typeof item?.mime_type === "string" ? item.mime_type.split(";")[0].trim().toLowerCase() : "";
  if (!/^[0-9]{1,32}$/.test(item?.id || "") || !types.has(mime) || types.get(mime)[0] !== kind) return null;
  return { id: item.id, kind, mime };
}

async function readMedia(media, { token = process.env.WHATSAPP_ACCESS_TOKEN, fetchRequest = fetch,
  extractor = extractAttachment, transcriber = new VoiceTranscriptionService() } = {}) {
  const format = types.get(media?.mime);
  if (!token || !/^[0-9]{1,32}$/.test(media?.id || "") || !format || format[0] !== media.kind)
    throw Error("WHATSAPP_MEDIA_UNAVAILABLE");
  const limit = media.kind === "audio" ? 2 * 1024 * 1024 : MAX_FILE;
  const options = { headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(10000) };
  const meta = await fetchRequest("https://graph.facebook.com/v23.0/" + media.id, options);
  if (!meta.ok) throw Error("WHATSAPP_MEDIA_UNAVAILABLE");
  const { url, mime_type: type, file_size: length } = await meta.json();
  const target = new URL(url);
  if (target.origin !== "https://lookaside.fbsbx.com" || target.username || target.password || target.hash ||
      typeof type !== "string" || type.split(";")[0].trim().toLowerCase() !== media.mime ||
      !Number.isSafeInteger(length) || length < 12 || length > limit) throw Error("WHATSAPP_MEDIA_INVALID");
  const reply = await fetchRequest(target.href, options);
  if (!reply.ok || !reply.body) throw Error("WHATSAPP_MEDIA_UNAVAILABLE");
  const chunks = [];
  let received = 0;
  for await (const chunk of reply.body) {
    received += chunk.length;
    if (received > length) throw Error("WHATSAPP_MEDIA_INVALID");
    chunks.push(chunk);
  }
  if (received !== length) throw Error("WHATSAPP_MEDIA_INVALID");
  const buffer = Buffer.concat(chunks);
  const name = "zalacznik-whatsapp." + format[1];
  if (media.kind !== "audio") return extractor({ buffer, originalname: name });
  if (buffer.subarray(0, 4).toString() !== "OggS") throw Error("WHATSAPP_MEDIA_INVALID");
  return { name, text: await transcriber.transcribe({ buffer, filename: name, contentType: media.mime }) };
}

module.exports = { mediaReference, readMedia };
