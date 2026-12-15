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
const {
  convertCurrency,
  expandShortUrl,
  fetchWeatherForecast,
  parseCurrencyArgs,
} = require("../../services/info-tools.js");

function formatCurrencyValue(value, currency) {
  const digits = currency === "IDR" || currency === "JPY" ? 0 : 2;
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

async function handleWeatherCommand(sock, chatJid, senderJid, text, deps = {}) {
  const city = text.replace(/^\.cuaca\b/i, "").trim();
  if (!city) {
    await sock.sendMessage(chatJid, { text: "Format: .cuaca <nama kota>\nContoh: .cuaca Yogyakarta" });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .cuaca diminta di ${chatJid}.`);
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "cuaca");
  const cooldownLeft = cfg.REFERENCE_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Info cuaca bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "cuaca", Date.now());
  try {
    const wx = await fetchWeatherForecast(city, cfg.WEATHER_TIMEOUT_MS, deps.fetchImpl);
    if (!wx) {
      await sock.sendMessage(chatJid, { text: `Lokasi "${city}" tidak ditemukan.` });
      return true;
    }
    const locationTitle = [wx.name, wx.admin1, wx.country].filter(Boolean).join(", ");
    const rangeLine = wx.minTemp !== null && wx.maxTemp !== null
      ? `\n├─ Suhu harian : ${wx.minTemp}°C – ${wx.maxTemp}°C`
      : "";
    const rainLine = wx.rainChance !== null
      ? `\n├─ Peluang hujan : ${wx.rainChance}%`
      : "";
    await sock.sendMessage(chatJid, {
      text:
        `🌤️ *Cuaca — ${locationTitle}*\n` +
        `┌─ Kondisi     : ${wx.condition}\n` +
        `├─ Suhu        : ${wx.temperature}°C (terasa ${wx.feelsLike}°C)${rangeLine}\n` +
        `├─ Kelembapan  : ${wx.humidity}%${rainLine}\n` +
        `└─ Angin       : ${wx.windSpeed} km/jam`,
    });
  } catch (error) {
    await sock.sendMessage(chatJid, { text: `Gagal mengambil data cuaca: ${error?.message || "layanan tidak tersedia"}` });
  }
  return true;
}

async function handleCurrencyCommand(sock, chatJid, senderJid, text, deps = {}) {
  const rawArgs = text.replace(/^\.kurs\b/i, "").trim();
  const parsed = parseCurrencyArgs(rawArgs);
  if (!parsed) {
    await sock.sendMessage(chatJid, {
      text: "Format: .kurs <jumlah> <asal> <tujuan>\nContoh: .kurs 100 usd idr atau .kurs usd idr",
    });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .kurs diminta di ${chatJid}.`);
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "kurs");
  const cooldownLeft = cfg.REFERENCE_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Konversi kurs bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "kurs", Date.now());
  try {
    const res = await convertCurrency(
      parsed.amount,
      parsed.from,
      parsed.to,
      cfg.CURRENCY_TIMEOUT_MS,
      deps.fetchImpl
    );
    await sock.sendMessage(chatJid, {
      text:
        `💱 *Konversi Kurs*\n` +
        `${formatCurrencyValue(res.amount, res.from)} *${res.from}* = *${formatCurrencyValue(res.result, res.to)} ${res.to}*\n` +
        `Kurs 1 ${res.from} = ${res.rate.toFixed(4)} ${res.to}\n` +
        `_Pembaruan: ${res.updatedAt}_`,
    });
  } catch (error) {
    await sock.sendMessage(chatJid, { text: `Konversi kurs gagal: ${error?.message || "layanan tidak tersedia"}` });
  }
  return true;
}

async function handleExpandUrlCommand(sock, chatJid, senderJid, text, deps = {}) {
  const urlArg = text.replace(/^\.(expand|ceklink)\b/i, "").trim().split(/\s+/)[0];
  if (!urlArg) {
    await sock.sendMessage(chatJid, { text: "Format: .expand <url pendek>\nContoh: .expand https://bit.ly/xxxx" });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .expand diminta di ${chatJid}.`);
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "expand");
  const cooldownLeft = cfg.REFERENCE_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Pemeriksaan link bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "expand", Date.now());
  try {
    const result = await expandShortUrl(urlArg, cfg.EXPAND_TIMEOUT_MS, deps.fetchImpl);
    await sock.sendMessage(chatJid, {
      text:
        `🔎 *Hasil Cek Tautan*\n` +
        `┌─ Asal    : ${result.originalUrl}\n` +
        `├─ Tujuan  : ${result.finalUrl}\n` +
        `├─ Domain  : ${result.finalHost}\n` +
        `└─ Redirect: ${result.redirectCount} kali`,
    });
  } catch (error) {
    await sock.sendMessage(chatJid, { text: `Gagal memeriksa tautan: ${error?.message || "URL tidak valid"}` });
  }
  return true;
}

module.exports = {
  handleCurrencyCommand,
  handleExpandUrlCommand,
  handleWeatherCommand,
};
