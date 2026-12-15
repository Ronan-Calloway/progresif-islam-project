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
const { numberFromJid } = require("../../core/whatsapp.js");
const { fetchPrayerSchedule, fetchQuranVerse } = require("../../services/islamic.js");

async function handleQuranCommand(sock, chatJid, senderJid, text, deps = {}) {
  const arg = text.replace(/^\.quran\b/i, "").trim();
  if (!arg) {
    await sock.sendMessage(chatJid, {
      text: "Format: .quran <nomor_surah>:<nomor_ayat>\nContoh: .quran 2:255 atau .quran 18",
    });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .quran diminta di ${chatJid}; tidak memanggil API Al-Quran.`);
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "quran");
  const cooldownLeft = cfg.ISLAMIC_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Command .quran bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "quran", Date.now());
  try {
    const data = await fetchQuranVerse(arg, cfg.ISLAMIC_API_TIMEOUT_MS, deps.fetchImpl);
    if (data.mode === "surah") {
      await sock.sendMessage(chatJid, {
        text:
          `📖 *Surah ${data.namaLatin}* (${data.nama})\n` +
          `Nomor: ${data.nomor} | Arti: ${data.arti}\n` +
          `Jumlah ayat: ${data.jumlahAyat} | Turun: ${data.tempatTurun}\n\n` +
          `Baca ayat dengan *.quran ${data.nomor}:1*`,
      });
      return true;
    }

    await sock.sendMessage(chatJid, {
      text:
        `📖 *QS. ${data.namaLatin} (${data.surahNomor}:${data.nomorAyat})*\n\n` +
        `${data.teksArab}\n\n` +
        `_${data.teksLatin}_\n\n` +
        `Artinya: "${data.teksIndonesia}"`,
    });
  } catch (error) {
    console.error(`[QURAN] Gagal mengambil data: ${error?.message || error}`);
    await sock.sendMessage(chatJid, {
      text: `Gagal mengambil ayat Al-Quran: ${error?.message || "layanan sedang tidak tersedia"}`,
    });
  }
  return true;
}

async function handleSholatCommand(sock, chatJid, senderJid, text, deps = {}) {
  const city = text.replace(/^\.sholat\b/i, "").trim();
  if (!city) {
    await sock.sendMessage(chatJid, { text: "Format: .sholat <nama kota>\nContoh: .sholat Jakarta" });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .sholat diminta di ${chatJid}; tidak memanggil API Jadwal Sholat.`);
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "sholat");
  const cooldownLeft = cfg.ISLAMIC_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Command .sholat bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "sholat", Date.now());
  try {
    const result = await fetchPrayerSchedule(city, cfg.ISLAMIC_API_TIMEOUT_MS, deps.fetchImpl, deps.now);
    if (!result) {
      await sock.sendMessage(chatJid, { text: `Kota "${city}" tidak ditemukan di jadwal sholat.` });
      return true;
    }
    const j = result.jadwal;
    await sock.sendMessage(chatJid, {
      text:
        `🕌 *Jadwal Sholat — ${result.lokasi}*${result.daerah ? ` (${result.daerah})` : ""}\n` +
        `📅 ${result.tanggal}\n` +
        `┌─ Imsak   : ${j.imsak}\n` +
        `├─ Subuh   : ${j.subuh}\n` +
        `├─ Terbit  : ${j.terbit}\n` +
        `├─ Dhuha   : ${j.dhuha}\n` +
        `├─ Dzuhur  : ${j.dzuhur}\n` +
        `├─ Ashar   : ${j.ashar}\n` +
        `├─ Maghrib : ${j.maghrib}\n` +
        `└─ Isya    : ${j.isya}`,
    });
  } catch (error) {
    console.error(`[SHOLAT] Gagal mengambil jadwal: ${error?.message || error}`);
    await sock.sendMessage(chatJid, { text: "Gagal mengambil jadwal sholat. Coba lagi nanti." });
  }
  return true;
}

module.exports = {
  handleQuranCommand,
  handleSholatCommand,
};
