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
const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const cfg = require("../../../config.js");
const {
  numberFromJid,
  parseModerationTarget,
  unwrapMessageContent,
} = require("../../core/whatsapp.js");

const WA_PROTOCOL_COMMANDS = new Set([
  "rvo",
  "toviewonce",
  "tovo",
  "toptv",
  "fakequote",
  "editpesan",
]);

const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

function extractRawQuotedMessage(message) {
  const outer = unwrapMessageContent(message?.message);
  return outer?.extendedTextMessage?.contextInfo?.quotedMessage || null;
}

function getViewOnceCandidate(message) {
  const rawQuoted = extractRawQuotedMessage(message);
  if (!rawQuoted) return null;

  const wrapper =
    rawQuoted.viewOnceMessage?.message ||
    rawQuoted.viewOnceMessageV2?.message ||
    rawQuoted.viewOnceMessageV2Extension?.message ||
    null;
  const unwrapped = wrapper || unwrapMessageContent(rawQuoted);
  if (!unwrapped) return null;

  const isExplicitViewOnce = Boolean(wrapper);
  if (unwrapped.imageMessage && (isExplicitViewOnce || unwrapped.imageMessage.viewOnce)) {
    return { kind: "image", media: unwrapped.imageMessage, message: { ...message, message: { imageMessage: unwrapped.imageMessage } } };
  }
  if (unwrapped.videoMessage && (isExplicitViewOnce || unwrapped.videoMessage.viewOnce)) {
    return { kind: "video", media: unwrapped.videoMessage, message: { ...message, message: { videoMessage: unwrapped.videoMessage } } };
  }
  if (unwrapped.audioMessage && (isExplicitViewOnce || unwrapped.audioMessage.viewOnce)) {
    return { kind: "audio", media: unwrapped.audioMessage, message: { ...message, message: { audioMessage: unwrapped.audioMessage } } };
  }
  return null;
}

function getNormalMediaCandidate(message, allowedKinds = ["image", "video", "audio"]) {
  const inspect = (wrapper, content) => {
    if (!content) return null;
    if (allowedKinds.includes("image") && content.imageMessage) {
      return { kind: "image", media: content.imageMessage, message: wrapper };
    }
    if (allowedKinds.includes("video") && content.videoMessage) {
      return { kind: "video", media: content.videoMessage, message: wrapper };
    }
    if (allowedKinds.includes("audio") && content.audioMessage) {
      return { kind: "audio", media: content.audioMessage, message: wrapper };
    }
    return null;
  };

  const directContent = unwrapMessageContent(message?.message);
  const direct = inspect(message, directContent);
  if (direct) return direct;
  const quoted = unwrapMessageContent(extractRawQuotedMessage(message));
  return inspect({ ...message, message: quoted }, quoted);
}

async function downloadProtocolMedia(candidate, downloadImpl = downloadMediaMessage) {
  const declared = Number(candidate?.media?.fileLength || 0);
  if (declared > MAX_MEDIA_BYTES) {
    throw new Error(`Ukuran media maksimal ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB.`);
  }
  const stream = await downloadImpl(candidate.message, "stream", {});
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > MAX_MEDIA_BYTES) {
      stream.destroy();
      throw new Error(`Ukuran media maksimal ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB.`);
    }
    chunks.push(chunk);
  }
  if (!size) throw new Error("Media kosong atau gagal diunduh.");
  return Buffer.concat(chunks, size);
}

