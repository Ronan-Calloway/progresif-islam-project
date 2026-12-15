/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const sharp = require("sharp");
const cfg = require("../../../config.js");
const state = require("../../core/state.js");
const store = require("../../core/store.js");
const { numberFromJid } = require("../../core/whatsapp.js");
const {
  convertAnimatedWebpToMp4,
  convertStickerToPng,
  createAudioStickerAssets,
  createSticker,
  downloadExistingSticker,
  injectWebpExif,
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

async function handleToImgCommand(sock, chatJid, message, deps = {}) {
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Command .toimg di ${chatJid}; stiker tidak diproses.`);
    return true;
  }
  try {
    const { buffer } = await downloadExistingSticker(message, deps);
    const meta = await sharp(buffer, { animated: true }).metadata();
    if ((meta.pages || 1) > 1) {
      const mp4 = await convertAnimatedWebpToMp4(buffer);
      await sock.sendMessage(chatJid, { video: mp4, mimetype: "video/mp4", caption: "🎞️ Stiker animasi diubah ke MP4." });
      return true;
    }
    const png = await convertStickerToPng(buffer);
    await sock.sendMessage(chatJid, { image: png, mimetype: "image/png", caption: "🖼️ Stiker diubah ke gambar PNG." });
  } catch (error) {
    await sock.sendMessage(chatJid, {
      text: `Gagal mengubah stiker: ${error?.message || "balas stiker dengan .toimg"}`,
    });
  }
  return true;
}

async function handleToMp4Command(sock, chatJid, message, deps = {}) {
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Command .tomp4 di ${chatJid}; stiker tidak diproses.`);
    return true;
  }
  try {
    const { buffer } = await downloadExistingSticker(message, deps);
    const mp4 = await convertAnimatedWebpToMp4(buffer);
    await sock.sendMessage(chatJid, { video: mp4, mimetype: "video/mp4", caption: "🎬 Stiker animasi berhasil diubah ke MP4." });
  } catch (error) {
    await sock.sendMessage(chatJid, {
      text: `Gagal mengubah ke MP4: ${error?.message || "balas stiker animasi dengan .tomp4"}`,
    });
  }
  return true;
}

async function handleStickerWatermarkCommand(sock, chatJid, text, message, deps = {}) {
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Command .wm di ${chatJid}; stiker tidak diproses.`);
    return true;
  }
  const rawArgs = text.replace(/^\.(wm|take)\b/i, "").trim();
  const [packRaw, authorRaw] = rawArgs.split("|");
  const packName = (packRaw || "").trim() || cfg.DEFAULT_STICKER_PACK;
  const authorName = (authorRaw || "").trim() || cfg.DEFAULT_STICKER_AUTHOR;

  try {
    const { buffer } = await downloadExistingSticker(message, deps);
    const stamped = await injectWebpExif(buffer, packName, authorName);
    await sock.sendMessage(chatJid, { sticker: stamped });
  } catch (error) {
    await sock.sendMessage(chatJid, {
      text: `Gagal mengubah watermark stiker: ${error?.message || "balas stiker dengan .wm NamaPack | NamaAuthor"}`,
    });
  }
  return true;
}

module.exports = {
  handleAudioStickerCommand,
  handleStickerCommand,
  handleStickerWatermarkCommand,
  handleToImgCommand,
  handleToMp4Command,
};
