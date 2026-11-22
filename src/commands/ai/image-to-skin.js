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
const store = require("../../core/store.js");
const state = require("../../core/state.js");
const { isConfiguredOwnerJid, numberFromJid } = require("../../core/whatsapp.js");
const {
  convertImageMessageToMinecraftSkin,
  getImageToSkinSource,
  sanitizeErrorMessage,
} = require("../../services/image-to-skin.js");
const { getLocalDateKey } = require("../../services/math-ai.js");

async function handleImageToSkinCommand(sock, chatJid, senderJid, message, deps = {}) {
  const source = getImageToSkinSource(message);
  if (!source) {
    await sock.sendMessage(chatJid, {
      text: "Kirim gambar dengan caption .imagetoskin, atau balas gambar dengan pesan .imagetoskin.",
    });
    return true;
  }

  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Command .imagetoskin di ${chatJid}; gambar tidak diproses.`);
    return true;
  }

  if (state.imageToSkinInFlight) {
    await sock.sendMessage(chatJid, {
      text: "Masih ada proses pembuatan skin Minecraft lain. Coba lagi sebentar.",
    });
    return true;
  }

  const apiKey = String(cfg.IMAGE_SKIN_PROXY_API_KEY || "").trim();
  if (!apiKey) {
    await sock.sendMessage(chatJid, {
      text: "Proxy image-to-skin belum dikonfigurasi. Isi IMAGE_SKIN_PROXY_API_KEY di file .env lalu mulai ulang bot.",
    });
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const cooldownKey = "ai-imagetoskin";
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, cooldownKey);
  const cooldownLeft = cfg.IMAGE_SKIN_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Pembuatan skin Minecraft bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  const isOwner = Boolean(deps.isOwner) || isConfiguredOwnerJid(senderJid, chatJid);
  const dailyLimit = Math.max(1, Number(cfg.IMAGE_SKIN_DAILY_LIMIT_PER_GROUP) || 5);
  const dateKey = getLocalDateKey();
  if (!isOwner) {
    const usedToday = store.getDailyCommandCount(chatJid, "imagetoskin", dateKey);
    if (usedToday >= dailyLimit) {
      await sock.sendMessage(chatJid, {
        text: `Batas penggunaan .imagetoskin hari ini sudah mencapai ${usedToday}/${dailyLimit} untuk chat/grup ini. Coba lagi besok.`,
      });
      return true;
    }
  }

  store.markGroupMemberCommandUsed(chatJid, number, cooldownKey, Date.now());
  if (!isOwner) store.incrementDailyCommandCount(chatJid, "imagetoskin", dateKey);
  state.imageToSkinInFlight = true;
  try {
    await sock.sendMessage(chatJid, {
      text: "Sedang menganalisis karakter & membuat skin Minecraft 64x64, mohon tunggu...",
    });
    const skinBuffer = await convertImageMessageToMinecraftSkin(message, cfg, deps);
    await sock.sendMessage(chatJid, {
      image: skinBuffer,
      mimetype: "image/png",
      fileName: "skin_64.png",
      caption: "Skin Minecraft 64x64 berhasil dibuat!",
    });
  } catch (error) {
    const safeMessage = sanitizeErrorMessage(error?.message || "terjadi kesalahan", apiKey);
    console.error(`[IMAGE TO SKIN] Gagal memproses permintaan dari ${number}: ${safeMessage}`);
    const missingKey = error?.message === "API key proxy image-to-skin belum diatur.";
    await sock.sendMessage(chatJid, {
      text: missingKey
        ? "Proxy image-to-skin belum dikonfigurasi. Isi IMAGE_SKIN_PROXY_API_KEY di file .env lalu mulai ulang bot."
        : `Gagal membuat skin Minecraft: ${safeMessage || "layanan tidak tersedia"}`,
    });
  } finally {
    state.imageToSkinInFlight = false;
  }
  return true;
}

module.exports = {
  handleImageToSkinCommand,
};

