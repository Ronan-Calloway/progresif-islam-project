/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const { generateWAMessageFromContent, proto } = require("@whiskeysockets/baileys");
const cfg = require("../../config.js");
const store = require("./store.js");
const state = require("./state.js");

const jidFromNumber = (num) => `${num}@s.whatsapp.net`;
const numberFromJid = (jid) => {
  if (typeof jid !== "string") return "";
  const trimmed = jid.trim();
  if (!trimmed) return "";
  return trimmed.split("@")[0].split(":")[0].trim();
};
const participantTargetJid = (session) =>
  session.participantJid || jidFromNumber(session.number);

// JID owner yang benar untuk dikirimi pesan. Pakai JID persis yang tercatat
// terakhir kali owner chat ke bot (bisa berupa nomor biasa atau LID) kalau
// sudah ada; kalau belum pernah chat sama sekali, fallback ke config.
function ownerTargetJid() {
  return store.getOwnerJid() || jidFromNumber(cfg.OWNER_NUMBER);
}

function canonicalJid(jid) {
  if (typeof jid !== "string") return null;
  const trimmed = jid.trim();
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0 || atIndex === trimmed.length - 1) return null;
  const rawUser = trimmed.slice(0, atIndex).split(":")[0].trim();
  const rawServer = trimmed.slice(atIndex + 1).trim().toLowerCase();
  if (!rawUser || !rawServer) return null;
  const normalizedServer = rawServer === "c.us" || rawServer === "hosted"
    ? "s.whatsapp.net"
    : rawServer === "hosted.lid"
      ? "lid"
      : rawServer;
  return `${rawUser}@${normalizedServer}`;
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
  const target = canonicalJid(jid);
  if (!target) return false;
  return [sock.user?.id, sock.user?.lid]
    .map(canonicalJid)
    .filter(Boolean)
    .some((ownJid) => ownJid === target);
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

function unwrapMessageContent(message) {
  let current = message;
  for (let i = 0; i < 8 && current; i += 1) {
    const wrapped = current.ephemeralMessage?.message ||
      current.viewOnceMessage?.message ||
      current.viewOnceMessageV2?.message ||
      current.viewOnceMessageV2Extension?.message ||
      current.documentWithCaptionMessage?.message ||
      current.deviceSentMessage?.message ||
      current.editedMessage?.message ||
      current.associatedChildMessage?.message ||
      current.groupStatusMessage?.message ||
      current.groupStatusMessageV2?.message ||
      current.botInvokeMessage?.message;
    if (!wrapped) break;
    current = wrapped;
  }
  return current;
}

function extractInteractiveReplyText(m) {
  const paramsJson = m?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
  if (typeof paramsJson === "string" && paramsJson.trim()) {
    try {
      const parsed = JSON.parse(paramsJson);
      if (typeof parsed?.id === "string" && parsed.id.trim()) return parsed.id;
    } catch {
      // Abaikan JSON tidak valid dan fallback ke body/displayText lain.
    }
  }
  return m?.interactiveResponseMessage?.body?.text ||
    m?.buttonsResponseMessage?.selectedButtonId ||
    m?.buttonsResponseMessage?.selectedDisplayText ||
    m?.templateButtonReplyMessage?.selectedId ||
    m?.templateButtonReplyMessage?.selectedDisplayText ||
    m?.listResponseMessage?.singleSelectReply?.selectedRowId ||
    null;
}

function extractText(msg) {
  const m = unwrapMessageContent(msg?.message);
  if (!m) return null;
  return m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    extractInteractiveReplyText(m) ||
    null;
}

function isConfiguredOwnerJid(...jids) {
  const ownerNum = String(cfg.OWNER_NUMBER || "").trim();
  if (!ownerNum) return false;
  return jids.some((jid) => {
    const num = numberFromJid(jid);
    return Boolean(num && num === ownerNum);
  });
}

function isRegisteredBotAdminNumber(...jids) {
  return jids.some((jid) => {
    const num = numberFromJid(jid);
    return Boolean(num && store.isBotAdmin(num));
  });
}

async function isBotAdminJid(sock, ...jids) {
  const valid = jids.map(canonicalJid).filter(Boolean);
  if (valid.length === 0) return false;
  if (isRegisteredBotAdminNumber(...valid)) return true;
  const resolved = await resolveJidAliases(sock, valid);
  return isRegisteredBotAdminNumber(...resolved);
}

function extractSenderJids(senderJid, message) {
  const candidates = [
    message?.key?.participant,
    message?.key?.participantAlt,
    message?.key?.participantPn,
    senderJid,
  ];
  const seen = new Set();
  for (const raw of candidates) {
    const canon = canonicalJid(raw);
    if (canon) seen.add(canon);
  }
  return [...seen];
}

