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

const CATEGORIES = {
  ai: {
    title: "🤖 MENU AI",
    summary: "Tanya jawab, baca teks dari gambar, rangkum obrolan",
    items: [
      [".mathai <soal / foto>", "selesaikan soal matematika"],
      [".ocr", "ambil teks dari gambar (balas/kirim foto)"],
      [".stt", "ubah voice note jadi teks (balas VN)"],
      [".tldr / .ringkas", "rangkum obrolan grup terakhir"],
      [".image <deskripsi>", "buat gambar dari teks"],
      [".imagetoskin", "ubah foto jadi skin 64x64"],
      [".groq / .gemini / .cerebras <tanya>", "ngobrol dengan AI"],
      [".openrouter / .soshumai <tanya>", "pilihan AI lainnya"],
      [".resetai", "hapus memori percakapan AI"],
    ],
  },
  media: {
    title: "🧰 MEDIA & DOKUMEN",
    summary: "Stiker, unduh video/lagu, kompres & ubah gambar",
    items: [
      [".sticker / .s", "foto/video jadi stiker"],
      [".stickeraudio / .saudio", "video bersuara jadi stiker bersuara"],
      [".smeme <atas>|<bawah>", "stiker meme dari gambar/stiker"],
      [".qc <teks> / .brat <teks>", "stiker quote chat & brat"],
      [".emojimix 😍+🔥", "gabungkan dua emoji jadi stiker"],
      [".toimg / .tomp4", "stiker jadi gambar / video"],
      [".wm <pack> | <author>", "ganti nama pack stiker"],
      [".bw / .invert / .blur / .pixelate", "filter warna & efek foto"],
      [".mirror / .flip / .rotate / .circle", "putar, balik, atau bingkai bulat"],
      [".bass / .nightcore / .slow / .fast", "efek suara & kecepatan audio"],
      [".chipmunk / .deep / .robot / .echo", "pengubah suara audio/video"],
      [".reverseaudio / .earrape", "balik audio / distorsi keras"],
      [".tovn / .toaudio", "ubah ke voice note / ekstrak MP3"],
      [".mp3 / .mp4 / .dl <link>", "unduh dari sosmed (tambah mp3 / mp4)"],
      [".tiktok / .ig / .fb / .x / .yt <link>", "unduh per platform"],
      [".img2pdf", "gabungkan gambar jadi PDF"],
      [".compress / .resize / .crop", "kecilkan, ubah ukuran, potong gambar"],
      [".qr <teks> / .readqr", "buat atau baca kode QR"],
      [".tts [kode] <teks>", "ubah teks jadi suara"],
      [".translate <kode> <teks>", "terjemahkan teks"],
    ],
  },
  ref: {
    title: "📚 REFERENSI & INFO",
    summary: "Wiki, KBBI, BMKG, lirik, kripto, GitHub, anime, Islami",
    items: [
      [".wiki <topik>", "ringkasan Wikipedia"],
      [".kbbi <kata>", "arti kata"],
      [".jurnal <topik>", "cari jurnal ilmiah"],
      [".cuaca <kota>", "cuaca saat ini"],
      [".gempa", "info gempa terkini BMKG"],
      [".kurs <jumlah> <dari> <ke>", "konversi mata uang, contoh: .kurs 10 usd idr"],
      [".kripto <koin>", "harga & perubahan 24j kripto"],
      [".lirik <judul lagu>", "cari lirik lagu"],
      [".anime / .manga <judul>", "cari info anime & manga"],
      [".github <user> / .npm <paket>", "info profil GitHub & paket npm"],
      [".expand <link pendek>", "cek tujuan asli link singkat"],
      [".quran <surah:ayat>", "ayat Al-Qur'an, contoh: .quran 1:1"],
      [".sholat <kota>", "jadwal sholat hari ini"],
      [".asmaulhusna [no/kata]", "99 nama Allah beserta arti"],
      [".doa [cari] / .hijriah", "doa harian & tanggal Hijriah"],
    ],
  },
  dev: {
    title: "🧮 TEKS, HITUNG & DEV TOOLS",
    summary: "Kalkulator, konversi satuan, sandi, hash, DNS, IP",
    items: [
      [".calc <ekspresi>", "kalkulator matematika (mis. .calc (5+3)*2)"],
      [".konversi <angka> <dari> <ke>", "suhu, panjang, berat, data, waktu"],
      [".fancy / .alay / .balikkata", "gaya font unicode, alay & balik teks"],
      [".hitungkata <teks>", "hitung kata, karakter & baris"],
      [".morse <teks/sandi>", "encode & decode sandi Morse"],
      [".base64enc / .base64dec <teks>", "encode & decode Base64"],
      [".hash [algo] <teks>", "MD5, SHA1, SHA256, SHA512"],
      [".uuid [jumlah] / .passgen [pjg]", "buat UUID & password acak aman"],
      [".shorturl <url>", "perpendek tautan"],
      [".dns <domain> / .ip <target>", "cek DNS & lokasi IP publik"],
    ],
  },
  grup: {
    title: "🎮 GRUP, GAME & HIBURAN",
    summary: "Mini-game, Tic-Tac-Toe, kerang ajaib, poll, AFK, catatan",
    items: [
      [".tebakangka / .tebakkata", "tebak angka 1-50 & tebak kata"],
      [".susunkata / .caklontong", "acak kata & tebak-tebakan logika"],
      [".tebakemoji / .tebakbendera", "tebak arti emoji & bendera negara"],
      [".mathrace", "adu cepat hitung matematika (.jawab <angka>)"],
      [".ttt @lawan (atau .ttt bot)", "main Tic-Tac-Toe (.ttt <1-9>)"],
      [".skor / .topskor / .profil", "lihat skor dan peringkat"],
      [".apakah / .kapankah / .siapakah / .bisakah / .pilih", "kerang ajaib & pengambil keputusan"],
      [".cekkhodam / .cekjodoh / .rate", "hiburan cek acak grup"],
      [".dadu / .koin / .suit", "lempar dadu, koin, batu-gunting-kertas"],
      [".truth / .dare / .pantun / .quotes / .fakta", "kartu tantangan, pantun, kutipan & fakta"],
      [".poll / .vote / .hasilpoll / .tutupoll", "buat & ikuti polling"],
      [".note / .listnote / .addnote / .delnote", "catatan penting grup"],
      [".afk [alasan] / .remind <waktu> <pesan>", "status AFK & pengingat terjadwal"],
      [".ping / .getpp [@target] / .infogrup", "cek respon bot, foto profil & info grup"],
      [".saran / .lapor / .verifstatus (DM)", "masukan ke owner & status verifikasi"],
    ],
  },
  admin: {
    title: "🛡️ ADMIN & MODERASI",
    summary: "Khusus admin grup, admin bot, dan owner",
    items: [
      [".open / .close", "buka / tutup chat grup"],
      [".warn @anggota [alasan]", "beri peringatan"],
      [".warnings @anggota", "cek jumlah peringatan"],
      [".kick @anggota", "keluarkan anggota"],
      [".ban / .unban @anggota", "blokir / cabut blokir"],
      [".promote / .demote @anggota", "jadikan / copot admin grup"],
      [".tagall [pesan] / .hidetag <pesan>", "sebut semua anggota grup"],
      [".linkgrup / .revoke", "ambil atau reset link grup"],
      [".setname <nama> / .setdesc <desk>", "ubah nama & deskripsi grup"],
      [".del (balas pesan)", "hapus pesan bot/anggota"],
      [".daftaradmin [alasan] (DM)", "daftar jadi admin bot"],
      [".adminmenu (DM)", "menu khusus admin bot"],
    ],
  },
  owner: {
    title: "👑 OWNER (DM)",
    summary: "Hanya untuk pemilik bot",
    items: [
      [".addgroup / .delgroup / .listgroup / .testgroup", "kelola grup terdaftar"],
      [".pending / .review / .approve / .reject / .cancel", "kelola verifikasi join"],
      [".pendingadmin / .approveadmin / .rejectadmin", "kelola pendaftaran admin bot"],
      [".listadmin / .deladmin / .banlist", "daftar admin & ban"],
      [".broadcast / .status / .pause / .resume / .ollama", "kontrol bot"],
    ],
  },
  info: {
    title: "ℹ️ INFO",
    summary: "Tentang bot dan server",
    items: [
      ["!about", "tentang bot ini"],
      [".serverinfo", "status server bot"],
    ],
  },
};

