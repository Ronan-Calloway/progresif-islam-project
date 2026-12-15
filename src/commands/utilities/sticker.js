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
const {
  createAudioStickerAssets,
  createSticker,
  sendAudioSticker,
} = require("../../services/sticker.js");

async function handleStickerCommand(sock, chatJid, message) {
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Command .sticker di ${chatJid}; media tidak diunduh atau dikirim.`);
    return;
  }
  try {
    const sticker = await createSticker(message);
    await sock.sendMessage(chatJid, { sticker });
  } catch (error) {
    console.error(`[STICKER] Gagal memproses media: ${error?.message || error}`);
    await sock.sendMessage(chatJid, {
      text: `Sticker gagal dibuat: ${error?.message || "terjadi kesalahan saat memproses media."}`,
    });
  }
}

async function handleAudioStickerCommand(sock, chatJid, senderJid, message, deps = {}) {
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Command .stickeraudio di ${chatJid}; video tidak diproses.`);
    return true;
  }
  if (state.audioStickerInFlight) {
    await sock.sendMessage(chatJid, {
      text: "Masih ada proses pembuatan stiker bersuara lain. Coba lagi sebentar.",
    });
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "stickeraudio");
  const cooldownLeft = cfg.STICKER_AUDIO_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Stiker bersuara bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "stickeraudio", Date.now());
  state.audioStickerInFlight = true;
  try {
    const assets = await createAudioStickerAssets(message, deps);
    await sendAudioSticker(sock, chatJid, assets, deps);
  } catch (error) {
    console.error(`[AUDIO STICKER] Gagal memproses video: ${error?.message || error}`);
    await sock.sendMessage(chatJid, {
      text: `Stiker bersuara gagal dibuat: ${error?.message || "terjadi kesalahan saat memproses video."}`,
    });
  } finally {
    state.audioStickerInFlight = false;
  }
  return true;
}

module.exports = {
  handleAudioStickerCommand,
  handleStickerCommand,
};
