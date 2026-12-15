/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const cfg = require("../../../config.js");
const state = require("../../core/state.js");
const store = require("../../core/store.js");
const { splitTextIntoChunks } = require("../../core/text.js");
const { numberFromJid } = require("../../core/whatsapp.js");
const { getAudioSource, sanitizeSttError, transcribeMessageAudio } = require("../../services/transcription.js");

async function handleTranscribeCommand(sock, chatJid, senderJid, text, message, deps = {}) {
  const arg = text.replace(/^\.(stt|transcribe)\b/i, "").trim();
  const language = /^[a-z]{2}$/i.test(arg) ? arg.toLowerCase() : null;

  const source = getAudioSource(message);
  if (!source) {
    await sock.sendMessage(chatJid, {
      text: "Balas voice note atau file audio dengan *.stt* (opsional kode bahasa: *.stt id* atau *.stt en*).",
    });
    return true;
  }

  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Command .stt di ${chatJid}; audio tidak diproses.`);
    return true;
  }

  const apiKey = String(cfg.GROQ_API_KEY || "").trim();
  if (!apiKey) {
    await sock.sendMessage(chatJid, {
      text: "GROQ_API_KEY belum diatur di file .env untuk transkripsi suara.",
    });
    return true;
  }

  if (state.sttInFlight) {
    await sock.sendMessage(chatJid, { text: "Transkripsi audio lain sedang diproses; coba lagi sebentar." });
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "stt");
  const cooldownLeft = cfg.GROQ_STT_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Transkripsi audio bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "stt", Date.now());
  state.sttInFlight = true;
  try {
    const transcript = await transcribeMessageAudio(message, { language }, cfg, deps);
    const chunks = splitTextIntoChunks(transcript, 3500);
    for (const [index, chunk] of chunks.entries()) {
      await sock.sendMessage(chatJid, {
        text: index === 0 ? `🎙️ *Transkripsi Audio:*\n${chunk}` : chunk,
      });
    }
  } catch (error) {
    const safeMsg = sanitizeSttError(error?.message || "layanan transkripsi gagal", apiKey);
    console.error(`[STT] Gagal memproses audio: ${safeMsg}`);
    await sock.sendMessage(chatJid, {
      text: `Transkripsi audio gagal: ${safeMsg}`,
    });
  } finally {
    state.sttInFlight = false;
  }
  return true;
}

module.exports = {
  handleTranscribeCommand,
};
