/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const fs = require("fs/promises");
const cfg = require("../../../config.js");

const MENU_TEXT =
  "🤖 *RONAN CALLOWAY BOT*\n" +
  "_Asisten grup untuk verifikasi anggota, permainan ringan, dan obrolan yang tetap nyaman._\n" +
  "━━━━━━━━━━━━━━━━━━\n\n" +
  "ℹ️ *INFORMASI BOT*\n" +
  "!about\n" +
  ".serverinfo\n\n" +
  "🎮 *PERMAINAN & INTERAKSI — ANGGOTA (grup terdaftar)*\n" +
  ".tebakangka lalu .tebak <1-50>\n" +
  ".tebakkata lalu .jawabkata <kata>\n" +
  ".poll <pertanyaan> | opsi 1; opsi 2\n" +
  ".vote <nomor> / .hasilpoll\n" +
  ".tutupoll (pembuat/admin/owner)\n\n" +
  "🧰 *UTILITAS & KOMUNITAS — ANGGOTA (DM/grup terdaftar)*\n" +
  ".skor / .topskor\n" +
  ".profil\n" +
  ".jurnal <topik>\n" +
  ".mp3 <link YouTube>\n" +
  ".sticker (kirim/balas gambar atau GIF)\n" +
  ".translate <kode-bahasa> <teks>\n" +
  ".verifstatus (DM bot)\n" +
  ".saran <isi saran>\n" +
  ".lapor @anggota [alasan]\n\n" +
  "🤖 *MENU AI*\n" +
  ".mathai <soal> (Cloud AI DeepSeek V4.1 Flash, maks 5/hari per grup)\n" +
  ".image <deskripsi> (generate gambar via Cloudflare Workers AI)\n" +
  ".imagetoskin (kirim/balas gambar jadi skin Minecraft 64x64, maks 5/hari per grup)\n" +
  ".groq <pertanyaan>\n" +
  ".gemini <pertanyaan>\n" +
  ".openrouter <pertanyaan>\n" +
  ".soshumai <pertanyaan sosial-humaniora> (OpenRouter Nemotron)\n" +
  ".cerebras <pertanyaan>\n\n" +
  "🔐 *VERIFIKASI — KHUSUS OWNER (lewat DM bot)*\n" +
  ".pending\n" +
  ".approve <id>\n" +
  ".reject <id>\n\n" +
  "🗂️ *KELOLA GRUP — KHUSUS OWNER (lewat DM bot)*\n" +
  ".addgroup <link-undangan>\n" +
  ".delgroup <nomor .listgroup>\n" +
  ".listgroup\n\n" +
  ".broadcast <pesan>\n\n" +
  "🧰 *ALAT OWNER (lewat DM bot)*\n" +
  ".status\n" +
  ".ollama status|on|off|reset|test\n" +
  ".testgroup <nomor .listgroup>\n" +
  ".pause / .resume\n" +
  ".banlist <nomor .listgroup>\n" +
  ".review <id> / .cancel <id>\n\n" +
  "🛡️ *MODERASI — OWNER & ADMIN GRUP (di grup terdaftar)*\n" +
  ".warn @anggota [alasan] / .warnings @anggota\n" +
  ".kick @anggota [alasan]\n" +
  ".ban @anggota [alasan] / .unban @anggota\n\n" +
  "━━━━━━━━━━━━━━━━━━\n" +
  "_Pilih command sesuai kebutuhan. Jaga diskusi tetap seru dan saling menghargai._";

async function sendMenu(sock, chatJid) {
  let image;
  try {
    image = await fs.readFile(cfg.MENU_IMAGE_PATH);
  } catch (error) {
    console.error(`[MENU] Gagal membaca gambar ${cfg.MENU_IMAGE_PATH}: ${error?.message || error}`);
    await sock.sendMessage(chatJid, { text: MENU_TEXT });
    return;
  }

  await sock.sendMessage(chatJid, {
    image,
    caption: "🤖 *RONAN CALLOWAY BOT*",
  });
  await sock.sendMessage(chatJid, { text: MENU_TEXT });
}

module.exports = {
  MENU_TEXT,
  sendMenu,
};

