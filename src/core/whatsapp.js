/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const cfg = require("../../config.js");
const store = require("./store.js");
const state = require("./state.js");

const jidFromNumber = (num) => `${num}@s.whatsapp.net`;
const numberFromJid = (jid) => jid.split("@")[0].split(":")[0];
const participantTargetJid = (session) =>
  session.participantJid || jidFromNumber(session.number);

// JID owner yang benar untuk dikirimi pesan. Pakai JID persis yang tercatat
// terakhir kali owner chat ke bot (bisa berupa nomor biasa atau LID) kalau
// sudah ada; kalau belum pernah chat sama sekali, fallback ke config.
function ownerTargetJid() {
  return store.getOwnerJid() || jidFromNumber(cfg.OWNER_NUMBER);
}

function canonicalJid(jid) {
  return jid?.replace(/:\d+(?=@)/, "");
}

async function canonicalParticipantJid(sock, jid) {
  if (!jid?.endsWith("@lid")) return jid;
  try {
    return (await sock.signalRepository?.lidMapping?.getPNForLID(jid)) || jid;
  } catch {
    return jid;
  }
}

function isBotSelfChat(sock, jid, fromMe) {
  if (!fromMe) return false;
  return [sock.user?.id, sock.user?.lid]
    .filter(Boolean)
    .some((ownJid) => canonicalJid(ownJid) === canonicalJid(jid));
}

function shouldIgnorePrivateMessage(sock, jid, fromMe) {
  return fromMe && !isBotSelfChat(sock, jid, fromMe);
}

async function privateSenderNumber(sock, remoteJid, remoteJidAlt) {
  const senderJids = [remoteJid, remoteJidAlt].filter(Boolean);
  const configuredOwnerJid = senderJids.find((jid) => numberFromJid(jid) === cfg.OWNER_NUMBER);
  const senderJid = configuredOwnerJid ||
    senderJids.find((jid) => jid.endsWith("@s.whatsapp.net")) ||
    await canonicalParticipantJid(sock, remoteJid);
  return numberFromJid(senderJid);
}

function extractText(msg) {
  const m = msg.message;
  return m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    null;
}

function isConfiguredOwnerJid(...jids) {
  return jids.filter(Boolean).some((jid) => numberFromJid(jid) === cfg.OWNER_NUMBER);
}

function installMessageGuard(sock) {
  const sendMessage = sock.sendMessage.bind(sock);
  sock.sendMessage = async (jid, content, options) => {
    const messageType = content.delete ? "delete" : content.image ? "image" : content.sticker ? "sticker" : "text";

    if (cfg.DRY_RUN) {
      console.log(`[SIMULASI] Tidak mengirim ${messageType} ke ${jid}.`);
      return { key: { id: "DRY_RUN", remoteJid: jid } };
    }

    try {
      const result = await sendMessage(jid, content, options);
      if (result?.key?.id) {
        state.botGeneratedMessageIds.add(result.key.id);
        if (state.botGeneratedMessageIds.size > 1000) {
          state.botGeneratedMessageIds.delete(state.botGeneratedMessageIds.values().next().value);
        }
      }
      console.log(
        `[WA] Baileys menerima permintaan kirim ${messageType} ke ${jid}` +
          `${result?.key?.id ? ` (id ${result.key.id})` : ""}; status terkirim belum dikonfirmasi.`
      );
      return result;
    } catch (error) {
      console.error(`[WA] Gagal meminta pengiriman ${messageType} ke ${jid}:`, error?.message || "error tidak diketahui");
      throw error;
    }
  };
}

function wasBotGeneratedMessage(message) {
  return Boolean(message?.key?.fromMe && state.botGeneratedMessageIds.delete(message.key.id));
}

async function isGroupAdmin(sock, groupJid, participantJid) {
  if (!participantJid) return false;
  try {
    const metadata = await sock.groupMetadata(groupJid);
    const participantNumber = numberFromJid(participantJid);
    const member = metadata.participants.find((entry) =>
      [entry.id, entry.phoneNumber, entry.lid]
        .filter(Boolean)
        .some((jid) => jid === participantJid || numberFromJid(jid) === participantNumber)
    );
    return member?.admin === "admin" || member?.admin === "superadmin";
  } catch (error) {
    console.error(`[GRUP] Gagal cek admin grup ${groupJid}:`, error?.message || "error tidak diketahui");
    return false;
  }
}

function parseModerationTarget(args, message) {
  const mentions =
    message?.message?.extendedTextMessage?.contextInfo?.mentionedJid ||
    message?.message?.imageMessage?.contextInfo?.mentionedJid ||
    [];
  if (mentions[0]) return mentions[0];

  const numberMatch = args.match(/\+?\d{5,20}/);
  return numberMatch ? jidFromNumber(numberMatch[0].replace(/\D/g, "")) : null;
}

async function resolveGroupParticipantJid(sock, groupJid, targetJid) {
  try {
    const metadata = await sock.groupMetadata(groupJid);
    const target = canonicalJid(targetJid);
    const participant = metadata.participants.find((entry) =>
      [entry.id, entry.phoneNumber, entry.lid]
        .filter(Boolean)
        .some((jid) => canonicalJid(jid) === target)
    );
    return participant?.phoneNumber || participant?.id || participant?.lid || targetJid;
  } catch (error) {
    console.warn(`[MOD] Tidak bisa mencocokkan identitas target di ${groupJid}:`, error?.message || "error tidak diketahui");
    return targetJid;
  }
}

function ensureParticipantActionSucceeded(results, action) {
  if (!Array.isArray(results) || results.length === 0) {
    throw new Error(`${action} tidak mengembalikan status anggota dari WhatsApp`);
  }
  const failures = results.filter((result) => result.status !== "200");
  if (failures.length) {
    throw new Error(`${action} gagal untuk ${failures.map((result) => `${result.jid || "anggota"} (status ${result.status})`).join(", ")}`);
  }
}

module.exports = {
  canonicalJid,
  canonicalParticipantJid,
  ensureParticipantActionSucceeded,
  extractText,
  installMessageGuard,
  isBotSelfChat,
  isConfiguredOwnerJid,
  isGroupAdmin,
  jidFromNumber,
  numberFromJid,
  ownerTargetJid,
  parseModerationTarget,
  participantTargetJid,
  privateSenderNumber,
  resolveGroupParticipantJid,
  shouldIgnorePrivateMessage,
  wasBotGeneratedMessage,
};

