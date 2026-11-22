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
const state = require("../../core/state.js");
const { ownerTargetJid } = require("../../core/whatsapp.js");

async function handleBroadcastCommand(sock, arg) {
  if (!arg) {
    await sock.sendMessage(ownerTargetJid(), { text: "Format: .broadcast <pesan>" });
    return;
  }
  if (arg.length > 3500) {
    await sock.sendMessage(ownerTargetJid(), { text: "Pesan broadcast maksimal 3.500 karakter." });
    return;
  }
  if (state.broadcastInFlight) {
    await sock.sendMessage(ownerTargetJid(), { text: "Broadcast lain sedang berjalan. Coba lagi setelah selesai." });
    return;
  }

  const groups = store.listGroups();
  if (!groups.length) {
    await sock.sendMessage(ownerTargetJid(), { text: "Belum ada grup terdaftar untuk menerima broadcast." });
    return;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Broadcast diminta untuk ${groups.length} grup; pesan tidak dikirim.`);
    await sock.sendMessage(ownerTargetJid(), {
      text: `Mode simulasi aktif. Broadcast tidak dikirim ke ${groups.length} grup.`,
    });
    return;
  }

  state.broadcastInFlight = true;
  const failures = [];
  let sent = 0;
  try {
    for (const [index, group] of groups.entries()) {
      try {
        await sock.sendMessage(group.jid, { text: arg });
        sent += 1;
      } catch (error) {
        console.error(`[BROADCAST] Gagal mengirim ke "${group.name}" (${group.jid}): ${error?.message || error}`);
        failures.push(group.name || group.jid);
      }
      if (index < groups.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  } finally {
    state.broadcastInFlight = false;
  }

  const failureList = failures.length ? `\nGagal: ${failures.join(", ")}` : "";
  await sock.sendMessage(ownerTargetJid(), {
    text: `Broadcast selesai. Berhasil: ${sent}/${groups.length} grup.${failureList}`,
  });
}

module.exports = {
  handleBroadcastCommand,
};

