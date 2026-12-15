/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const cfg = require("../../../config.js");
const store = require("../../core/store.js");
const {
  extractSenderJids,
  isBotAdminJid,
  isConfiguredOwnerJid,
  isParticipantAdmin,
  resolveGroupParticipant,
  resolveJidAliases,
} = require("../../core/whatsapp.js");
const {
  findGhostMessage,
  getDeletedArchive,
  getGhostStats,
  recordDeletedArchive,
  rehydrateMediaStub,
} = require("../../services/ghost-log.js");

const MAX_REPOST_MEDIA_BYTES = 20 * 1024 * 1024;

function isRevokeUpdate(item) {
  const stub = item?.update?.messageStubType;
  if (stub === 1 || stub === 132) return true;
  if (item?.update?.message === null && stub !== undefined) return true;
  return false;
}

async function downloadMediaFromStub(mediaStub, downloadImpl = downloadMediaMessage) {
  const stream = await downloadImpl(mediaStub, "stream", {});
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > MAX_REPOST_MEDIA_BYTES) {
      stream.destroy();
      throw new Error("Media terlalu besar.");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function handleMessagesUpdateForGhost(sock, updates = [], deps = {}) {
  for (const item of updates) {
    if (!isRevokeUpdate(item)) continue;
    const chatJid = item?.key?.remoteJid;
    const msgId = item?.key?.id;
    if (!chatJid || !msgId) continue;

    if (chatJid.endsWith("@g.us")) {
      const enabled = store.isGroupGhostEnabled(chatJid, cfg.GHOST_DEFAULT_ENABLED);
      if (!enabled) continue;
    }

    const found = await findGhostMessage(chatJid, msgId, { logPath: deps.logPath });
    if (!found?.record) continue;
    const rec = found.record;
    recordDeletedArchive(rec);

    if (cfg.DRY_RUN) continue;

    const header =
      `👻 *Anti-Delete (.ghost)* [${found.source.toUpperCase()}]\n` +
      `• Pengirim: @${rec.senderNumber || "tidak dikenal"}\n` +
      (rec.text ? `• Pesan:\n${rec.text}` : `• Tipe Media: ${rec.mediaKind || "media"}`);
    const mentions = rec.senderJid && rec.senderJid !== chatJid ? [rec.senderJid] : [];

    if (rec.mediaStub && rec.mediaKind) {
      try {
        const buffer = await downloadMediaFromStub(rehydrateMediaStub(rec.mediaStub), deps.downloadMediaMessage);
        if (rec.mediaKind === "image") {
          await sock.sendMessage(chatJid, { image: buffer, caption: header, mentions });
          continue;
        }
        if (rec.mediaKind === "video") {
          await sock.sendMessage(chatJid, { video: buffer, caption: header, mentions });
          continue;
        }
        if (rec.mediaKind === "audio") {
          await sock.sendMessage(chatJid, { text: header, mentions });
          await sock.sendMessage(chatJid, { audio: buffer, mimetype: "audio/mpeg", ptt: false });
          continue;
        }
        if (rec.mediaKind === "sticker") {
          await sock.sendMessage(chatJid, { text: header, mentions });
          await sock.sendMessage(chatJid, { sticker: buffer });
          continue;
        }
      } catch {
        await sock.sendMessage(chatJid, {
          text: `${header}\n_(Media tidak dapat diunduh ulang setelah dihapus)_`,
          mentions,
        });
        continue;
      }
    }

    await sock.sendMessage(chatJid, { text: header, mentions });
  }
}

async function canConfigureGhost(sock, groupJid, senderJid, message) {
  const raw = extractSenderJids(senderJid, message);
  const resolved = await resolveJidAliases(sock, raw);
  if (isConfiguredOwnerJid(...resolved)) return true;
  if (await isBotAdminJid(sock, ...resolved)) return true;
  if (!groupJid.endsWith("@g.us")) return true;
  try {
    const meta = await sock.groupMetadata(groupJid);
    const { participant } = await resolveGroupParticipant(sock, meta, resolved);
    return isParticipantAdmin(participant);
  } catch {
    return false;
  }
}

async function handleGhostCommand(sock, chatJid, senderJid, text, message) {
  const match = String(text || "").trim().match(/^\.(ghost|ghostlog|antidelete)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim().toLowerCase();

  if (cmd === "ghostlog" || arg === "log") {
    const list = getDeletedArchive(chatJid);
    if (list.length === 0) {
      await sock.sendMessage(chatJid, { text: "👻 Belum ada pesan terhapus yang tercatat di chat ini." });
      return true;
    }
    const lines = list
      .slice(-8)
      .reverse()
      .map(
        (item, idx) =>
          `${idx + 1}. @${item.senderNumber || "?"} (${new Date(item.deletedAt).toLocaleTimeString("id-ID")}): ` +
          (item.text || `[${item.mediaKind || "media"}]`)
      );
    await sock.sendMessage(chatJid, { text: `👻 *Log Pesan Terhapus Terakhir:*\n\n${lines.join("\n")}` });
    return true;
  }

  if (arg === "on" || arg === "off") {
    const allowed = await canConfigureGhost(sock, chatJid, senderJid, message);
    if (!allowed) {
      await sock.sendMessage(chatJid, { text: "⛔ Hanya admin grup, admin bot, atau owner yang dapat mengubah .ghost." });
      return true;
    }
    const next = arg === "on";
    store.setGroupGhostEnabled(chatJid, next);
    await sock.sendMessage(chatJid, {
      text: next
        ? "👻 Anti-Delete (.ghost) *diaktifkan* di chat ini."
        : "👻 Anti-Delete (.ghost) *dinonaktifkan* di chat ini.",
    });
    return true;
  }

  const enabled = store.isGroupGhostEnabled(chatJid, cfg.GHOST_DEFAULT_ENABLED);
  const stats = getGhostStats();
  await sock.sendMessage(chatJid, {
    text:
      `👻 *Status Anti-Delete (.ghost)*\n` +
      `• Status chat ini: *${enabled ? "Aktif" : "Nonaktif"}*\n` +
      `• Cache RAM FIFO: *${stats.ramCount}/${stats.ramCap}* pesan\n` +
      `• Fallback disk: \`logs/messages.jsonl\` (maks 50 MB)\n\n` +
      `_Gunakan .ghost on / .ghost off untuk mengatur, atau .ghostlog untuk melihat riwayat._`,
  });
  return true;
}

module.exports = {
  handleGhostCommand,
  handleMessagesUpdateForGhost,
  isRevokeUpdate,
};
