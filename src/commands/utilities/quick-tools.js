/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const crypto = require("crypto");
const cfg = require("../../../config.js");
const store = require("../../core/store.js");
const {
  extractSenderJids,
  isBotAdminJid,
  isConfiguredOwnerJid,
  isParticipantAdmin,
  numberFromJid,
  parseModerationTarget,
  resolveGroupParticipant,
  resolveJidAliases,
} = require("../../core/whatsapp.js");

const QUICK_COMMANDS = new Set([
  "ping",
  "getpp",
  "infogrup",
  "linkgrup",
  "revoke",
  "setname",
  "setdesc",
  "del",
  "delete",
  "remind",
]);

function parseDurationToMs(token) {
  const match = String(token || "").trim().match(/^(\d+)(s|detik|m|menit|h|j|jam|d|hari)$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (!Number.isFinite(amount) || amount <= 0) return null;
  let mult = 1000;
  if (unit === "m" || unit === "menit") mult = 60_000;
  else if (unit === "h" || unit === "j" || unit === "jam") mult = 3_600_000;
  else if (unit === "d" || unit === "hari") mult = 86_400_000;
  const total = amount * mult;
  if (total > 30 * 86_400_000) return null;
  return total;
}

async function isAuthorizedGroupAdmin(sock, groupJid, senderJid, message) {
  const rawSenderJids = extractSenderJids(senderJid, message);
  const resolved = await resolveJidAliases(sock, rawSenderJids);
  if (isConfiguredOwnerJid(...resolved)) return true;
  if (await isBotAdminJid(sock, ...resolved)) return true;
  try {
    const metadata = await sock.groupMetadata(groupJid);
    const { participant } = await resolveGroupParticipant(sock, metadata, resolved);
    return isParticipantAdmin(participant);
  } catch {
    return false;
  }
}

async function processDueReminders(sock) {
  const due = store.listDueReminders(Date.now());
  for (const reminder of due) {
    store.removeReminder(reminder.id);
    if (cfg.DRY_RUN) continue;
    try {
      await sock.sendMessage(reminder.chatJid, {
        text: `⏰ *Pengingat untuk @${reminder.senderNumber}:*\n${reminder.note}`,
        mentions: reminder.senderJid ? [reminder.senderJid] : [],
      });
    } catch (err) {
      console.error("[REMIND] Gagal mengirim pengingat:", err?.message || err);
    }
  }
}

async function handleQuickUtilityCommand(sock, chatJid, senderJid, text, message, deps = {}) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!QUICK_COMMANDS.has(cmd)) return false;

  const isGroup = chatJid.endsWith("@g.us");

  if (cmd === "ping") {
    const start = Date.now();
    const uptimeSec = Math.floor(process.uptime());
    const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    const latency = Math.max(1, Date.now() - start);
    await sock.sendMessage(chatJid, {
      text: `🏓 *Pong!*\n• Respon: ~${latency} ms\n• Uptime: ${uptimeSec} detik\n• Memori RSS: ${memMb} MB`,
    });
    return true;
  }

  if (cmd === "getpp") {
    const targetJid = parseModerationTarget(arg, message) || senderJid || chatJid;
    if (cfg.DRY_RUN) return true;
    try {
      const url = await sock.profilePictureUrl(targetJid, "image");
      if (!url) throw new Error("Foto profil privat atau kosong.");
      const res = await (deps.fetchImpl || globalThis.fetch)(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      await sock.sendMessage(chatJid, {
        image: buf,
        caption: `🖼️ Foto profil @${numberFromJid(targetJid)}`,
        mentions: [targetJid],
      });
    } catch (error) {
      await sock.sendMessage(chatJid, {
        text: `Gagal mengambil foto profil: ${error?.message || "foto profil tidak tersedia."}`,
      });
    }
    return true;
  }

  if (cmd === "remind") {
    if (/^(list|daftar)$/i.test(arg)) {
      const list = store.listRemindersForChat(chatJid);
      if (list.length === 0) {
        await sock.sendMessage(chatJid, { text: "Belum ada pengingat aktif di chat ini." });
        return true;
      }
      const lines = list.map((r, i) => `${i + 1}. ${r.note} (${new Date(r.dueAt).toLocaleString("id-ID")})`);
      await sock.sendMessage(chatJid, { text: `⏰ *Pengingat Aktif:*\n${lines.join("\n")}` });
      return true;
    }

    const parts = arg.split(/\s+/);
    const ms = parseDurationToMs(parts[0]);
    const note = parts.slice(1).join(" ").trim();
    if (!ms || !note) {
      await sock.sendMessage(chatJid, {
        text: "Format: .remind <waktu> <pesan>\nContoh: .remind 10m Angkat jemuran | .remind 2h Rapat dimulai",
      });
      return true;
    }
    const dueAt = Date.now() + ms;
    store.addReminder({
      id: crypto.randomUUID(),
      chatJid,
      senderJid: senderJid || chatJid,
      senderNumber: numberFromJid(senderJid || chatJid),
      note: note.slice(0, 300),
      createdAt: Date.now(),
      dueAt,
    });
    await sock.sendMessage(chatJid, {
      text: `⏰ Pengingat disimpan untuk *${parts[0]}* lagi: "${note.slice(0, 300)}"`,
    });
    return true;
  }

  if (cmd === "del" || cmd === "delete") {
    const contextInfo = message?.message?.extendedTextMessage?.contextInfo;
    const stanzaId = contextInfo?.stanzaId;
    if (!stanzaId) {
      await sock.sendMessage(chatJid, { text: "Balas pesan yang ingin dihapus dengan *.del*." });
      return true;
    }
    const participant = contextInfo?.participant || senderJid;
    const ownNums = new Set([sock.user?.id, sock.user?.lid].map(numberFromJid).filter(Boolean));
    const quotedIsBot = ownNums.has(numberFromJid(participant));
    if (!quotedIsBot && isGroup) {
      const ok = await isAuthorizedGroupAdmin(sock, chatJid, senderJid, message);
      if (!ok) {
        await sock.sendMessage(chatJid, { text: "⛔ Hanya admin/owner yang dapat menghapus pesan anggota lain." });
        return true;
      }
    }
    if (cfg.DRY_RUN) return true;
    try {
      await sock.sendMessage(chatJid, {
        delete: {
          remoteJid: chatJid,
          fromMe: quotedIsBot,
          id: stanzaId,
          ...(isGroup && participant ? { participant } : {}),
        },
      });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `Gagal menghapus pesan: ${error?.message || "pastikan bot admin grup"}` });
    }
    return true;
  }

  if (!isGroup) {
    await sock.sendMessage(chatJid, { text: `Perintah .${cmd} hanya dapat digunakan di dalam grup.` });
    return true;
  }

  if (cmd === "infogrup") {
    try {
      const meta = await sock.groupMetadata(chatJid);
      const participants = meta?.participants || [];
      const adminCount = participants.filter((p) => p.admin === "admin" || p.admin === "superadmin").length;
      const desc = (meta?.desc || "").trim() || "-";
      await sock.sendMessage(chatJid, {
        text:
          `ℹ️ *Info Grup*\n` +
          `• Nama: *${meta?.subject || "-"}*\n` +
          `• Anggota: *${participants.length}* (${adminCount} admin)\n` +
          `• Mode: ${meta?.announce ? "Tertutup (khusus admin)" : "Terbuka"}\n` +
          `• Deskripsi:\n${desc}`,
      });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `Gagal membaca info grup: ${error?.message || "error"}` });
    }
    return true;
  }

  const authorized = await isAuthorizedGroupAdmin(sock, chatJid, senderJid, message);
  if (!authorized) {
    await sock.sendMessage(chatJid, { text: `⛔ Perintah .${cmd} hanya untuk admin grup, admin bot, atau owner.` });
    return true;
  }
  if (cfg.DRY_RUN) return true;

  if (cmd === "linkgrup") {
    try {
      const code = await sock.groupInviteCode(chatJid);
      await sock.sendMessage(chatJid, { text: `🔗 *Link Undangan Grup:*\nhttps://chat.whatsapp.com/${code}` });
    } catch {
      await sock.sendMessage(chatJid, { text: "Gagal mengambil link grup. Pastikan bot menjadi admin grup." });
    }
    return true;
  }

  if (cmd === "revoke") {
    try {
      const code = await sock.groupRevokeInvite(chatJid);
      await sock.sendMessage(chatJid, { text: `🔄 Link undangan lama dicabut. Link baru:\nhttps://chat.whatsapp.com/${code}` });
    } catch {
      await sock.sendMessage(chatJid, { text: "Gagal mereset link grup. Pastikan bot menjadi admin grup." });
    }
    return true;
  }

  if (cmd === "setname") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .setname <nama grup baru>" });
      return true;
    }
    try {
      await sock.groupUpdateSubject(chatJid, arg.slice(0, 100));
      await sock.sendMessage(chatJid, { text: `✏️ Nama grup diubah menjadi *${arg.slice(0, 100)}*.` });
    } catch {
      await sock.sendMessage(chatJid, { text: "Gagal mengubah nama grup. Pastikan bot menjadi admin grup." });
    }
    return true;
  }

  if (cmd === "setdesc") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .setdesc <deskripsi grup baru>" });
      return true;
    }
    try {
      await sock.groupUpdateDescription(chatJid, arg.slice(0, 2000));
      await sock.sendMessage(chatJid, { text: "📝 Deskripsi grup berhasil diperbarui." });
    } catch {
      await sock.sendMessage(chatJid, { text: "Gagal mengubah deskripsi grup. Pastikan bot menjadi admin grup." });
    }
    return true;
  }

  return false;
}

module.exports = {
  QUICK_COMMANDS,
  handleQuickUtilityCommand,
  parseDurationToMs,
  processDueReminders,
};
