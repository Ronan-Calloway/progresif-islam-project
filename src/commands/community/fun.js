/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const crypto = require("crypto");
const cfg = require("../../../config.js");
const { pickRandom } = require("../../core/text.js");
const { numberFromJid, parseModerationTarget } = require("../../core/whatsapp.js");

const APAKAH_ANSWERS = [
  "Ya, besar kemungkinan.",
  "Sepertinya tidak.",
  "Bisa jadi, tergantung usahamu.",
  "Sangat mungkin!",
  "Jangan terlalu berharap dulu.",
  "Pasti, tunggu waktunya saja.",
  "Coba tanya lagi nanti.",
  "Mustahil untuk saat ini.",
];

const KAPANKAH_ANSWERS = [
  "Besok pagi.",
  "Minggu depan, insyaAllah.",
  "3 hari lagi.",
  "Bulan depan kalau konsisten.",
  "Secepatnya dalam waktu dekat.",
  "Tahun depan, sabar ya.",
  "Hari ini juga kalau langsung dikerjakan.",
  "Entah kapan, fokus saja dulu.",
];

const BISAKAH_ANSWERS = [
  "Bisa banget, asal niat.",
  "Bisa, tapi butuh persiapan ekstra.",
  "Sulit, tapi bukan tidak mungkin.",
  "Bisa, mulai dari langkah kecil dulu.",
  "Belum tentu bisa kalau ditunda terus.",
  "Tentu bisa!",
];

const KHODAM_LIST = [
  "Harimau Putih",
  "Naga Langit",
  "Kucing Oren Pemalas",
  "Kulkas Dua Pintu",
  "Garuda Emas",
  "Elang Jawa",
  "Tutup Panci Sakti",
  "Serigala Malam",
  "Kopi Sachet",
  "Sendal Jepit Hilang Sebelah",
  "Macan Cisewu",
  "Raja Singa",
  "Bebek Karet",
  "Wi-Fi Lemot",
  "Kura-kura Ninja",
  "Kursi Plastik Hajatan",
];

const TRUTH_LIST = [
  "Apa kebiasaan anehmu yang jarang diketahui orang lain?",
  "Pernahkah kamu pura-pura sibuk supaya tidak ikut nongkrong?",
  "Aplikasi apa yang paling sering kamu buka setiap hari?",
  "Hal paling memalukan apa yang pernah terjadi di sekolah atau kampus?",
  "Siapa orang terakhir yang kamu chat sebelum membuka grup ini?",
  "Pernahkah kamu menunda tugas sampai mepet deadline? Ceritakan!",
  "Makanan apa yang paling kamu benci tapi pura-pura suka?",
  "Kalau bisa mengulang satu keputusan tahun lalu, apa yang mau diubah?",
];

const DARE_LIST = [
  "Kirim voice note menyanyikan 1 baris lagu anak-anak!",
  "Ubah bio WhatsApp-mu menjadi 'Aku cinta tugas tepat waktu' selama 1 jam.",
  "Ketik 1 kalimat pujian tulus untuk anggota terakhir yang chat di grup ini.",
  "Kirim stiker paling random yang kamu punya sekarang juga.",
  "Ceritakan 1 lelucon garing di grup tanpa emotikon tertawa.",
  "Jawab 3 pertanyaan berikutnya dari anggota grup dengan jujur.",
  "Gunakan bahasa baku EYD di 5 pesan berikutnya di grup ini.",
  "Ucapkan selamat malam/siang ke seluruh grup pakai pantun dadakan.",
];

const PANTUN_LIST = [
  "Jalan-jalan ke Kota Baru,\nJangan lupa membeli duku.\nRajin membaca tambah ilmu,\nUntuk bekal masa depanmu.",
  "Pergi ke pasar membeli talas,\nPulangnya mampir ke rumah paman.\nKalau hidup tak mau malas,\nBangun pagi biasakan iman.",
  "Minum teh hangat di pagi hari,\nDitemani roti rasa srikaya.\nJanganlah mudah berbangga diri,\nTetap rendah hati sepanjang masa.",
  "Bunga melati harum mewangi,\nTumbuh indah di tepi taman.\nIlmu dicari sepenuh hati,\nAgar hidup penuh keberkahan.",
  "Naik perahu ke Pulau Seribu,\nOmbak tenang langit pun biru.\nJangan ragu menuntut ilmu,\nKarena ilmu menerangi kalbu.",
];

