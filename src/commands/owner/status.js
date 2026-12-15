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
const { ownerTargetJid } = require("../../core/whatsapp.js");

async function handleStatusCommand(sock) {
  const sessions = store.getAllSessions();
  const activeCount = sessions.filter((session) =>
    ["menunggu_mulai", "tanya_open", "tanya_kuis"].includes(session.status)
  ).length;
  const reviewCount = sessions.filter((session) => session.status === "menunggu_review").length;
  const status =
    `📊 *Status bot*\n` +
    `Mode: ${cfg.DRY_RUN ? "SIMULASI (tidak ada aksi WhatsApp)" : "LIVE"}\n` +
    `Pemantauan permintaan join: ${store.isMonitoringPaused() ? "DIJEDA" : "aktif"}\n` +
    `Grup terdaftar: ${store.listGroups().length}\n` +
    `Sesi verifikasi aktif: ${activeCount}\n` +
    `Menunggu review owner: ${reviewCount}\n` +
    `Nomor dalam antrean: ${store.listQueuedNumbers().length}`;
  console.log(`[STATUS OWNER]\n${status}`);
  await sock.sendMessage(ownerTargetJid(), { text: status });
}

async function handleMonitoringToggle(sock, pause) {
  store.setMonitoringPaused(pause);
  const response = pause
    ? "⏸️ Pemantauan permintaan join dijeda. Sesi berjalan tetap bisa menerima jawaban; permintaan baru akan menunggu."
    : "▶️ Pemantauan permintaan join dilanjutkan.";
  console.log(`[POLL] Owner ${pause ? "menjeda" : "melanjutkan"} pemantauan.`);
  await sock.sendMessage(ownerTargetJid(), { text: response });
}

async function handleBanListCommand(sock, arg, replyJid = ownerTargetJid()) {
  const groups = store.listGroups();
  const index = Number(arg);
  if (!index || index < 1 || index > groups.length) {
    await sock.sendMessage(replyJid, { text: "Format: .banlist <nomor .listgroup>" });
    return;
  }
  const group = groups[index - 1];
  const bans = store.getGroupBans(group.jid);
  const listing = bans.length
    ? bans.map((entry, position) => `${position + 1}. ${entry.number}${entry.reason ? ` — ${entry.reason}` : ""}`).join("\n")
    : "Belum ada anggota yang diban di grup ini.";
  const response = `🚫 *Daftar ban: ${group.name}*\n${listing}`;
  console.log(`[BANLIST OWNER]\n${response}`);
  await sock.sendMessage(replyJid, { text: response });
}

module.exports = {
  handleBanListCommand,
  handleMonitoringToggle,
  handleStatusCommand,
};

