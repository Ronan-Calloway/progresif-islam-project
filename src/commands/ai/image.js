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
const { numberFromJid } = require("../../core/whatsapp.js");
const { generateCloudflareImage } = require("../../services/cloudflare-image.js");

async function handleImageCommand(sock, chatJid, senderJid, text) {
  const match = text.match(/^\.image(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const prompt = (match[1] || "").trim();
  if (!prompt) {
    await sock.sendMessage(chatJid, { text: "Format: .image <deskripsi gambar yang ingin dibuat>" });
    return true;
  }
  if (prompt.length > 1000) {
    await sock.sendMessage(chatJid, { text: "Prompt terlalu panjang. Maksimal 1000 karakter." });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Pembuatan gambar diminta di ${chatJid}; prompt tidak dikirim ke Cloudflare.`);
    return true;
  }
  if (state.aiRequestInFlight) {
    await sock.sendMessage(chatJid, { text: "AI sedang memproses permintaan lain; coba lagi sebentar." });
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const cooldownKey = "ai-image";
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, cooldownKey);
  const cooldownLeft = cfg.CLOUDFLARE_IMAGE_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Pembuatan gambar bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, cooldownKey, Date.now());
  state.aiRequestInFlight = true;
  try {
    await sock.sendMessage(chatJid, { text: "Sedang membuat gambar AI, mohon tunggu..." });
    const image = await generateCloudflareImage(prompt, cfg);
    await sock.sendMessage(chatJid, {
      image: image.buffer,
      mimetype: image.mimetype,
      caption: `Hasil untuk: ${prompt.slice(0, 900)}`,
    });
  } catch (error) {
    console.error(`[AI IMAGE] Permintaan gagal: ${error?.message || "error tidak diketahui"}`);
    const missingCredentials = error?.message === "Account ID atau API Token Cloudflare belum diatur.";
    await sock.sendMessage(chatJid, {
      text: missingCredentials
        ? "Cloudflare Workers AI belum dikonfigurasi. Isi CLOUDFLARE_ACCOUNT_ID dan CLOUDFLARE_API_TOKEN di file .env lalu mulai ulang bot."
        : `Gagal membuat gambar: ${String(error?.message || "Cloudflare Workers AI tidak tersedia").slice(0, 300)}`,
    });
  } finally {
    state.aiRequestInFlight = false;
  }
  return true;
}

module.exports = {
  handleImageCommand,
};

