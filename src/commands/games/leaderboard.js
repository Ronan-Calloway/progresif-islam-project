/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const store = require("../../core/store.js");
const { jidFromNumber, numberFromJid } = require("../../core/whatsapp.js");

async function handleScoreCommand(sock, groupJid, senderJid) {
  if (!senderJid) return;
  const number = numberFromJid(senderJid);
  await sock.sendMessage(groupJid, {
    text: `🏅 Skor kamu di grup ini: *${store.getGroupScore(groupJid, number)}* poin.`,
    mentions: [senderJid],
  });
}

async function handleLeaderboardCommand(sock, groupJid) {
  const leaders = store.getGroupLeaderboard(groupJid, 5);
  const board = leaders.length
    ? leaders.map((entry, index) => `${index + 1}. @${entry.number} — ${entry.score} poin`).join("\n")
    : "Belum ada skor. Mulai permainan untuk mengumpulkan poin!";
  await sock.sendMessage(groupJid, {
    text: `🏆 *Top skor grup*\n${board}`,
    mentions: leaders.map((entry) => jidFromNumber(entry.number)),
  });
}

async function handleProfileCommand(sock, groupJid, senderJid) {
  if (!senderJid) return;
  const number = numberFromJid(senderJid);
  const score = store.getGroupScore(groupJid, number);
  const standing = store.getGroupRank(groupJid, number);
  await sock.sendMessage(groupJid, {
    text: `👤 Profil permainan @${number}\nPoin: *${score}*${standing ? `\nPeringkat: *#${standing.rank}* dari ${standing.totalMembers} anggota` : "\nBelum punya peringkat; ikuti permainan untuk mulai mengumpulkan poin."}`,
    mentions: [senderJid],
  });
}

module.exports = {
  handleLeaderboardCommand,
  handleProfileCommand,
  handleScoreCommand,
};

