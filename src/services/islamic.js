/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const { getLocalDateKey } = require("./math-ai.js");

function parseQuranReference(input) {
  const cleaned = String(input || "").trim();
  const match = cleaned.match(/^(\d{1,3})(?:\s*[:\s]\s*(\d{1,3}))?$/);
  if (!match) return null;
  const surah = Number(match[1]);
  const ayah = match[2] ? Number(match[2]) : null;
  if (!Number.isInteger(surah) || surah < 1 || surah > 114) return null;
  if (ayah !== null && (!Number.isInteger(ayah) || ayah < 1)) return null;
  return { surah, ayah };
}

async function fetchQuranVerse(reference, timeoutMs = 10_000, fetchImpl = globalThis.fetch) {
  const parsed = parseQuranReference(reference);
  if (!parsed) {
    throw new Error("Format tidak valid. Gunakan .quran <nomor_surah>:<nomor_ayat>, contoh: .quran 2:255");
  }

  const response = await fetchImpl(`https://equran.id/api/v2/surat/${parsed.surah}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`eQuran HTTP ${response.status}`);
  const payload = await response.json();
  const surahData = payload?.data;
  if (!surahData) throw new Error("Data surah tidak ditemukan.");

  if (!parsed.ayah) {
    return {
      mode: "surah",
      nomor: surahData.nomor,
      namaLatin: surahData.namaLatin,
      nama: surahData.nama,
      arti: surahData.arti,
      jumlahAyat: surahData.jumlahAyat,
      tempatTurun: surahData.tempatTurun,
    };
  }

  const ayatObj = (surahData.ayat || []).find((a) => Number(a.nomorAyat) === parsed.ayah);
  if (!ayatObj) {
    throw new Error(`Ayat ${parsed.ayah} tidak ditemukan pada surah ${surahData.namaLatin} (total ${surahData.jumlahAyat} ayat).`);
  }

  return {
    mode: "ayah",
    surahNomor: surahData.nomor,
    namaLatin: surahData.namaLatin,
    arti: surahData.arti,
    nomorAyat: ayatObj.nomorAyat,
    teksArab: ayatObj.teksArab,
    teksLatin: ayatObj.teksLatin,
    teksIndonesia: ayatObj.teksIndonesia,
  };
}

async function fetchPrayerSchedule(cityQuery, timeoutMs = 10_000, fetchImpl = globalThis.fetch, now = new Date()) {
  const query = String(cityQuery || "").trim();
  if (!query) throw new Error("Nama kota tidak boleh kosong.");

  const searchResp = await fetchImpl(
    `https://api.myquran.com/v2/sholat/kota/cari/${encodeURIComponent(query)}`,
    {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    }
  );
  if (!searchResp.ok) throw new Error(`MyQuran HTTP ${searchResp.status}`);
  const searchData = await searchResp.json();
  const city = searchData?.data?.[0];
  if (!city?.id) return null;

  const dateKey = getLocalDateKey(now);
  const scheduleResp = await fetchImpl(
    `https://api.myquran.com/v2/sholat/jadwal/${encodeURIComponent(city.id)}/${dateKey}`,
    {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    }
  );
  if (!scheduleResp.ok) throw new Error(`MyQuran HTTP ${scheduleResp.status}`);
  const scheduleData = await scheduleResp.json();
  const jadwal = scheduleData?.data?.jadwal;
  if (!jadwal) return null;

  return {
    lokasi: scheduleData.data.lokasi || city.lokasi,
    daerah: scheduleData.data.daerah || "",
    tanggal: jadwal.tanggal || dateKey,
    jadwal: {
      imsak: jadwal.imsak,
      subuh: jadwal.subuh,
      terbit: jadwal.terbit,
      dhuha: jadwal.dhuha,
      dzuhur: jadwal.dzuhur,
      ashar: jadwal.ashar,
      maghrib: jadwal.maghrib,
      isya: jadwal.isya,
    },
  };
}

module.exports = {
  fetchPrayerSchedule,
  fetchQuranVerse,
  parseQuranReference,
};
