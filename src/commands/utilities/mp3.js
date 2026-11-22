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
const { downloadYouTubeMp3, removeDownloadedFile } = require("../../services/youtube.js");

async function handleMp3Command(sock, chatJid, senderJid, text) {
  if (!cfg.MP3_DOWNLOADER_ENABLED) {
    await sock.sendMessage(chatJid, { text: "Downloader MP3 sedang dinonaktifkan." });
    return;
  }

  const input = text.replace(/^\.mp3\b/i, "").trim();
  if (!input) {
    await sock.sendMessage(chatJid, { text: "Format: .mp3 <link YouTube>" });
    return;
  }
  if (!senderJid) return;

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "mp3");
  const cooldownLeft = cfg.MP3_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Downloader MP3 bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return;
  }
  if (state.mp3DownloadInFlight) {
    await sock.sendMessage(chatJid, { text: "Masih ada proses download MP3 lain. Coba lagi sebentar." });
    return;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Command .mp3 dari ${number}; tidak mengunduh atau mengirim file.`);
    return;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "mp3", Date.now());
  state.mp3DownloadInFlight = true;
  let downloaded = null;
  try {
    await sock.sendMessage(chatJid, { text: "Sedang memproses audio. Mohon tunggu..." });
    downloaded = await downloadYouTubeMp3(input, cfg);
    await sock.sendMessage(chatJid, {
      audio: { url: downloaded.filePath },
      mimetype: "audio/mpeg",
      fileName: `${downloaded.title}.mp3`,
      ptt: false,
    });
  } catch (error) {
    console.error(`[MP3] Gagal memproses permintaan dari ${number}:`, error?.message || error);
    await sock.sendMessage(chatJid, {
      text: `Download MP3 gagal: ${error?.message || "terjadi kesalahan saat memproses video."}`,
    });
  } finally {
    await removeDownloadedFile(downloaded?.filePath);
    state.mp3DownloadInFlight = false;
  }
}

module.exports = {
  handleMp3Command,
};