const QUOTES_LIST = [
  "\"Ilmu tanpa amal bagaikan pohon tanpa buah.\" — Pepatah Arab",
  "\"Kebebasan perangkat lunak adalah hak pengguna untuk menjalankan, mempelajari, berbagi, dan memperbaiki program.\" — Prinsip Free Software",
  "\"Jangan tunda pekerjaan hari ini hingga besok, karena besok punya bebannya sendiri.\"",
  "\"Orang yang paling kuat adalah yang mampu menahan amarahnya.\" — Hadis",
  "\"Kesabaran bukan sekadar menunggu, melainkan cara menjaga sikap saat menunggu.\"",
  "\"Kesalahan terbesar adalah berhenti mencoba hanya karena pernah gagal.\"",
];

const FAKTA_LIST = [
  "Madu alami hampir tidak pernah basi karena kadar airnya sangat rendah dan bersifat asam.",
  "Gurita memiliki tiga jantung dan darah berwarna biru berbasis tembaga (hemocyanin).",
  "Komputer pertama di dunia yang diprogram secara modern (ENIAC) beratnya hampir 30 ton.",
  "Pisang secara botani termasuk buah beri (berry), sedangkan stroberi justru bukan.",
  "Awan kumulus berukuran rata-rata bisa memiliki berat sekitar 500 ton karena kandungan uap airnya.",
  "Bahasa Indonesia diserap dari banyak bahasa, termasuk Sansekerta, Arab, Belanda, Portugis, dan Tionghoa.",
  "Hiu sudah ada di lautan lebih lama daripada pohon dan cincin planet Saturnus.",
];

function deterministicIndex(seed, length) {
  const hash = crypto.createHash("sha256").update(String(seed)).digest();
  return hash.readUInt32BE(0) % length;
}

function deterministicPercent(seed) {
  const hash = crypto.createHash("sha256").update(String(seed)).digest();
  return (hash.readUInt32BE(0) % 100) + 1;
}

async function pickSiapakahTarget(sock, chatJid, senderJid) {
  if (chatJid.endsWith("@g.us") && typeof sock?.groupMetadata === "function") {
    try {
      const meta = await sock.groupMetadata(chatJid);
      const participants = (meta?.participants || []).map((p) => p.id).filter(Boolean);
      if (participants.length > 0) {
        const picked = pickRandom(participants);
        return { text: `@${numberFromJid(picked)}`, mentions: [picked] };
      }
    } catch {
      // Fallback ke pengirim jika gagal baca metadata.
    }
  }
  const num = numberFromJid(senderJid || chatJid);
  return { text: num ? `@${num}` : "Kamu sendiri", mentions: senderJid ? [senderJid] : [] };
}

