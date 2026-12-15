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
const { approveSession, rejectSession } = require("../verification/session.js");

async function handlePendingCommand(sock, replyJid = ownerTargetJid()) {
  const list = store.getSessionsByStatus("menunggu_review");
  if (list.length === 0) {
    await sock.sendMessage(replyJid, {
      text: "Tidak ada verifikasi yang menunggu review saat ini.",
    });
    return;
  }
  const teks = list
    .map(
      (s) =>
        `#${s.id} — ${s.number} -> "${s.groupName}"`
    )
    .join("\n");
  await sock.sendMessage(replyJid, {
    text: `📋 *Menunggu review:*\n${teks}`,
  });
}

async function handleReviewCommand(sock, arg, replyJid = ownerTargetJid()) {
  const id = Number(arg);
  const session = Number.isInteger(id) && id > 0 ? store.getSession(id) : null;
  if (!session) {
    await sock.sendMessage(replyJid, { text: "Sesi tidak ditemukan. Cek ID lewat .pending." });
    return;
  }
  const answers = session.answers || {};
  const excerpt = (value) => String(value || "Belum dijawab").slice(0, 700);
  const response =
    `🔎 *Review sesi #${session.id}*\n` +
    `Status: ${session.status}\nGrup: ${session.groupName}\nNomor: ${session.number}\n\n` +
    `Identitas: ${excerpt(answers.identitas)}\n` +
    `Motivasi: ${excerpt(answers.motivasi)}\n` +
    `Tujuan bergabung: ${excerpt(answers.tujuan)}`;
  console.log(`[REVIEW OWNER]\n${response}`);
  await sock.sendMessage(replyJid, { text: response });
}

async function handleCancelCommand(sock, arg, replyJid = ownerTargetJid()) {
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Tidak membatalkan sesi ${arg}; data sesi tidak diubah.`);
    return;
  }
  const id = Number(arg);
  const session = Number.isInteger(id) && id > 0 ? store.getSession(id) : null;
  if (!session) {
    await sock.sendMessage(replyJid, { text: "Sesi tidak ditemukan. Cek ID lewat .pending." });
    return;
  }
  if (store.getActiveSessionId(session.number) === session.id) {
    store.clearActiveSessionId(session.number);
  }
  store.setVerificationStatus(
    session.number,
    session.groupJid,
    "dibatalkan",
    session.id,
    session.groupName
  );
  store.deleteSession(session.id);
  store.markRequestSeen(`${session.groupJid}:${session.number}`);
  const response = `Sesi #${session.id} dihapus dari bot. Permintaan join WhatsApp tidak otomatis disetujui atau ditolak.`;
  console.log(`[SESI] Owner membatalkan sesi #${session.id}; join request tetap di WhatsApp.`);
  await sock.sendMessage(replyJid, { text: response });
}

async function handleDecisionCommand(sock, cmd, arg, replyJid = ownerTargetJid()) {
  const id = Number(arg);
  if (!id) {
    await sock.sendMessage(replyJid, {
      text: `Format: ${cmd} <id>. Cek ID lewat .pending`,
    });
    return;
  }
  const session = store.getSession(id);
  if (!session || session.status !== "menunggu_review") {
    await sock.sendMessage(replyJid, {
      text: `Tidak ada verifikasi #${id} yang sedang menunggu review.`,
    });
    return;
  }
  const ok =
    cmd === ".approve" ? await approveSession(sock, session) : await rejectSession(sock, session);
  await sock.sendMessage(replyJid, {
    text: ok
      ? `Beres, #${id} sudah di${cmd === ".approve" ? "setujui" : "tolak"}.`
      : `Gagal memproses #${id}, cek log terminal untuk detail errornya.`,
  });
}

module.exports = {
  handleCancelCommand,
  handleDecisionCommand,
  handlePendingCommand,
  handleReviewCommand,
};

