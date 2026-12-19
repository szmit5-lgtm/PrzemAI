"use strict";
const OpenAI = require("openai");
const { reserveBoundedAudio, requireSimulator } = require("../../lib/openAIRequestPolicy");
const { toFile } = require("openai/uploads");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

async function normalizeVoice(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > 2 * 1024 * 1024)
    throw new Error("Invalid audio size");
  const ffmpeg = require("ffmpeg-static");
  if (!ffmpeg) throw new Error("Audio normalization unavailable");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "przemai-voice-"));
  try {
    const input = path.join(dir, "recording");
    const output = path.join(dir, "voice.wav");
    await fs.writeFile(input, bytes, { mode: 0o600 });
    await promisify(execFile)(ffmpeg, ["-nostdin", "-hide_banner", "-loglevel", "error",
      "-protocol_whitelist", "file,pipe", "-format_whitelist", "ogg,matroska,webm,wav,mov,mp3",
      "-i", input, "-map", "0:a:0", "-t", "60", "-ac", "1", "-ar", "16000",
      "-c:a", "pcm_s16le", output], { timeout: 10000, maxBuffer: 128 * 1024 });
    const buffer = await fs.readFile(output);
    if (buffer.length < 128 || buffer.length > 1920256) throw new Error("Invalid normalized audio");
    return { buffer, filename: "voice.wav", contentType: "audio/wav" };
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

// Transcription is invoked only after an explicit microphone action. Audio is
// never stored in the user database or in a Railway uploads directory.
class VoiceTranscriptionService {
  constructor({ createClient, normalize = normalizeVoice, reserve = reserveBoundedAudio } = {}) {
    this.createClient = createClient;
    this.normalize = normalize;
    this.reserve = reserve;
  }
  async transcribe({ buffer, filename, contentType }) {
    if (!this.createClient) requireSimulator();
    if (!process.env.OPENAI_API_KEY) {
      const error = new Error("Transkrypcja mowy nie jest skonfigurowana.");
      error.status = 503;
      throw error;
    }
    const source = this.createClient ? { buffer, filename, contentType } : await this.normalize(buffer);
    const file = await toFile(source.buffer, source.filename, { type: source.contentType });
    if (!this.createClient) await this.reserve();
    const client = this.createClient ? this.createClient() : new OpenAI({
      apiKey: process.env.OPENAI_API_KEY, maxRetries: 0, timeout: 15000,
      fetch: (url, init) => {
        requireSimulator(url);
        return fetch(url, { ...init, redirect: "error" });
      }
    });
    const response = await client.audio.transcriptions.create({
      model: "gpt-4o-mini-transcribe",
      file,
      language: "pl"
    });
    const transcript = typeof response?.text === "string" ? response.text.trim() : "";
    if (!transcript) {
      const error = new Error("Nie udało się rozpoznać wypowiedzi. Nagraj ją ponownie.");
      error.status = 422;
      throw error;
    }
    return transcript.slice(0, 5000);
  }
}
module.exports = { VoiceTranscriptionService };