async function handleFunCommand(sock, chatJid, senderJid, text, message) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();

  if (cmd === "apakah") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Contoh: .apakah hari ini bakal cerah?" });
      return true;
    }
    await sock.sendMessage(chatJid, { text: `🐚 *Pertanyaan:* ${arg}\n*Jawaban:* ${pickRandom(APAKAH_ANSWERS)}` });
    return true;
  }

  if (cmd === "kapankah") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Contoh: .kapankah proyek ini selesai?" });
      return true;
    }
    await sock.sendMessage(chatJid, { text: `⏳ *Pertanyaan:* ${arg}\n*Jawaban:* ${pickRandom(KAPANKAH_ANSWERS)}` });
    return true;
  }

  if (cmd === "bisakah") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Contoh: .bisakah aku menguasai Node.js?" });
      return true;
    }
    await sock.sendMessage(chatJid, { text: `✨ *Pertanyaan:* ${arg}\n*Jawaban:* ${pickRandom(BISAKAH_ANSWERS)}` });
    return true;
  }

  if (cmd === "siapakah") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Contoh: .siapakah yang paling rajin di grup?" });
      return true;
    }
    const picked = await pickSiapakahTarget(sock, chatJid, senderJid);
    await sock.sendMessage(chatJid, {
      text: `🕵️ *Siapakah ${arg.replace(/\?+$/, "")}?*\nJawabannya adalah: *${picked.text}*`,
      mentions: picked.mentions,
    });
    return true;
  }

  if (cmd === "pilih") {
    const options = arg.split(/[|,]/).map((o) => o.trim()).filter(Boolean);
    if (options.length < 2) {
      await sock.sendMessage(chatJid, { text: "Format: .pilih opsi1 | opsi2 [| opsi3]" });
      return true;
    }
    await sock.sendMessage(chatJid, { text: `🎲 Dari ${options.length} pilihan, aku pilih: *${pickRandom(options)}*` });
    return true;
  }

  if (cmd === "cekkhodam") {
    const targetJid = parseModerationTarget(arg, message);
    const label = targetJid ? `@${numberFromJid(targetJid)}` : (arg || `@${numberFromJid(senderJid || chatJid)}`);
    const khodam = KHODAM_LIST[deterministicIndex(label.toLowerCase(), KHODAM_LIST.length)];
    await sock.sendMessage(chatJid, {
      text: `🔮 *Cek Khodam*\nNama: ${label}\nKhodam: *${khodam}*`,
      mentions: targetJid ? [targetJid] : [],
    });
    return true;
  }

  if (cmd === "cekjodoh") {
    const parts = arg.split(/\s*(?:&|\||dengan|dan)\s*/i).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) {
      await sock.sendMessage(chatJid, { text: "Format: .cekjodoh Nama1 & Nama2" });
      return true;
    }
    const pairKey = [parts[0].toLowerCase(), parts[1].toLowerCase()].sort().join("::");
    const pct = deterministicPercent(pairKey);
    const note = pct >= 80 ? "Cocok banget!" : pct >= 55 ? "Lumayan serasi." : pct >= 30 ? "Perlu banyak komunikasi." : "Lebih cocok berteman saja.";
    await sock.sendMessage(chatJid, {
      text: `💞 *Cek Kecocokan*\n${parts[0]} ❤️ ${parts[1]}\nTingkat kecocokan: *${pct}%*\n_${note}_`,
    });
    return true;
  }

  if (cmd === "rate") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .rate <sesuatu>" });
      return true;
    }
    const pct = deterministicPercent(arg.toLowerCase());
    await sock.sendMessage(chatJid, { text: `📊 *Rate:* ${arg}\nNilai: *${pct}%*` });
    return true;
  }

  if (cmd === "dadu") {
    const roll = crypto.randomInt(1, 7);
    await sock.sendMessage(chatJid, { text: `🎲 Dadu dilempar... keluar angka *${roll}*!` });
    return true;
  }

  if (cmd === "koin") {
    const side = crypto.randomInt(0, 2) === 0 ? "Kepala (Gambar)" : "Ekor (Angka)";
    await sock.sendMessage(chatJid, { text: `🪙 Koin dilempar... hasilnya *${side}*!` });
    return true;
  }

  if (cmd === "suit") {
    const userChoice = arg.toLowerCase();
    const valid = ["batu", "gunting", "kertas"];
    if (!valid.includes(userChoice)) {
      await sock.sendMessage(chatJid, { text: "Format: .suit <batu|gunting|kertas>" });
      return true;
    }
    const botChoice = valid[crypto.randomInt(0, 3)];
    let outcome = "Seri!";
    if (
      (userChoice === "batu" && botChoice === "gunting") ||
      (userChoice === "gunting" && botChoice === "kertas") ||
      (userChoice === "kertas" && botChoice === "batu")
    ) {
      outcome = "Kamu menang! 🎉";
    } else if (userChoice !== botChoice) {
      outcome = "Bot menang! 😎";
    }
    await sock.sendMessage(chatJid, {
      text: `✊✌️✋ *Suit*\nKamu: *${userChoice}*\nBot: *${botChoice}*\nHasil: *${outcome}*`,
    });
    return true;
  }

  if (cmd === "truth") {
    await sock.sendMessage(chatJid, { text: `💬 *Truth:*\n${pickRandom(TRUTH_LIST)}` });
    return true;
  }
  if (cmd === "dare") {
    await sock.sendMessage(chatJid, { text: `🔥 *Dare:*\n${pickRandom(DARE_LIST)}` });
    return true;
  }
  if (cmd === "pantun") {
    await sock.sendMessage(chatJid, { text: `🎋 *Pantun:*\n${pickRandom(PANTUN_LIST)}` });
    return true;
  }
  if (cmd === "quotes") {
    await sock.sendMessage(chatJid, { text: `📜 *Kutipan:*\n${pickRandom(QUOTES_LIST)}` });
    return true;
  }
  if (cmd === "fakta") {
    await sock.sendMessage(chatJid, { text: `💡 *Tahukah Kamu?*\n${pickRandom(FAKTA_LIST)}` });
    return true;
  }

  return false;
}

module.exports = {
  FUN_COMMANDS: [
    "apakah", "kapankah", "bisakah", "siapakah", "pilih",
    "cekkhodam", "cekjodoh", "rate", "dadu", "koin", "suit",
    "truth", "dare", "pantun", "quotes", "fakta",
  ],
  handleFunCommand,
};
