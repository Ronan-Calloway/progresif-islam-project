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
const { pickRandom } = require("../../core/text.js");
const { ASMAUL_HUSNA, DOA_HARIAN } = require("../../services/islamic-data.js");
const {
  fetchCryptoPrice,
  fetchGithubUser,
  fetchLatestEarthquake,
  fetchNpmPackage,
  formatHijriDate,
  searchJikan,
  searchLyrics,
} = require("../../services/public-info.js");

const PUBLIC_INFO_COMMANDS = new Set([
  "gempa",
  "lirik",
  "kripto",
  "crypto",
  "github",
  "npm",
  "anime",
  "manga",
  "asmaulhusna",
  "doa",
  "hijriah",
]);

async function handlePublicInfoCommand(sock, chatJid, text, deps = {}) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!PUBLIC_INFO_COMMANDS.has(cmd)) return false;

  if (cmd === "hijriah") {
    try {
      const { hijri, gregorian } = formatHijriDate(arg);
      await sock.sendMessage(chatJid, {
        text: `🌙 *Kalender Hijriah*\n• Masehi: ${gregorian}\n• Hijriah: *${hijri}*`,
      });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: error.message });
    }
    return true;
  }

  if (cmd === "asmaulhusna") {
    if (!arg) {
      const preview = ASMAUL_HUSNA.slice(0, 10)
        .map(([n, lat, ar, meaning]) => `${n}. *${lat}* (${ar}) — ${meaning}`)
        .join("\n");
      await sock.sendMessage(chatJid, {
        text: `📿 *Asmaul Husna (1-10 dari 99)*\n${preview}\n\n_Ketik .asmaulhusna <nomor 1-99> atau .asmaulhusna <kata>_`,
      });
      return true;
    }
    const num = Number(arg);
    if (Number.isInteger(num) && num >= 1 && num <= 99) {
      const [n, lat, ar, meaning] = ASMAUL_HUSNA[num - 1];
      await sock.sendMessage(chatJid, { text: `📿 *#${n} ${lat}* (${ar})\nArti: *${meaning}*` });
      return true;
    }
    const q = arg.toLowerCase();
    const matches = ASMAUL_HUSNA.filter(
      ([, lat, , meaning]) => lat.toLowerCase().includes(q) || meaning.toLowerCase().includes(q)
    ).slice(0, 10);
    if (matches.length === 0) {
      await sock.sendMessage(chatJid, { text: `Tidak ditemukan Asmaul Husna untuk "${arg}".` });
      return true;
    }
    await sock.sendMessage(chatJid, {
      text: matches.map(([n, lat, ar, m]) => `${n}. *${lat}* (${ar}) — ${m}`).join("\n"),
    });
    return true;
  }

  if (cmd === "doa") {
    let doa = null;
    if (!arg) {
      doa = pickRandom(DOA_HARIAN);
    } else {
      const q = arg.toLowerCase();
      doa = DOA_HARIAN.find(
        (d) => d.title.toLowerCase().includes(q) || d.meaning.toLowerCase().includes(q)
      );
    }
    if (!doa) {
      const list = DOA_HARIAN.map((d) => `• ${d.title}`).join("\n");
      await sock.sendMessage(chatJid, { text: `Doa "${arg}" tidak ditemukan. Daftar tersedia:\n${list}` });
      return true;
    }
    await sock.sendMessage(chatJid, {
      text: `🤲 *${doa.title}*\n\n${doa.arabic}\n\n_${doa.latin}_\n\nArtinya: "${doa.meaning}"`,
    });
    return true;
  }

  if (cfg.DRY_RUN) return true;

  if (cmd === "gempa") {
    try {
      const g = await fetchLatestEarthquake(deps.fetchImpl);
      await sock.sendMessage(chatJid, {
        text:
          `🌋 *Info Gempa BMKG Terkini*\n` +
          `• Waktu: ${g.tanggal}, ${g.jam}\n` +
          `• Magnitudo: *${g.magnitude}* | Kedalaman: ${g.kedalaman}\n` +
          `• Lokasi: ${g.lintang}, ${g.bujur}\n` +
          `• Wilayah: ${g.wilayah}\n` +
          `• Potensi: ${g.potensi}\n` +
          `• Dirasakan: ${g.dirasakan}`,
      });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `Gagal mengambil data BMKG: ${error.message}` });
    }
    return true;
  }

  if (cmd === "lirik") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .lirik <judul lagu / artis>" });
      return true;
    }
    try {
      const hit = await searchLyrics(arg, deps.fetchImpl);
      if (!hit || !hit.lyrics) {
        await sock.sendMessage(chatJid, { text: `Lirik untuk "${arg}" tidak ditemukan.` });
        return true;
      }
      const trimmedLyrics = hit.lyrics.length > 2800 ? `${hit.lyrics.slice(0, 2800)}\n...` : hit.lyrics;
      await sock.sendMessage(chatJid, {
        text: `🎵 *${hit.title}* — ${hit.artist}\n\n${trimmedLyrics}`,
      });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `Gagal mencari lirik: ${error.message}` });
    }
    return true;
  }

  if (cmd === "kripto" || cmd === "crypto") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .kripto <simbol/nama koin> (contoh: .kripto btc)" });
      return true;
    }
    try {
      const info = await fetchCryptoPrice(arg, deps.fetchImpl);
      if (!info) {
        await sock.sendMessage(chatJid, { text: `Aset kripto "${arg}" tidak ditemukan.` });
        return true;
      }
      const idrFormatted = Number(info.idr || 0).toLocaleString("id-ID");
      const usdFormatted = Number(info.usd || 0).toLocaleString("en-US", { maximumFractionDigits: 6 });
      const chg = Number.isFinite(info.change24h) ? `${info.change24h >= 0 ? "+" : ""}${info.change24h.toFixed(2)}%` : "-";
      await sock.sendMessage(chatJid, {
        text: `🪙 *${info.name} (${info.symbol})*\n• IDR: Rp${idrFormatted}\n• USD: $${usdFormatted}\n• Perubahan 24j: *${chg}*`,
      });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `Gagal cek harga kripto: ${error.message}` });
    }
    return true;
  }

  if (cmd === "github") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .github <username>" });
      return true;
    }
    try {
      const u = await fetchGithubUser(arg, deps.fetchImpl);
      if (!u) {
        await sock.sendMessage(chatJid, { text: `Pengguna GitHub "${arg}" tidak ditemukan.` });
        return true;
      }
      await sock.sendMessage(chatJid, {
        text:
          `🐙 *GitHub: ${u.login}*${u.name ? ` (${u.name})` : ""}\n` +
          `${u.bio ? `_${u.bio}_\n` : ""}` +
          `• Repo Publik: *${u.public_repos}* | Followers: *${u.followers}* | Following: *${u.following}*\n` +
          `• URL: ${u.html_url}`,
      });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `Gagal membaca GitHub: ${error.message}` });
    }
    return true;
  }

  if (cmd === "npm") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .npm <nama-paket>" });
      return true;
    }
    try {
      const pkg = await fetchNpmPackage(arg, deps.fetchImpl);
      if (!pkg) {
        await sock.sendMessage(chatJid, { text: `Paket npm "${arg}" tidak ditemukan.` });
        return true;
      }
      await sock.sendMessage(chatJid, {
        text:
          `📦 *npm: ${pkg.name}@${pkg.version}*\n` +
          `${pkg.description ? `${pkg.description}\n` : ""}` +
          `• Lisensi: ${pkg.license || "-"}\n` +
          `• URL: https://www.npmjs.com/package/${pkg.name}`,
      });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `Gagal membaca npm: ${error.message}` });
    }
    return true;
  }

  if (cmd === "anime" || cmd === "manga") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: `Format: .${cmd} <judul>` });
      return true;
    }
    try {
      const item = await searchJikan(cmd, arg, deps.fetchImpl);
      if (!item) {
        await sock.sendMessage(chatJid, { text: `Judul "${arg}" tidak ditemukan.` });
        return true;
      }
      const synopsis = (item.synopsis || "").replace(/\s+/g, " ").trim();
      const shortSyn = synopsis.length > 350 ? `${synopsis.slice(0, 350)}...` : synopsis;
      const metaLine =
        cmd === "anime"
          ? `• Episode: ${item.episodes || "?"} | Skor: ${item.score || "-"} | Status: ${item.status || "-"}`
          : `• Chapter: ${item.chapters || "?"} | Skor: ${item.score || "-"} | Status: ${item.status || "-"}`;
      await sock.sendMessage(chatJid, {
        text: `🎬 *${item.title}*\n${metaLine}\n${shortSyn ? `\n${shortSyn}\n` : ""}\n🔗 ${item.url}`,
      });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `Gagal mencari ${cmd}: ${error.message}` });
    }
    return true;
  }

  return false;
}

module.exports = {
  PUBLIC_INFO_COMMANDS,
  handlePublicInfoCommand,
};
