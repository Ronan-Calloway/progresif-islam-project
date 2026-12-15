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
const { numberFromJid } = require("../../core/whatsapp.js");
const { parseTtsArgs, synthesizeSpeechOgg } = require("../../services/tts.js");

async function handleTtsCommand(sock, chatJid, senderJid, text, deps = {}) {
  const rawArgs = text.replace(/^\.tts\b/i, "").trim();
  const { lang, text: speechText } = parseTtsArgs(rawArgs);
  if (!speechText) {
    await sock.sendMessage(chatJid, {
      text: "Format: .tts [kode-bahasa] <teks>\nContoh: .tts id Halo semuanya! atau .tts en Good morning.",
    });
    return true;
  }
  if (speechText.length > cfg.TTS_MAX_CHARS) {
    await sock.sendMessage(chatJid, {
      text: `Teks TTS terlalu panjang. Maksimal ${cfg.TTS_MAX_CHARS} karakter.`,
    });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .tts (${lang}) di ${chatJid}; audio tidak dibuat.`);
    return true;
  }
  if (state.ttsInFlight) {
    await sock.sendMessage(chatJid, { text: "TTS lain sedang diproses; coba lagi sebentar." });
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "tts");
  const cooldownLeft = cfg.TTS_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `TTS bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "tts", Date.now());
  state.ttsInFlight = true;
  try {
    const audio = await synthesizeSpeechOgg(speechText, lang, cfg.TTS_TIMEOUT_MS, deps.fetchImpl);
    await sock.sendMessage(chatJid, {
      audio,
      mimetype: "audio/ogg; codecs=opus",
      ptt: true,
    });
  } catch (error) {
    console.error(`[TTS] Gagal membuat audio: ${error?.message || error}`);
    await sock.sendMessage(chatJid, {
      text: `TTS gagal: ${error?.message || "kode bahasa atau layanan tidak tersedia"}`,
    });
  } finally {
    state.ttsInFlight = false;
  }
  return true;
}

module.exports = {
  handleTtsCommand,
};
