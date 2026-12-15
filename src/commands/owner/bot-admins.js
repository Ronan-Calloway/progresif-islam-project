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
const {
  isConfiguredOwnerJid,
  jidFromNumber,
  numberFromJid,
  ownerTargetJid,
  sendInteractiveButtons,
} = require("../../core/whatsapp.js");

const ADMIN_MENU_TEXT =
  "✦ 〔 MENU ADMIN BOT 〕\n" +
  "┌─ 🗂️ Kelola Grup (DM Bot)\n" +
  "│  ├─ .addgroup <link>\n" +
  "│  ├─ .delgroup <nomor>\n" +
  "│  ├─ .listgroup\n" +
  "│  ├─ .testgroup <nomor>\n" +
  "│  └─ .banlist <nomor>\n" +
  "├─ 🔐 Verifikasi Calon Anggota (DM Bot)\n" +
  "│  ├─ .pending\n" +
  "│  ├─ .review <id> / .cancel <id>\n" +
  "│  └─ .approve <id> / .reject <id>\n" +
  "└─ 🛡️ Moderasi & Catatan (Di Grup)\n" +
  "   ├─ .warn / .warnings / .kick / .ban / .unban\n" +
  "   ├─ .tutupoll\n" +
  "   └─ .addnote / .delnote\n\n" +
  "_Catatan: Akses Admin Bot hanya untuk pengelolaan grup & moderasi (perintah Owner seperti .broadcast, .ollama, .pause/.resume, dan kelola admin tetap khusus Owner)._";

async function handleAdminRegistration(sock, senderJid, senderNumber, text) {
  const number = senderNumber || numberFromJid(senderJid);
  if (!number) return true;

  if (isConfiguredOwnerJid(senderJid, jidFromNumber(number))) {
    await sock.sendMessage(senderJid, {
      text: "Kamu adalah Owner utama bot (akses penuh sudah aktif).",
    });
    return true;
  }

  if (store.isBotAdmin(number)) {
    await sendInteractiveButtons(sock, senderJid, {
      title: "Status Admin Bot",
      body: "Nomor kamu sudah terdaftar sebagai Admin Bot.",
      footer: "Akses terbatas pada pengelolaan grup & moderasi.",
      buttons: [{ text: "📋 Lihat Menu Admin", id: ".adminmenu" }],
    });
    return true;
  }

  const existing = store.getPendingAdminRequestByNumber(number);
  if (existing) {
    await sock.sendMessage(senderJid, {
      text: `Pendaftaran Admin Bot kamu (#${existing.id}) masih menunggu persetujuan Owner.`,
    });
    return true;
  }

  const reason = text.replace(/^\.(daftaradmin|registeradmin)\b/i, "").trim().slice(0, 300) || "Tidak disebutkan";
  const id = store.nextAdminRequestId();
  const request = {
    id,
    number,
    jid: senderJid,
    reason,
    status: "pending",
    createdAt: Date.now(),
  };
  store.setAdminRequest(id, request);

  await sendInteractiveButtons(sock, ownerTargetJid(), {
    title: "Pendaftaran Admin Bot Baru",
    body:
      `ID Pengajuan: #${id}\n` +
      `Nomor: wa.me/${number}\n` +
      `Alasan: ${reason}\n\n` +
      `Admin Bot hanya dapat mengelola grup, verifikasi, & moderasi (tidak melebihi hak Owner).`,
    footer: `Balas cepat atau ketik .approveadmin ${id} / .rejectadmin ${id}`,
    buttons: [
      { text: "✅ Terima Admin", id: `.approveadmin ${id}` },
      { text: "❌ Tolak Admin", id: `.rejectadmin ${id}` },
    ],
  });

  await sock.sendMessage(senderJid, {
    text:
      `📝 Pengajuan pendaftaran Admin Bot (#${id}) berhasil dikirim ke Owner.\n` +
      `Tunggu konfirmasi persetujuan dari Owner ya.`,
  });
  return true;
}

async function handleApproveAdmin(sock, arg, replyJid = ownerTargetJid()) {
  const id = Number(arg);
  if (!Number.isInteger(id) || id <= 0) {
    await sock.sendMessage(replyJid, { text: "Format: .approveadmin <id>" });
    return true;
  }
  const req = store.getAdminRequest(id);
  if (!req || req.status !== "pending") {
    await sock.sendMessage(replyJid, { text: `Pengajuan admin #${id} tidak ditemukan atau sudah diproses.` });
    return true;
  }
  if (req.number === String(cfg.OWNER_NUMBER)) {
    await sock.sendMessage(replyJid, { text: "Nomor tersebut adalah Owner bot." });
    return true;
  }

  req.status = "approved";
  req.decidedAt = Date.now();
  store.setAdminRequest(id, req);
  store.addBotAdmin(req.number, {
    number: req.number,
    jid: req.jid || jidFromNumber(req.number),
    addedBy: cfg.OWNER_NUMBER,
    addedAt: Date.now(),
    note: req.reason || "",
  });

  await sock.sendMessage(replyJid, {
    text: `✅ Pengajuan #${id} (${req.number}) disetujui sebagai Admin Bot.`,
  });
  await sendInteractiveButtons(sock, req.jid || jidFromNumber(req.number), {
    title: "Pendaftaran Admin Disetujui",
    body:
      "Selamat! Kamu resmi menjadi Admin Bot.\n" +
      "Akses kamu mencakup pengelolaan grup, verifikasi anggota, dan moderasi.",
    footer: "Ketik .adminmenu untuk melihat daftar perintah admin.",
    buttons: [{ text: "📋 Menu Admin", id: ".adminmenu" }],
  });
  return true;
}

