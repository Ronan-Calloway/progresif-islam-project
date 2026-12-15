/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const { unwrapMessageContent } = require("../core/whatsapp.js");

const GROQ_STT_ENDPOINT = "https://api.groq.com/openai/v1/audio/transcriptions";
const DEFAULT_MAX_BYTES = 16 * 1024 * 1024;

function getAudioSource(message) {
  const content = unwrapMessageContent(message?.message);
  if (!content) return null;

  if (content.audioMessage) {
    return { message, media: content.audioMessage };
  }
  const directMime = String(content.documentMessage?.mimetype || "").toLowerCase();
  if (directMime.startsWith("audio/")) {
    return { message, media: content.documentMessage };
  }

  const quoted = unwrapMessageContent(content.extendedTextMessage?.contextInfo?.quotedMessage);
  if (quoted?.audioMessage) {
    return { message: { ...message, message: quoted }, media: quoted.audioMessage };
  }
  const quotedMime = String(quoted?.documentMessage?.mimetype || "").toLowerCase();
  if (quotedMime.startsWith("audio/")) {
    return { message: { ...message, message: quoted }, media: quoted.documentMessage };
  }

  return null;
}

function extensionForAudioMime(mimetype) {
  const mime = String(mimetype || "").toLowerCase();
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  if (mime.includes("mp4") || mime.includes("m4a")) return "m4a";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("webm")) return "webm";
  return "ogg";
}

function sanitizeSttError(value, apiKey) {
  let sanitized = String(value || "");
  if (apiKey) sanitized = sanitized.replaceAll(apiKey, "[REDACTED]");
  return sanitized
    .replace(/gsk_[A-Za-z0-9_-]+/g, "[REDACTED]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

async function downloadAudioBuffer(source, maxBytes = DEFAULT_MAX_BYTES, downloadImpl = downloadMediaMessage) {
  const declared = Number(source?.media?.fileLength || 0);
  if (declared > maxBytes) {
    throw new Error(`Ukuran audio maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`);
  }
  const stream = await downloadImpl(source.message, "stream", {});
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > maxBytes) {
      stream.destroy();
      throw new Error(`Ukuran audio maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`);
    }
    chunks.push(chunk);
  }
  if (size === 0) throw new Error("Audio kosong atau gagal diunduh.");
  return Buffer.concat(chunks, size);
}

async function transcribeAudioBuffer(audioBuffer, options = {}, config = {}, fetchImpl = globalThis.fetch) {
  const apiKey = String(config.GROQ_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("GROQ_API_KEY belum diatur pada environment.");
  }

  const mimetype = String(options.mimetype || "audio/ogg").split(";")[0].trim() || "audio/ogg";
  const ext = extensionForAudioMime(mimetype);
  const model = String(config.GROQ_STT_MODEL || "whisper-large-v3-turbo").trim();
  const timeoutMs = Math.max(1000, Number(config.GROQ_STT_TIMEOUT_MS) || 30_000);

  const form = new FormData();
  form.append("file", new Blob([audioBuffer], { type: mimetype }), `voice.${ext}`);
  form.append("model", model);
  if (options.language && /^[a-z]{2}$/i.test(options.language)) {
    form.append("language", options.language.toLowerCase());
  }

  const response = await fetchImpl(GROQ_STT_ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(timeoutMs),
    body: form,
  });

  const responseText = await response.text();
  let payload = null;
  try {
    payload = JSON.parse(responseText);
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const detail = payload?.error?.message || payload?.message || responseText;
    throw new Error(`Groq Whisper HTTP ${response.status}${detail ? `: ${sanitizeSttError(detail, apiKey)}` : ""}`);
  }
  const transcript = String(payload?.text || "").trim();
  if (!transcript) {
    throw new Error("Transkripsi tidak menghasilkan teks.");
  }
  return transcript;
}

async function transcribeMessageAudio(message, options = {}, config = {}, deps = {}) {
  const source = getAudioSource(message);
  if (!source) {
    throw new Error("Balas voice note/audio dengan .stt (atau .transcribe).");
  }
  const maxBytes = Number(config.GROQ_STT_MAX_BYTES) || DEFAULT_MAX_BYTES;
  const audioBuffer = await downloadAudioBuffer(source, maxBytes, deps.downloadMediaMessage);
  return transcribeAudioBuffer(
    audioBuffer,
    { mimetype: source.media?.mimetype, language: options.language },
    config,
    deps.fetchImpl
  );
}

module.exports = {
  getAudioSource,
  sanitizeSttError,
  transcribeAudioBuffer,
  transcribeMessageAudio,
};