function isParticipantAdmin(participant) {
  return participant?.admin === "admin" || participant?.admin === "superadmin";
}

function findGroupParticipant(metadata, candidateJids) {
  const participants = metadata?.participants;
  if (!Array.isArray(participants)) return null;
  const list = Array.isArray(candidateJids) ? candidateJids : [candidateJids];
  const normalizedCandidates = new Set(list.map(canonicalJid).filter(Boolean));
  if (normalizedCandidates.size === 0) return null;

  const matches = participants.filter((entry) =>
    [entry?.id, entry?.phoneNumber, entry?.lid]
      .map(canonicalJid)
      .some((jid) => jid && normalizedCandidates.has(jid))
  );
  if (matches.length === 0) return null;
  return matches.find(isParticipantAdmin) || matches[0];
}

async function resolveJidAliases(sock, candidateJids) {
  const list = Array.isArray(candidateJids) ? candidateJids : [candidateJids];
  const seen = new Set(list.map(canonicalJid).filter(Boolean));
  if (seen.size === 0) return [];

  const lidMapping = sock?.signalRepository?.lidMapping;
  if (!lidMapping) return [...seen];

  for (const jid of [...seen]) {
    try {
      if (jid.endsWith("@s.whatsapp.net") && typeof lidMapping.getLIDForPN === "function") {
        const mappedLid = canonicalJid(await lidMapping.getLIDForPN(jid));
        if (mappedLid) seen.add(mappedLid);
      } else if (jid.endsWith("@lid") && typeof lidMapping.getPNForLID === "function") {
        const mappedPn = canonicalJid(await lidMapping.getPNForLID(jid));
        if (mappedPn) seen.add(mappedPn);
      }
    } catch {
      // Abaikan error lookup tunggal agar resolusi JID lain tetap berlanjut.
    }
  }
  return [...seen];
}

async function resolveGroupParticipant(sock, metadata, candidateJids) {
  const resolvedCandidates = await resolveJidAliases(sock, candidateJids);
  if (resolvedCandidates.length === 0) {
    return { participant: null, resolvedJids: [] };
  }

  const direct = findGroupParticipant(metadata, resolvedCandidates);
  if (direct) {
    return { participant: direct, resolvedJids: resolvedCandidates };
  }

  const lidMapping = sock?.signalRepository?.lidMapping;
  const participants = metadata?.participants;
  if (!lidMapping || !Array.isArray(participants) || participants.length === 0) {
    return { participant: null, resolvedJids: resolvedCandidates };
  }

  const candidateSet = new Set(resolvedCandidates);
  const hasLidCandidate = resolvedCandidates.some((jid) => jid.endsWith("@lid"));
  const hasPnCandidate = resolvedCandidates.some((jid) => jid.endsWith("@s.whatsapp.net"));

  if (hasLidCandidate && typeof lidMapping.getLIDsForPNs === "function") {
    try {
      const pns = [
        ...new Set(
          participants
            .filter((entry) => canonicalJid(entry?.id)?.endsWith("@s.whatsapp.net") && !canonicalJid(entry?.lid))
            .map((entry) => canonicalJid(entry.id))
            .filter(Boolean)
        ),
      ];
      if (pns.length > 0) {
        const pairs = await lidMapping.getLIDsForPNs(pns);
        const matchedPair = Array.isArray(pairs)
          ? pairs.find((pair) => candidateSet.has(canonicalJid(pair?.lid)))
          : null;
        const matchedPn = canonicalJid(matchedPair?.pn);
        if (matchedPn) {
          const matchedParticipant = findGroupParticipant(metadata, [matchedPn]);
          if (matchedParticipant) {
            return {
              participant: matchedParticipant,
              resolvedJids: [...new Set([...resolvedCandidates, matchedPn])],
            };
          }
        }
      }
    } catch {
      // Tetap fail-closed jika batch lookup LID gagal.
    }
  }

  if (hasPnCandidate && typeof lidMapping.getPNsForLIDs === "function") {
    try {
      const lids = [
        ...new Set(
          participants
            .filter((entry) => canonicalJid(entry?.id)?.endsWith("@lid") && !canonicalJid(entry?.phoneNumber))
            .map((entry) => canonicalJid(entry.id))
            .filter(Boolean)
        ),
      ];
      if (lids.length > 0) {
        const pairs = await lidMapping.getPNsForLIDs(lids);
        const matchedPair = Array.isArray(pairs)
          ? pairs.find((pair) => candidateSet.has(canonicalJid(pair?.pn)))
          : null;
        const matchedLid = canonicalJid(matchedPair?.lid);
        if (matchedLid) {
          const matchedParticipant = findGroupParticipant(metadata, [matchedLid]);
          if (matchedParticipant) {
            return {
              participant: matchedParticipant,
              resolvedJids: [...new Set([...resolvedCandidates, matchedLid])],
            };
          }
        }
      }
    } catch {
      // Tetap fail-closed jika batch lookup PN gagal.
    }
  }

  return { participant: null, resolvedJids: resolvedCandidates };
}

