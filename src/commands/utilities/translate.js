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

async function handleTranslateCommand(sock, chatJid, senderJid, text) {
  const match = text.match(/^\.translate\s+([a-z]{2,3}(?:-[a-z0-9]{2,8})?)\s+([\s\S]+)$/i);
  if (!match) {
    await sock.sendMessage(chatJid, { text: "Format: .translate <kode-bahasa> <teks>\nContoh: .translate en Selamat pagi." });
    return;
  }
  const [, targetLanguage, sourceText] = match;
  if (sourceText.length > cfg.TRANSLATE_MAX_CHARS) {
    await sock.sendMessage(chatJid, {
      text: `Teks terlalu panjang. Batas terjemahan ${cfg.TRANSLATE_MAX_CHARS} karakter.`,
    });
    return;
  }
  if (!senderJid) {
    await sock.sendMessage(chatJid, { text: "Nomor pengirim tidak dapat dikenali untuk command terjemahan ini." });
    return;
  }

  const number = numberFromJid(senderJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "translate");
  const cooldownLeft = cfg.TRANSLATE_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Terjemahan bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Command .translate di ${chatJid}; teks tidak dikirim ke layanan terjemahan.`);
    return;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "translate", Date.now());
  try {
    const url = new URL(cfg.TRANSLATE_API_URL);
    url.searchParams.set("q", sourceText);
    url.searchParams.set("langpair", `autodetect|${targetLanguage}`);
    const response = await fetch(url, { signal: AbortSignal.timeout(cfg.TRANSLATE_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`layanan terjemahan merespons HTTP ${response.status}`);
    const data = await response.json();
    const translatedText = data?.responseData?.translatedText;
    if (data?.responseStatus >= 400 || typeof translatedText !== "string" || !translatedText.trim()) {
      throw new Error(data?.responseDetails || "layanan tidak memberikan hasil terjemahan");
    }
    await sock.sendMessage(chatJid, {
      text: `🌐 *Terjemahan (${targetLanguage.toLowerCase()}):*\n${translatedText}`,
    });
  } catch (error) {
    console.error(`[TRANSLATE] Gagal menerjemahkan: ${error?.message || error}`);
    await sock.sendMessage(chatJid, {
      text: "Terjemahan gagal. Layanan mungkin sedang tidak tersedia; coba lagi nanti.",
    });
  }
}

module.exports = {
  handleTranslateCommand,
};

