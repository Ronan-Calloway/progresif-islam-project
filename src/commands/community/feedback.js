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
const { numberFromJid, ownerTargetJid, parseModerationTarget } = require("../../core/whatsapp.js");

async function handlePrivateGroupFeedback(sock, group, senderJid, text, message) {
  if (!senderJid) return;
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Feedback grup "${group.name}" tidak diteruskan dan tidak disimpan.`);
    return;
  }
  const isSuggestion = /^\.saran\b/i.test(text);
  const command = isSuggestion ? "saran" : "lapor";
  const body = text.replace(/^\.(saran|lapor)\b/i, "").trim();
  const cooldown = cfg.GROUP_MEMBER_COMMAND_COOLDOWN_MS;
  const lastUsed = store.getGroupMemberCommandLastUsedAt(group.jid, numberFromJid(senderJid), command);
  const cooldownLeft = cooldown - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(group.jid, {
      text: `Command .${command} bisa dipakai lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return;
  }

  let details = body;
  if (!isSuggestion) {
    const targetJid = parseModerationTarget(body, message);
    if (!targetJid) {
      await sock.sendMessage(group.jid, { text: "Format laporan: .lapor @anggota [alasan]" });
      return;
    }
    details = body
      .replace(/@\d{5,20}/g, " ")
      .replace(/\+?\d{5,20}/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    details = `Target: ${numberFromJid(targetJid)}\nAlasan: ${details || "Tidak diberikan"}`;
  }
  if (!details) {
    await sock.sendMessage(group.jid, { text: isSuggestion ? "Format saran: .saran <isi saran>" : "Tambahkan alasan singkat setelah mention." });
    return;
  }

  const now = Date.now();
  store.markGroupMemberCommandUsed(group.jid, numberFromJid(senderJid), command, now);
  console.log(`[GRUP] ${command} privat diteruskan ke owner dari grup "${group.name}".`);
  await sock.sendMessage(ownerTargetJid(), {
    text: `${isSuggestion ? "💡 Saran anggota" : "🚩 Laporan anggota"}\nGrup: ${group.name}\nPengirim: ${numberFromJid(senderJid)}\n${details}`,
  });
  await sock.sendMessage(group.jid, {
    text: `${isSuggestion ? "Saran" : "Laporan"} sudah diteruskan secara privat ke owner.`,
  });
}

module.exports = {
  handlePrivateGroupFeedback,
};