function trackBotMessageId(id) {
  if (!id) return;
  state.botGeneratedMessageIds.add(id);
  if (state.botGeneratedMessageIds.size > 1000) {
    state.botGeneratedMessageIds.delete(state.botGeneratedMessageIds.values().next().value);
  }
}

function formatInteractiveFallbackText({ title, body, footer, buttons }) {
  const lines = [];
  if (title) lines.push(`*${title}*`);
  if (body) lines.push(body);
  if (Array.isArray(buttons) && buttons.length) {
    lines.push("");
    for (const button of buttons) {
      lines.push(`• ${button.text}: \`${button.id}\``);
    }
  }
  if (footer) lines.push(`\n_${footer}_`);
  return lines.join("\n").trim();
}

async function sendInteractiveButtons(sock, jid, { title = "", body = "", footer = "", buttons = [] }) {
  const fallbackText = formatInteractiveFallbackText({ title, body, footer, buttons });
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Tidak mengirim interactive buttons ke ${jid}.`);
    return { key: { id: "DRY_RUN", remoteJid: jid } };
  }

  if (typeof sock?.relayMessage === "function" && proto?.Message?.InteractiveMessage) {
    try {
      const nativeButtons = buttons.map((btn) => ({
        name: "quick_reply",
        buttonParamsJson: JSON.stringify({
          display_text: String(btn.text || btn.id || "Pilih").slice(0, 40),
          id: String(btn.id || btn.text || ""),
        }),
      }));

      const interactiveMessage = proto.Message.InteractiveMessage.create({
        header: proto.Message.InteractiveMessage.Header.create({
          title: title || undefined,
          hasMediaAttachment: false,
        }),
        body: proto.Message.InteractiveMessage.Body.create({
          text: body || "Pilih aksi:",
        }),
        footer: footer
          ? proto.Message.InteractiveMessage.Footer.create({ text: footer })
          : undefined,
        nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
          buttons: nativeButtons,
        }),
      });

      const waMsg = generateWAMessageFromContent(
        jid,
        {
          viewOnceMessage: {
            message: {
              messageContextInfo: {
                deviceListMetadata: {},
                deviceListMetadataVersion: 2,
              },
              interactiveMessage,
            },
          },
        },
        { userJid: sock.user?.id || jid }
      );

      trackBotMessageId(waMsg.key?.id);
      await sock.relayMessage(jid, waMsg.message, {
        messageId: waMsg.key.id,
        additionalNodes: [
          {
            tag: "biz",
            attrs: {},
            content: [
              {
                tag: "interactive",
                attrs: { type: "native_flow", v: "1" },
                content: [{ tag: "native_flow", attrs: { v: "9", name: "quick_reply" } }],
              },
            ],
          },
        ],
      });
      return waMsg;
    } catch (error) {
      console.warn(
        `[WA] Gagal mengirim interactive buttons ke ${jid}, fallback ke pesan teks:`,
        error?.message || "error tidak diketahui"
      );
    }
  }

  return sock.sendMessage(jid, { text: fallbackText });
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
      trackBotMessageId(result?.key?.id);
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

async function isGroupAdmin(sock, groupJid, participantJids) {
  const list = Array.isArray(participantJids) ? participantJids : [participantJids];
  if (!list.some(Boolean)) return false;
  try {
    const metadata = await sock.groupMetadata(groupJid);
    const { participant } = await resolveGroupParticipant(sock, metadata, list);
    return isParticipantAdmin(participant);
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
    const participant = findGroupParticipant(metadata, [targetJid]);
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
  extractSenderJids,
  extractText,
  findGroupParticipant,
  installMessageGuard,
  isBotAdminJid,
  isBotSelfChat,
  isConfiguredOwnerJid,
  isGroupAdmin,
  isParticipantAdmin,
  isRegisteredBotAdminNumber,
  jidFromNumber,
  numberFromJid,
  ownerTargetJid,
  parseModerationTarget,
  participantTargetJid,
  privateSenderNumber,
  resolveGroupParticipant,
  resolveGroupParticipantJid,
  resolveJidAliases,
  sendInteractiveButtons,
  shouldIgnorePrivateMessage,
  trackBotMessageId,
  unwrapMessageContent,
  wasBotGeneratedMessage,
};

