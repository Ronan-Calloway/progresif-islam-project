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
const { chunkJournalResults, searchJournalArticles } = require("../../services/journal.js");

async function handleJournalSearch(sock, group, senderJid, text) {
  const groupJid = group.jid;
  const query = text.replace(/^\.jurnal\b/i, "").trim();
  if (!cfg.JOURNAL_SEARCH_ENABLED) {
    await sock.sendMessage(groupJid, { text: "Pencarian jurnal sedang dinonaktifkan." });
    return;
  }
  if (!query || query.length > cfg.JOURNAL_SEARCH_MAX_QUERY_LENGTH) {
    await sock.sendMessage(groupJid, {
      text: `.jurnal <topik atau kata kunci> (maksimal ${cfg.JOURNAL_SEARCH_MAX_QUERY_LENGTH} karakter)`,
    });
    return;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Pencarian jurnal diminta di grup "${group.name}"; query tidak diteruskan dan tidak ada API eksternal dipanggil.`);
    return;
  }
  if (!senderJid) return;

  const number = numberFromJid(senderJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(groupJid, number, "jurnal");
  const cooldownLeft = cfg.JOURNAL_SEARCH_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(groupJid, {
      text: `Pencarian jurnal bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return;
  }

  store.markGroupMemberCommandUsed(groupJid, number, "jurnal", Date.now());
  try {
    const results = await searchJournalArticles(query);
    if (!results.length) {
      await sock.sendMessage(groupJid, { text: "Tidak menemukan artikel jurnal yang cocok. Coba kata kunci lain." });
      return;
    }
    const chunks = chunkJournalResults(
      results.map((result, index) => ({ ...result, index: index + 1 }))
    );
    for (let index = 0; index < chunks.length; index += 1) {
      await sock.sendMessage(groupJid, {
        text: `📚 *Hasil pencarian jurnal (${index + 1}/${chunks.length})*\n${chunks[index]}`,
      });
    }
  } catch (error) {
    console.error(`[JURNAL] Pencarian gagal (${error?.message || "kesalahan tidak diketahui"}).`);
    await sock.sendMessage(groupJid, { text: "Pencarian jurnal sedang bermasalah. Coba lagi nanti." });
  }
}

module.exports = {
  handleJournalSearch,
};