async function handleRejectAdmin(sock, arg, replyJid = ownerTargetJid()) {
  const id = Number(arg);
  if (!Number.isInteger(id) || id <= 0) {
    await sock.sendMessage(replyJid, { text: "Format: .rejectadmin <id>" });
    return true;
  }
  const req = store.getAdminRequest(id);
  if (!req || req.status !== "pending") {
    await sock.sendMessage(replyJid, { text: `Pengajuan admin #${id} tidak ditemukan atau sudah diproses.` });
    return true;
  }

  req.status = "rejected";
  req.decidedAt = Date.now();
  store.setAdminRequest(id, req);

  await sock.sendMessage(replyJid, {
    text: `❌ Pengajuan admin #${id} (${req.number}) ditolak.`,
  });
  await sock.sendMessage(req.jid || jidFromNumber(req.number), {
    text: "Mohon maaf, pengajuan pendaftaran Admin Bot kamu belum disetujui oleh Owner.",
  });
  return true;
}

async function handleDeleteAdmin(sock, arg, replyJid = ownerTargetJid()) {
  const targetNum = String(arg || "").replace(/\D/g, "");
  if (!targetNum) {
    await sock.sendMessage(replyJid, { text: "Format: .deladmin <nomor>" });
    return true;
  }
  if (targetNum === String(cfg.OWNER_NUMBER)) {
    await sock.sendMessage(replyJid, { text: "Owner utama tidak dapat dihapus." });
    return true;
  }

  const existing = store.getBotAdmin(targetNum);
  const removed = store.removeBotAdmin(targetNum);
  if (!removed) {
    await sock.sendMessage(replyJid, { text: `Nomor ${targetNum} tidak terdaftar sebagai Admin Bot.` });
    return true;
  }
  await sock.sendMessage(replyJid, { text: `🗑️ Akses Admin Bot untuk ${targetNum} telah dicabut.` });
  await sock.sendMessage(existing?.jid || jidFromNumber(targetNum), {
    text: "Informasi: akses Admin Bot kamu telah dicabut oleh Owner.",
  });
  return true;
}

async function handleListAdmins(sock, replyJid = ownerTargetJid()) {
  const admins = store.listBotAdmins();
  if (!admins.length) {
    await sock.sendMessage(replyJid, {
      text: "Belum ada Admin Bot terdaftar. Calon admin dapat mendaftar lewat DM dengan .daftaradmin [alasan].",
    });
    return true;
  }
  const lines = admins.map(
    (admin, index) => `${index + 1}. wa.me/${admin.number}${admin.note ? ` — ${admin.note}` : ""}`
  );
  await sock.sendMessage(replyJid, {
    text: `✦ 〔 DAFTAR ADMIN BOT 〕\n${lines.join("\n")}`,
  });
  return true;
}

async function handlePendingAdmins(sock, replyJid = ownerTargetJid()) {
  const pending = store.listPendingAdminRequests();
  if (!pending.length) {
    await sock.sendMessage(replyJid, { text: "Tidak ada pendaftaran Admin Bot yang menunggu persetujuan." });
    return true;
  }

  for (const req of pending.slice(0, 5)) {
    await sendInteractiveButtons(sock, replyJid, {
      title: `Pengajuan Admin #${req.id}`,
      body: `Nomor: wa.me/${req.number}\nAlasan: ${req.reason || "Tidak disebutkan"}`,
      footer: `Ketik .approveadmin ${req.id} atau .rejectadmin ${req.id}`,
      buttons: [
        { text: "✅ Terima Admin", id: `.approveadmin ${req.id}` },
        { text: "❌ Tolak Admin", id: `.rejectadmin ${req.id}` },
      ],
    });
  }
  if (pending.length > 5) {
    await sock.sendMessage(replyJid, {
      text: `Dan ${pending.length - 5} pengajuan lainnya menunggu.`,
    });
  }
  return true;
}

async function handleAdminMenuCommand(sock, replyJid) {
  await sock.sendMessage(replyJid, { text: ADMIN_MENU_TEXT });
  return true;
}

module.exports = {
  ADMIN_MENU_TEXT,
  handleAdminMenuCommand,
  handleAdminRegistration,
  handleApproveAdmin,
  handleDeleteAdmin,
  handleListAdmins,
  handlePendingAdmins,
  handleRejectAdmin,
};
