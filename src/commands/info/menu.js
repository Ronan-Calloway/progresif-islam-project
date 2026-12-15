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

const MENU_SECTIONS = {
  info:
    "┌─ ℹ️ Info\n" +
    "│  ├─ !about\n" +
    "│  └─ .serverinfo",

  ai:
    "┌─ 🤖 MENU AI\n" +
    "│  ├─ .mathai <soal / foto>\n" +
    "│  ├─ .ocr (teks dari gambar)\n" +
    "│  ├─ .stt (transkrip voice note)\n" +
    "│  ├─ .tldr / .ringkas (rangkum diskusi)\n" +
    "│  ├─ .image <deskripsi>\n" +
    "│  ├─ .imagetoskin (foto → skin 64x64)\n" +
    "│  ├─ .groq / .gemini / .cerebras\n" +
    "│  ├─ .openrouter / .soshumai\n" +
    "│  └─ .resetai (reset memori chat)",

  media:
    "┌─ 🧰 Media & Dokumen\n" +
    "│  ├─ .sticker / .s · .stickeraudio / .saudio\n" +
    "│  ├─ .toimg · .tomp4 · .wm <pack> | <author>\n" +
    "│  ├─ .img2pdf · .compress · .resize · .crop\n" +
    "│  ├─ .qr <teks> · .readqr\n" +
    "│  ├─ .tts [kode] <teks>\n" +
    "│  ├─ .mp3 / .mp4 / .dl <url> [mp3|mp4]\n" +
    "│  ├─ .tiktok / .ig / .fb / .x / .yt <url>\n" +
    "│  └─ .translate <kode> <teks>",

  ref:
    "┌─ 📚 Referensi & Info\n" +
    "│  ├─ .wiki <topik> · .kbbi <kata>\n" +
    "│  ├─ .jurnal <topik>\n" +
    "│  ├─ .cuaca <kota> · .kurs <jml> <dari> <ke>\n" +
    "│  ├─ .expand <url pendek>\n" +
    "│  └─ .quran <surah:ayat> · .sholat <kota>",

  grup:
    "┌─ 🎮 Grup & Komunitas\n" +
    "│  ├─ .tebakangka / .tebakkata\n" +
    "│  ├─ .skor / .topskor / .profil\n" +
    "│  ├─ .poll / .vote / .hasilpoll / .tutupoll\n" +
    "│  ├─ .note / .listnote / .addnote / .delnote\n" +
    "│  ├─ .afk [alasan] · .saran / .lapor\n" +
    "│  └─ .verifstatus (DM)",

  admin:
    "┌─ 🛡️ Admin & Moderasi\n" +
    "│  ├─ .daftaradmin [alasan] (DM)\n" +
    "│  ├─ .adminmenu (DM Admin Bot)\n" +
    "│  ├─ .open / .close (buka/tutup grup)\n" +
    "│  ├─ .warn / .warnings / .kick / .ban / .unban\n" +
    "│  ├─ .promote / .demote @anggota\n" +
    "│  └─ .tagall [pesan] / .hidetag <pesan>",

  owner:
    "┌─ 👑 Owner (DM)\n" +
    "│  ├─ .addgroup / .delgroup / .listgroup / .testgroup\n" +
    "│  ├─ .pending / .review / .approve / .reject / .cancel\n" +
    "│  ├─ .pendingadmin / .approveadmin / .rejectadmin\n" +
    "│  ├─ .listadmin / .deladmin / .banlist\n" +
    "│  └─ .broadcast / .status / .pause / .resume / .ollama",
};

const CATEGORY_ALIASES = {
  info: "info",
  ai: "ai",
  media: "media",
  utilitas: "media",
  ref: "ref",
  referensi: "ref",
  islami: "ref",
  grup: "grup",
  komunitas: "grup",
  game: "grup",
  admin: "admin",
  mod: "admin",
  moderasi: "admin",
  owner: "owner",
};

const MENU_TEXT =
  "✦ 〔 RONAN CALLOWAY BOT 〕\n" +
  "_Verifikasi · Moderasi · AI · Utilitas_\n\n" +
  Object.values(MENU_SECTIONS).join("\n│\n") +
  "\n\n_Ketik .menu <kategori> (ai, media, ref, grup, admin, owner) untuk tampilan ringkas._";

async function sendMenu(sock, chatJid, categoryArg = "") {
  const categoryKey = CATEGORY_ALIASES[String(categoryArg || "").trim().toLowerCase()];
  if (categoryKey) {
    await sock.sendMessage(chatJid, {
      text: `✦ 〔 MENU ${categoryKey.toUpperCase()} 〕\n\n${MENU_SECTIONS[categoryKey]}`,
    });
    return;
  }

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
    caption: "✦ 〔 RONAN CALLOWAY BOT 〕",
  });
  await sock.sendMessage(chatJid, { text: MENU_TEXT });
}

module.exports = {
  MENU_SECTIONS,
  MENU_TEXT,
  sendMenu,
};
