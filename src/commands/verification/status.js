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

const VERIFICATION_STATUS_LABELS = {
  menunggu_mulai: "menunggu kamu memulai verifikasi",
  sedang_verifikasi: "verifikasi sedang berlangsung",
  menunggu_review: "jawaban diterima, menunggu keputusan owner",
  diterima: "permintaan bergabung diterima",
  ditolak: "permintaan bergabung ditolak",
  kedaluwarsa: "sesi verifikasi kedaluwarsa",
  dibatalkan: "sesi verifikasi dibatalkan oleh owner",
};

async function handleVerificationStatus(sock, chatJid, number) {
  const latestByGroup = new Map(
    store.getVerificationStatuses(number).map((item) => [item.groupJid, item])
  );
  for (const session of store.getAllSessions()) {
    if (session.number !== number) continue;
    const status = ["tanya_open", "tanya_kuis"].includes(session.status)
      ? "sedang_verifikasi"
      : session.status;
    latestByGroup.set(session.groupJid, {
      groupJid: session.groupJid,
      groupName: session.groupName,
      status,
      sessionId: session.id,
      updatedAt: session.updatedAt || session.createdAt,
    });
  }
  const statuses = [...latestByGroup.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  if (!statuses.length) {
    await sock.sendMessage(chatJid, {
      text: "Belum ada status verifikasi yang tercatat untuk nomor ini.",
    });
    return;
  }

  const lines = statuses.map((item) => {
    const label = VERIFICATION_STATUS_LABELS[item.status] || "status tidak diketahui";
    const updatedAt = new Date(item.updatedAt).toLocaleString("id-ID");
    return `• *${item.groupName || item.groupJid}*: ${label} (ID #${item.sessionId})\n  Diperbarui: ${updatedAt}`;
  });
  await sock.sendMessage(chatJid, {
    text: `📋 *Status verifikasi kamu:*\n${lines.join("\n")}`,
  });
}

module.exports = {
  VERIFICATION_STATUS_LABELS,
  handleVerificationStatus,
};