function renderCategory(key) {
  const { title, items } = CATEGORIES[key];
  const lines = items.map(([cmd, desc], index) => {
    const branch = index === items.length - 1 ? "└─" : "├─";
    const rail = index === items.length - 1 ? " " : "│";
    return `│  ${branch} *${cmd}*\n${rail}      _${desc}_`;
  });
  return `┌─ ${title}\n${lines.join("\n")}`;
}

const MENU_SECTIONS = Object.fromEntries(Object.keys(CATEGORIES).map((key) => [key, renderCategory(key)]));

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
  dev: "dev",
  tools: "dev",
  util: "dev",
  fun: "grup",
  hiburan: "grup",
};

const OVERVIEW_KEYS = ["ai", "media", "ref", "dev", "grup", "admin", "owner"];

const MENU_TEXT =
  "✦ 〔 RONAN CALLOWAY BOT 〕\n" +
  "_Verifikasi · Moderasi · AI · Utilitas_\n\n" +
  "Pilih kategori, lalu ketik perintah di sebelahnya untuk melihat daftar lengkap beserta fungsinya.\n\n" +
  OVERVIEW_KEYS.map((key) => {
    const { title, summary } = CATEGORIES[key];
    return `${title}\n   ${summary}\n   ➜ *.menu ${key}*`;
  }).join("\n\n") +
  "\n\n─────────────\n" +
  "*Contoh cepat*\n" +
  "• Kirim foto + *.sticker* → jadi stiker\n" +
  "• *.mp3 <link>* → unduh lagu dari sosmed\n" +
  "• *.cuaca Jakarta* → cek cuaca\n" +
  "• Balas voice note + *.stt* → jadi teks\n\n" +
  "_Tanda < > berarti isi sendiri, [ ] berarti boleh dikosongkan. Info bot: !about_";

async function sendMenu(sock, chatJid, categoryArg = "") {
  const categoryKey = CATEGORY_ALIASES[String(categoryArg || "").trim().toLowerCase()];
  if (categoryKey) {
    await sock.sendMessage(chatJid, {
      text: `${MENU_SECTIONS[categoryKey]}\n\n_Kembali ke daftar kategori: .menu_`,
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
