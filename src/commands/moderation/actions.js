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
  canonicalJid,
  ensureParticipantActionSucceeded,
  extractSenderJids,
  isBotAdminJid,
  isConfiguredOwnerJid,
  isParticipantAdmin,
  numberFromJid,
  parseModerationTarget,
  resolveGroupParticipant,
  resolveJidAliases,
} = require("../../core/whatsapp.js");
const { issueWarning } = require("./auto-moderation.js");

function isProtectedModerationTarget(sock, ...participantJids) {
  const validJids = participantJids.map((jid) => canonicalJid(jid)).filter(Boolean);
  if (validJids.length === 0) return false;

  const ownJids = [sock.user?.id, sock.user?.lid]
    .map((jid) => canonicalJid(jid))
    .filter(Boolean);
  const ownNumbers = new Set(ownJids.map(numberFromJid).filter(Boolean));
  return (
    isConfiguredOwnerJid(...validJids) ||
    validJids.some((jid) => {
      if (ownJids.includes(jid)) return true;
      const num = numberFromJid(jid);
      return Boolean(num && ownNumbers.has(num));
    })
  );
}

async function handleGroupModerationCommand(sock, group, senderJid, text, message, senderIsOwner) {
  const commandMatch = text.match(/^\.(kick|warn|ban|unban|warnings)\b\s*(.*)$/i);
  if (!commandMatch) return false;

  const [, command, args] = commandMatch;
  const action = command.toLowerCase();

  if (message?.key?.fromMe === true) {
    console.warn(`[MOD] Command .${action} diabaikan: berasal dari pesan fromMe.`);
    return true;
  }

  const rawSenderJids = extractSenderJids(senderJid, message);
  if (rawSenderJids.length === 0) {
    console.warn(`[MOD] Command .${action} diabaikan: identitas pengirim kosong atau tidak valid.`);
    return true;
  }

  const resolvedSenderJids = await resolveJidAliases(sock, rawSenderJids);
  const verifiedOwner = isConfiguredOwnerJid(...resolvedSenderJids);
  const verifiedBotAdmin = !verifiedOwner && await isBotAdminJid(sock, ...resolvedSenderJids);
  let metadata = null;
  try {
    metadata = await sock.groupMetadata(group.jid);
  } catch (error) {
    console.error(`[MOD] Gagal membaca metadata grup ${group.jid}:`, error?.message || "error tidak diketahui");
    if (!verifiedOwner) {
      await sock.sendMessage(group.jid, {
        text: "⛔ Gagal memverifikasi status admin grup. Aksi moderasi ditolak demi keamanan.",
      });
      return true;
    }
  }

  const { participant: senderParticipant } = metadata
    ? await resolveGroupParticipant(sock, metadata, resolvedSenderJids)
    : { participant: null };
  const verifiedGroupAdmin = isParticipantAdmin(senderParticipant);
  if (!verifiedOwner && !verifiedBotAdmin && !verifiedGroupAdmin) {
    console.warn(
      `[MOD] Command .${action} DITOLAK di "${group.name}": sender=${resolvedSenderJids.join(",")} ` +
        `matched=${senderParticipant?.id || "none"} admin=${senderParticipant?.admin || "none"} ` +
        `participants=${metadata?.participants?.length || 0} (bukan owner/admin).`
    );
    await sock.sendMessage(group.jid, {
      text: "⛔ Akses ditolak: command moderasi hanya dapat digunakan oleh admin grup, admin bot, atau owner bot.",
    });
    return true;
  }

  console.log(
    `[MOD] Command .${action} diizinkan di "${group.name}": sender=${resolvedSenderJids.join(",")} ` +
      `owner=${verifiedOwner} botAdmin=${verifiedBotAdmin} groupAdmin=${verifiedGroupAdmin} (${senderParticipant?.admin || "none"}).`
  );

  const requestedTargetJid = parseModerationTarget(args, message);
  if (!requestedTargetJid) {
    await sock.sendMessage(group.jid, {
      text: `Format: .${action} @anggota [alasan]`,
    });
    return true;
  }

  const { participant: targetParticipant, resolvedJids: resolvedTargetJids } = metadata
    ? await resolveGroupParticipant(sock, metadata, [requestedTargetJid])
    : { participant: null, resolvedJids: [requestedTargetJid] };
  const targetJid =
    targetParticipant?.phoneNumber ||
    targetParticipant?.id ||
    targetParticipant?.lid ||
    requestedTargetJid;
  const targetJids = [
    ...resolvedTargetJids,
    targetParticipant?.id,
    targetParticipant?.phoneNumber,
    targetParticipant?.lid,
  ].filter(Boolean);

  if (isProtectedModerationTarget(sock, ...targetJids)) {
    await sock.sendMessage(group.jid, { text: "Aksi moderasi untuk owner atau akun bot ditolak." });
    return true;
  }
  if (!verifiedOwner && action !== "warnings" && action !== "unban" && isParticipantAdmin(targetParticipant)) {
    await sock.sendMessage(group.jid, { text: "Admin grup tidak dapat memoderasi sesama admin grup." });
    return true;
  }

  const number = numberFromJid(targetJid);
  const reason = args
    .replace(/@\d{5,20}/g, " ")
    .replace(/\+?\d{5,20}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const actorLabel = verifiedOwner ? "owner" : verifiedBotAdmin ? "admin bot" : "admin grup";

  if (cfg.DRY_RUN && action !== "warnings") {
    console.log(
      `[SIMULASI][MOD] ${verifiedOwner ? "Owner" : "Admin grup"} meminta .${action} target=${targetJid} grup="${group.name}"; tidak ada tindakan atau perubahan warning/ban.`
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
    try {
      const removeJid = targetParticipant?.id || targetJid;
      const results = await sock.groupParticipantsUpdate(group.jid, [removeJid], "remove");
      ensureParticipantActionSucceeded(results, action);
      if (action === "ban") {
        store.setGroupBan(group.jid, number, {
          participantJid: targetJid,
          reason,
          bannedAt: Date.now(),
        });
      }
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

