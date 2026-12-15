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
const { normalizeKeywordText } = require("../../core/text.js");
const {
  extractSenderJids,
  isBotAdminJid,
  isConfiguredOwnerJid,
  isGroupAdmin,
  numberFromJid,
} = require("../../core/whatsapp.js");

function noteKey(title) {
  return normalizeKeywordText(String(title || "")).slice(0, 50);
}

async function canManageGroupNotes(sock, groupJid, senderJid, message) {
  const senderJids = extractSenderJids(senderJid, message);
  if (isConfiguredOwnerJid(...senderJids)) return true;
  if (await isBotAdminJid(sock, ...senderJids)) return true;
  return isGroupAdmin(sock, groupJid, senderJids);
}

async function handleGroupNoteCommand(sock, group, senderJid, text, message) {
  const trimmed = text.trim();
  const groupJid = group.jid;

  if (/^\.listnote$/i.test(trimmed)) {
    const notes = store.listGroupNotes(groupJid);
    if (!notes.length) {
      await sock.sendMessage(groupJid, {
        text: "Belum ada catatan di grup ini. Admin dapat menambahkan dengan *.addnote judul | isi*.",
      });
      return true;
    }
    const list = notes.map((note, idx) => `${idx + 1}. *${note.title}*`).join("\n");
    await sock.sendMessage(groupJid, {
      text: `📝 *Daftar Catatan Grup*\n${list}\n\nBaca dengan *.note <judul>*`,
    });
    return true;
  }

  if (/^\.note(?:\s|$)/i.test(trimmed)) {
    const title = trimmed.replace(/^\.note\b/i, "").trim();
    if (!title) {
      await sock.sendMessage(groupJid, { text: "Format: .note <judul> (lihat daftar dengan .listnote)" });
      return true;
    }
    const key = noteKey(title);
    const note = key ? store.getGroupNote(groupJid, key) : null;
    if (!note) {
      await sock.sendMessage(groupJid, { text: `Catatan "${title}" tidak ditemukan. Cek *.listnote*.` });
      return true;
    }
    await sock.sendMessage(groupJid, {
      text: `📌 *${note.title}*\n${note.content}`,
    });
    return true;
  }

  if (/^\.addnote(?:\s|$)/i.test(trimmed)) {
    const allowed = await canManageGroupNotes(sock, groupJid, senderJid, message);
    if (!allowed) {
      await sock.sendMessage(groupJid, {
        text: "⛔ Hanya admin grup, admin bot, atau owner yang dapat menambah catatan grup.",
      });
      return true;
    }
    const body = trimmed.replace(/^\.addnote\b/i, "").trim();
    const sepIndex = body.indexOf("|");
    if (sepIndex < 0) {
      await sock.sendMessage(groupJid, { text: "Format: .addnote <judul> | <isi catatan>" });
      return true;
    }
    const title = body.slice(0, sepIndex).trim();
    const content = body.slice(sepIndex + 1).trim();
    const key = noteKey(title);
    if (!key || !title || title.length > 60 || !content || content.length > 2000) {
      await sock.sendMessage(groupJid, {
        text: "Judul maksimal 60 karakter dan isi catatan maksimal 2.000 karakter.",
      });
      return true;
    }
    store.setGroupNote(groupJid, key, {
      title,
      content,
      authorNumber: numberFromJid(senderJid),
      updatedAt: Date.now(),
    });
    await sock.sendMessage(groupJid, {
      text: `✅ Catatan *${title}* disimpan. Anggota dapat membacanya dengan *.note ${title}*.`,
    });
    return true;
  }

  if (/^\.delnote(?:\s|$)/i.test(trimmed)) {
    const allowed = await canManageGroupNotes(sock, groupJid, senderJid, message);
    if (!allowed) {
      await sock.sendMessage(groupJid, {
        text: "⛔ Hanya admin grup, admin bot, atau owner yang dapat menghapus catatan grup.",
      });
      return true;
    }
    const title = trimmed.replace(/^\.delnote\b/i, "").trim();
    const key = noteKey(title);
    if (!key) {
      await sock.sendMessage(groupJid, { text: "Format: .delnote <judul>" });
      return true;
    }
    const deleted = store.deleteGroupNote(groupJid, key);
    await sock.sendMessage(groupJid, {
      text: deleted ? `🗑️ Catatan "${title}" dihapus.` : `Catatan "${title}" tidak ditemukan.`,
    });
    return true;
  }

  return false;
}

module.exports = {
  handleGroupNoteCommand,
};
