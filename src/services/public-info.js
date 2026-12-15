/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

async function fetchLatestEarthquake(fetchImpl = globalThis.fetch) {
  const res = await fetchImpl("https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json", {
    headers: { Accept: "application/json", "User-Agent": "epistemeus-wa-verifikator" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`BMKG HTTP ${res.status}`);
  const data = await res.json();
  const g = data?.Infogempa?.gempa;
  if (!g) throw new Error("Data gempa BMKG tidak tersedia.");
  return {
    tanggal: g.Tanggal,
    jam: g.Jam,
    magnitude: g.Magnitude,
    kedalaman: g.Kedalaman,
    wilayah: g.Wilayah,
    potensi: g.Potensi,
    dirasakan: g.Dirasakan || "-",
    lintang: g.Lintang,
    bujur: g.Bujur,
    shakemapUrl: g.Shakemap ? `https://data.bmkg.go.id/DataMKG/TEWS/${g.Shakemap}` : null,
  };
}

async function searchLyrics(query, fetchImpl = globalThis.fetch) {
  const clean = String(query || "").trim();
  if (!clean) throw new Error("Judul lagu tidak boleh kosong.");
  const url = `https://lrclib.net/api/search?q=${encodeURIComponent(clean)}`;
  const res = await fetchImpl(url, {
    headers: { Accept: "application/json", "User-Agent": "epistemeus-wa-verifikator" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`LRCLib HTTP ${res.status}`);
  const items = await res.json();
  if (!Array.isArray(items) || items.length === 0) return null;
  const hit = items.find((item) => item.plainLyrics) || items[0];
  return {
    title: hit.trackName || hit.name || clean,
    artist: hit.artistName || "-",
    album: hit.albumName || "-",
    lyrics: (hit.plainLyrics || "").trim(),
  };
}

async function fetchCryptoPrice(query, fetchImpl = globalThis.fetch) {
  const clean = String(query || "").trim().toLowerCase();
  if (!clean) throw new Error("Masukkan simbol/nama koin, contoh: btc atau ethereum.");

  const aliasMap = {
    btc: "bitcoin",
    eth: "ethereum",
    sol: "solana",
    bnb: "binancecoin",
    usdt: "tether",
    xrp: "ripple",
    ada: "cardano",
    doge: "dogecoin",
    ton: "the-open-network",
  };
  let coinId = aliasMap[clean] || clean;
  let coinName = coinId;
  let symbol = clean.toUpperCase();

  if (!aliasMap[clean]) {
    const searchRes = await fetchImpl(
      `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(clean)}`,
      { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) }
    );
    if (searchRes.ok) {
      const searchJson = await searchRes.json();
      const first = searchJson?.coins?.[0];
      if (first?.id) {
        coinId = first.id;
        coinName = first.name || coinId;
        symbol = first.symbol || symbol;
      }
    }
  }

  const priceRes = await fetchImpl(
    `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(coinId)}&vs_currencies=idr,usd&include_24hr_change=true`,
    { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) }
  );
  if (!priceRes.ok) throw new Error(`CoinGecko HTTP ${priceRes.status}`);
  const priceData = await priceRes.json();
  const entry = priceData?.[coinId];
  if (!entry) return null;
  return {
    id: coinId,
    name: coinName,
    symbol,
    idr: entry.idr,
    usd: entry.usd,
    change24h: entry.usd_24h_change,
  };
}

async function fetchGithubUser(username, fetchImpl = globalThis.fetch) {
  const clean = String(username || "").trim().replace(/^@/, "");
  if (!/^[a-z0-9-]{1,39}$/i.test(clean)) throw new Error("Username GitHub tidak valid.");
  const res = await fetchImpl(`https://api.github.com/users/${encodeURIComponent(clean)}`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "epistemeus-wa-verifikator" },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
  return res.json();
}

async function fetchNpmPackage(pkgName, fetchImpl = globalThis.fetch) {
  const clean = String(pkgName || "").trim();
  if (!clean || /\s/.test(clean)) throw new Error("Nama paket npm tidak valid.");
  const res = await fetchImpl(`https://registry.npmjs.org/${encodeURIComponent(clean)}/latest`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`npm HTTP ${res.status}`);
  return res.json();
}

async function searchJikan(type, query, fetchImpl = globalThis.fetch) {
  const clean = String(query || "").trim();
  if (!clean) throw new Error("Judul tidak boleh kosong.");
  const endpoint = type === "manga" ? "manga" : "anime";
  const res = await fetchImpl(
    `https://api.jikan.moe/v4/${endpoint}?q=${encodeURIComponent(clean)}&limit=1`,
    { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000) }
  );
  if (!res.ok) throw new Error(`Jikan HTTP ${res.status}`);
  const json = await res.json();
  return json?.data?.[0] || null;
}

function formatHijriDate(dateInput = "") {
  let target = new Date();
  if (String(dateInput || "").trim()) {
    const parsed = new Date(dateInput.trim());
    if (Number.isNaN(parsed.getTime())) throw new Error("Format tanggal tidak valid. Contoh: .hijriah 2026-12-15");
    target = parsed;
  }
  const hijri = new Intl.DateTimeFormat("id-ID-u-ca-islamic-umalqura", {
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
  }).format(target);
  const gregorian = new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(target);
  return { hijri, gregorian };
}

module.exports = {
  fetchCryptoPrice,
  fetchGithubUser,
  fetchLatestEarthquake,
  fetchNpmPackage,
  formatHijriDate,
  searchJikan,
  searchLyrics,
};
