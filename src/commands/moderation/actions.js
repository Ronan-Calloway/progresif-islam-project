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
  ensureParticipantActionSucceeded,
  isConfiguredOwnerJid,
  isGroupAdmin,
  numberFromJid,
  parseModerationTarget,
  resolveGroupParticipantJid,
} = require("../../core/whatsapp.js");
const { issueWarning } = require("./auto-moderation.js");

function isProtectedModerationTarget(sock, participantJid) {
  const ownJids = [sock.user?.id, sock.user?.lid].filter(Boolean);
  return (
    isConfiguredOwnerJid(participantJid) ||
    ownJids.some((jid) => numberFromJid(jid) === numberFromJid(participantJid))
  );
}

async function handleGroupModerationCommand(sock, group, senderJid, text, message, senderIsOwner) {
  const commandMatch = text.match(/^\.(kick|warn|ban|unban|warnings)\b\s*(.*)$/i);
  if (!commandMatch) return false;

  const [, command, args] = commandMatch;
  const action = command.toLowerCase();
  const senderIsGroupAdmin = senderIsOwner ? false : await isGroupAdmin(sock, group.jid, senderJid);
  if (!senderIsOwner && !senderIsGroupAdmin) {
    console.warn(`[MOD] Command .${action} diabaikan: pengirim bukan owner atau admin grup.`);
    return true;
  }

  const requestedTargetJid = parseModerationTarget(args, message);
  if (!requestedTargetJid) {
    await sock.sendMessage(group.jid, {
      text: `Format: .${action} @anggota [alasan]`,
    });
    return true;
  }
  const targetJid = await resolveGroupParticipantJid(sock, group.jid, requestedTargetJid);
  if (isProtectedModerationTarget(sock, targetJid)) {
    await sock.sendMessage(group.jid, { text: "Aksi moderasi untuk owner atau akun bot ditolak." });
    return true;
  }
  if (!senderIsOwner && action !== "warnings" && action !== "unban" && await isGroupAdmin(sock, group.jid, targetJid)) {
    await sock.sendMessage(group.jid, { text: "Admin grup tidak dapat memoderasi sesama admin grup." });
    return true;
  }

  const number = numberFromJid(targetJid);
  const reason = args
    .replace(/@\d{5,20}/g, " ")
    .replace(/\+?\d{5,20}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const actorLabel = senderIsOwner ? "owner" : "admin grup";

  if (cfg.DRY_RUN && action !== "warnings") {
    console.log(
      `[SIMULASI][MOD] ${senderIsOwner ? "Owner" : "Admin grup"} meminta .${action} target=${targetJid} grup="${group.name}"; tidak ada tindakan atau perubahan warning/ban.`
    );
    return true;
  }

  if (action === "warnings") {
    const count = store.getWarningCount(group.jid, number);
    await sock.sendMessage(group.jid, {
      text: `Anggota @${number} memiliki ${count}/${cfg.MAX_WARNINGS_BEFORE_KICK} peringatan.`,
      mentions: [targetJid],
    });
    return true;
  }

  if (action === "warn") {
    await issueWarning(sock, group, targetJid, reason, `manual (${actorLabel})`);
    return true;
  }

  if (action === "kick" || action === "ban") {
    if (action === "ban") {
      store.setGroupBan(group.jid, number, {
        participantJid: targetJid,
        reason,
        bannedAt: Date.now(),
      });
    }
    try {
      const results = await sock.groupParticipantsUpdate(group.jid, [targetJid], "remove");
      ensureParticipantActionSucceeded(results, action);
      const label = action === "ban" ? "diblokir dan dikeluarkan" : "dikeluarkan";
      console.log(`[MOD] ${number} ${label} dari grup "${group.name}" oleh ${actorLabel}.`);
      await sock.sendMessage(group.jid, {
        text: `Anggota @${number} ${label}${reason ? `: ${reason}` : "."}`,
        mentions: [targetJid],
      });
    } catch (error) {
      console.error(`[MOD] Gagal ${action} ${number} dari grup "${group.name}":`, error?.message || "error tidak diketahui");
      await sock.sendMessage(group.jid, {
        text: `Gagal ${action} @${number}. Pastikan bot admin grup dan target bukan admin.`,
        mentions: [targetJid],
      });
    }
    return true;
  }

  if (action === "unban") {
    const removed = store.removeGroupBan(group.jid, number);
    if (removed) {
      store.clearWarnings(group.jid, number);
      store.clearSeenRequest(`${group.jid}:${number}`);
    }
    await sock.sendMessage(group.jid, {
      text: removed ? `Ban untuk @${number} di grup ini sudah dicabut.` : `@${number} tidak ada dalam daftar ban grup ini.`,
      mentions: [targetJid],
    });
    return true;
  }

  return true;
}

module.exports = {
  handleGroupModerationCommand,
  isProtectedModerationTarget,
};