async function handleWaProtocolCommand(sock, chatJid, senderJid, text, message, deps = {}) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!WA_PROTOCOL_COMMANDS.has(cmd)) return false;

  if (cmd === "rvo") {
    const candidate = getViewOnceCandidate(message);
    if (!candidate) {
      await sock.sendMessage(chatJid, { text: "Balas pesan foto/video/VN sekali lihat (ViewOnce) dengan *.rvo*." });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    try {
      const buffer = await downloadProtocolMedia(candidate, deps.downloadMediaMessage);
      const targetJid = /^dm$/i.test(arg) && senderJid ? senderJid : chatJid;
      const caption = candidate.media.caption ? `👁️ *ViewOnce Dibuka:*\n${candidate.media.caption}` : "👁️ *ViewOnce Dibuka*";
      if (candidate.kind === "image") {
        await sock.sendMessage(targetJid, { image: buffer, caption });
      } else if (candidate.kind === "video") {
        await sock.sendMessage(targetJid, { video: buffer, caption });
      } else {
        await sock.sendMessage(targetJid, {
          audio: buffer,
          mimetype: candidate.media.mimetype || "audio/ogg; codecs=opus",
          ptt: Boolean(candidate.media.ptt),
        });
      }
    } catch (err) {
      await sock.sendMessage(chatJid, { text: `Gagal membuka ViewOnce: ${err?.message || "error"}` });
    }
    return true;
  }

  if (cmd === "toviewonce" || cmd === "tovo") {
    const candidate = getNormalMediaCandidate(message, ["image", "video", "audio"]);
    if (!candidate) {
      await sock.sendMessage(chatJid, { text: "Kirim atau balas foto/video/audio dengan *.toviewonce*." });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    try {
      const buffer = await downloadProtocolMedia(candidate, deps.downloadMediaMessage);
      const caption = arg || candidate.media.caption || "";
      if (candidate.kind === "image") {
        await sock.sendMessage(chatJid, { image: buffer, caption, viewOnce: true });
      } else if (candidate.kind === "video") {
        await sock.sendMessage(chatJid, { video: buffer, caption, viewOnce: true });
      } else {
        await sock.sendMessage(chatJid, {
          audio: buffer,
          mimetype: candidate.media.mimetype || "audio/ogg; codecs=opus",
          ptt: true,
          viewOnce: true,
        });
      }
    } catch (err) {
      await sock.sendMessage(chatJid, { text: `Gagal mengubah ke ViewOnce: ${err?.message || "error"}` });
    }
    return true;
  }

  if (cmd === "toptv") {
    const candidate = getNormalMediaCandidate(message, ["video"]);
    if (!candidate) {
      await sock.sendMessage(chatJid, { text: "Kirim atau balas video pendek dengan *.toptv* untuk diubah jadi Video Note bulat." });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    try {
      const buffer = await downloadProtocolMedia(candidate, deps.downloadMediaMessage);
      await sock.sendMessage(chatJid, {
        video: buffer,
        mimetype: "video/mp4",
        ptv: true,
      });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: `Gagal mengirim Video Note bulat: ${err?.message || "error"}` });
    }
    return true;
  }

  if (cmd === "fakequote") {
    const parts = arg.split("|").map((p) => p.trim()).filter(Boolean);
    if (parts.length < 3) {
      await sock.sendMessage(chatJid, { text: "Format: .fakequote @target | <pesan palsu> | <balasan kamu>" });
      return true;
    }
    const targetJid = parseModerationTarget(parts[0], message);
    if (!targetJid) {
      await sock.sendMessage(chatJid, { text: "Sebutkan target yang dikutip, contoh: .fakequote @anggota | Halo semua | Kok gitu?" });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    const spoofedQuoted = {
      key: {
        remoteJid: chatJid,
        fromMe: false,
        id: `FAKE${crypto.randomBytes(6).toString("hex").toUpperCase()}`,
        participant: targetJid,
      },
      message: { conversation: parts[1].slice(0, 500) },
    };
    await sock.sendMessage(
      chatJid,
      { text: parts.slice(2).join(" | ").slice(0, 1000) },
      { quoted: spoofedQuoted }
    );
    return true;
  }

  if (cmd === "editpesan") {
    const parts = arg.split("|").map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) {
      await sock.sendMessage(chatJid, { text: "Format: .editpesan <teks awal> | <teks hasil edit>" });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    const sent = await sock.sendMessage(chatJid, { text: parts[0].slice(0, 1000) });
    if (sent?.key) {
      await new Promise((resolve) => setTimeout(resolve, deps.editDelayMs ?? 1200));
      await sock.sendMessage(chatJid, { text: parts.slice(1).join(" | ").slice(0, 1000), edit: sent.key });
    }
    return true;
  }

  return false;
}

module.exports = {
  WA_PROTOCOL_COMMANDS,
  extractRawQuotedMessage,
  getNormalMediaCandidate,
  getViewOnceCandidate,
  handleWaProtocolCommand,
};
