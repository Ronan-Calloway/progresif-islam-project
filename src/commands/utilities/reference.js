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
const { lookupKbbi, searchWikipedia } = require("../../services/reference.js");

async function handleWikiCommand(sock, chatJid, senderJid, text, deps = {}) {
  const query = text.replace(/^\.wiki\b/i, "").trim();
  if (!query) {
    await sock.sendMessage(chatJid, {
      text: "Format: .wiki <topik> (tambahkan prefix *en:* untuk Wikipedia Inggris, misal .wiki en:Quantum)",
    });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .wiki diminta di ${chatJid}; tidak memanggil Wikipedia.`);
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "wiki");
  const cooldownLeft = cfg.REFERENCE_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Pencarian Wikipedia bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "wiki", Date.now());
  try {
    const result = await searchWikipedia(query, cfg.REFERENCE_TIMEOUT_MS, deps.fetchImpl);
    if (!result) {
      await sock.sendMessage(chatJid, { text: `Artikel Wikipedia untuk "${query}" tidak ditemukan.` });
      return true;
    }
    const header = result.description ? `*${result.title}* _(${result.description})_` : `*${result.title}*`;
    await sock.sendMessage(chatJid, {
      text: `📖 *Wikipedia (${result.lang.toUpperCase()})*\n${header}\n\n${result.extract.slice(0, 2200)}\n\n🔗 ${result.url}`,
    });
  } catch (error) {
    console.error(`[WIKI] Gagal mencari "${query}": ${error?.message || error}`);
    await sock.sendMessage(chatJid, { text: "Gagal mengambil data Wikipedia. Coba lagi nanti." });
  }
  return true;
}

async function handleKbbiCommand(sock, chatJid, senderJid, text, deps = {}) {
  const word = text.replace(/^\.kbbi\b/i, "").trim();
  if (!word || word.length > 80) {
    await sock.sendMessage(chatJid, { text: "Format: .kbbi <kata>" });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .kbbi diminta di ${chatJid}; tidak memanggil KBBI.`);
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "kbbi");
  const cooldownLeft = cfg.REFERENCE_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Pencarian KBBI bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "kbbi", Date.now());
  try {
    const result = await lookupKbbi(word, cfg.REFERENCE_TIMEOUT_MS, deps.fetchImpl);
    if (!result) {
      await sock.sendMessage(chatJid, { text: `Entri KBBI untuk kata "${word}" tidak ditemukan.` });
      return true;
    }
    const defs = result.definitions.map((d, i) => `${i + 1}. ${d}`).join("\n");
    await sock.sendMessage(chatJid, {
      text: `📕 *${result.source}: ${result.word}*\n${defs}\n\n🔗 ${result.url}`,
    });
  } catch (error) {
    console.error(`[KBBI] Gagal mencari "${word}": ${error?.message || error}`);
    await sock.sendMessage(chatJid, { text: "Gagal mengambil data KBBI. Coba lagi nanti." });
  }
  return true;
}

module.exports = {
  handleKbbiCommand,
  handleWikiCommand,
};
