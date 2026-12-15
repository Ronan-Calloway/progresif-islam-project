/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const readline = require("readline");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const cfg = require("../../config.js");
const { extractText, numberFromJid, unwrapMessageContent } = require("../core/whatsapp.js");

const ghostRamCache = new Map();
const viewOnceBufferCache = new Map(); // max 50 ViewOnce buffers (key: `${chatJid}:${id}`)
const deletedArchive = new Map(); // chatJid -> recent deleted summaries
let writesSinceSizeCheck = 0;
let isRotating = false;

function toBufferIfSerialized(val) {
  if (!val || Buffer.isBuffer(val) || val instanceof Uint8Array) return val;
  if (val?.type === "Buffer" && Array.isArray(val.data)) {
    return Buffer.from(val.data);
  }
  if (typeof val === "object" && !Array.isArray(val)) {
    const keys = Object.keys(val);
    if (keys.length > 0 && keys.every((k) => /^\d+$/.test(k))) {
      const arr = [];
      for (let i = 0; i < keys.length; i += 1) arr.push(val[i]);
      return Buffer.from(arr);
    }
  }
  return val;
}

function rehydrateMediaStub(stub) {
  if (!stub?.message) return stub;
  const clonedMsg = {};
  for (const [field, media] of Object.entries(stub.message)) {
    if (!media || typeof media !== "object") {
      clonedMsg[field] = media;
      continue;
    }
    clonedMsg[field] = {
      ...media,
      ...(media.mediaKey ? { mediaKey: toBufferIfSerialized(media.mediaKey) } : {}),
      ...(media.fileSha256 ? { fileSha256: toBufferIfSerialized(media.fileSha256) } : {}),
      ...(media.fileEncSha256 ? { fileEncSha256: toBufferIfSerialized(media.fileEncSha256) } : {}),
    };
  }
  return { ...stub, message: clonedMsg };
}

function isViewOnceWrapper(rawMessage, unwrapped) {
  return Boolean(
    rawMessage?.viewOnceMessage ||
      rawMessage?.viewOnceMessageV2 ||
      rawMessage?.viewOnceMessageV2Extension ||
      rawMessage?.ephemeralMessage?.message?.viewOnceMessage ||
      rawMessage?.ephemeralMessage?.message?.viewOnceMessageV2 ||
      rawMessage?.ephemeralMessage?.message?.viewOnceMessageV2Extension ||
      rawMessage?.deviceSentMessage?.message?.viewOnceMessageV2 ||
      unwrapped?.imageMessage?.viewOnce ||
      unwrapped?.videoMessage?.viewOnce ||
      unwrapped?.ptvMessage?.viewOnce ||
      unwrapped?.audioMessage?.viewOnce
  );
}

function buildLeanMediaStub(msg, unwrapped) {
  if (!unwrapped) return { mediaKind: null, mediaStub: null, isViewOnce: false };
  const isViewOnce = isViewOnceWrapper(msg?.message, unwrapped);
  const types = [
    ["imageMessage", "image"],
    ["videoMessage", "video"],
    ["ptvMessage", "video"],
    ["audioMessage", "audio"],
    ["stickerMessage", "sticker"],
    ["documentMessage", "document"],
  ];
  for (const [field, kind] of types) {
    if (unwrapped[field]) {
      const cloned = { ...unwrapped[field] };
      delete cloned.jpegThumbnail;
      delete cloned.scansSidecar;
      return {
        mediaKind: kind,
        isViewOnce,
        mediaStub: {
          key: msg.key,
          message: { [field]: cloned },
        },
      };
    }
  }
  return { mediaKind: null, mediaStub: null, isViewOnce: false };
}

function buildGhostRecord(msg) {
  const id = msg?.key?.id;
  const chatJid = msg?.key?.remoteJid;
  if (!id || !chatJid) return null;

  const senderJid =
    msg.key.participantPn ||
    msg.key.participantAlt ||
    msg.key.participant ||
    chatJid;

  if (msg?.key?.isViewOnce && !msg?.message) {
    return {
      id,
      chatJid,
      senderJid,
      senderNumber: numberFromJid(senderJid),
      pushName: msg.pushName || "",
      ts: Date.now(),
      text: "",
      mediaKind: null,
      isViewOnce: true,
      unavailableViewOnce: true,
      mediaStub: null,
    };
  }

  const unwrapped = unwrapMessageContent(msg.message);
  if (!unwrapped || unwrapped.protocolMessage) return null;

  const text = String(extractText(msg) || "").slice(0, 2000);
  const { mediaKind, mediaStub, isViewOnce } = buildLeanMediaStub(msg, unwrapped);
  if (!text && !mediaKind) return null;

  return {
    id,
    chatJid,
    senderJid,
    senderNumber: numberFromJid(senderJid),
    pushName: msg.pushName || "",
    ts: Date.now(),
    text,
    mediaKind,
    isViewOnce,
    unavailableViewOnce: false,
    mediaStub,
  };
}

function insertIntoRamCache(record, maxMessages = cfg.GHOST_RAM_MAX_MESSAGES) {
  const key = `${record.chatJid}:${record.id}`;
  if (ghostRamCache.has(key)) {
    ghostRamCache.delete(key);
  }
  ghostRamCache.set(key, record);
  const cap = Math.max(1, Number(maxMessages) || 10_000);
  while (ghostRamCache.size > cap) {
    const oldestKey = ghostRamCache.keys().next().value;
    ghostRamCache.delete(oldestKey);
  }
}

async function trimLogFileIfOversized(logPath, maxBytes) {
  if (isRotating) return;
  isRotating = true;
  try {
    const stat = await fsp.stat(logPath).catch(() => null);
    if (!stat || stat.size <= maxBytes) return;

    // Potong separuh bagian terlama agar ukuran turun ~50% dan sejajar baris (\n).
    const keepBytes = Math.max(1024, Math.floor(maxBytes * 0.55));
    const startOffset = Math.max(0, stat.size - keepBytes);
    const fd = await fsp.open(logPath, "r");
    let sliced;
    try {
      const length = stat.size - startOffset;
      const buf = Buffer.allocUnsafe(length);
      const { bytesRead } = await fd.read(buf, 0, length, startOffset);
      sliced = buf.subarray(0, bytesRead);
    } finally {
      await fd.close();
    }

    const firstNewline = sliced.indexOf(0x0a);
    const aligned = firstNewline >= 0 ? sliced.subarray(firstNewline + 1) : sliced;
    const tempPath = `${logPath}.tmp`;
    await fsp.writeFile(tempPath, aligned);
    await fsp.rename(tempPath, logPath);
  } catch (err) {
    console.error("[GHOST] Gagal merotasi log:", err?.message || err);
  } finally {
    isRotating = false;
  }
}

async function appendGhostLogLine(record, options = {}) {
  const logPath = path.resolve(options.logPath || cfg.GHOST_LOG_PATH);
  const maxBytes = Number(options.maxBytes || cfg.GHOST_LOG_MAX_BYTES || 50 * 1024 * 1024);
  await fsp.mkdir(path.dirname(logPath), { recursive: true });
  await fsp.appendFile(logPath, `${JSON.stringify(record)}\n`, "utf8");

  writesSinceSizeCheck += 1;
  if (options.forceSizeCheck || writesSinceSizeCheck >= 100) {
    writesSinceSizeCheck = 0;
    await trimLogFileIfOversized(logPath, maxBytes);
  }
}

async function cacheViewOnceBuffer(record, downloadImpl = downloadMediaMessage) {
  if (!record?.isViewOnce || !record?.mediaStub) return;
  const mediaField = Object.keys(record.mediaStub.message || {})[0];
  const mediaObj = record.mediaStub.message?.[mediaField];
  const declared = Number(mediaObj?.fileLength || 0);
  if (declared > 8 * 1024 * 1024) return;
  if (!mediaObj?.url && !mediaObj?.directPath) return;
  try {
    const stream = await downloadImpl(rehydrateMediaStub(record.mediaStub), "stream", {});
    const chunks = [];
    let size = 0;
    for await (const chunk of stream) {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) {
        stream.destroy();
        return;
      }
      chunks.push(chunk);
    }
    if (!size) return;
    const key = `${record.chatJid}:${record.id}`;
    viewOnceBufferCache.delete(key);
    viewOnceBufferCache.set(key, {
      kind: record.mediaKind,
      media: mediaObj,
      buffer: Buffer.concat(chunks, size),
    });
    while (viewOnceBufferCache.size > 50) {
      viewOnceBufferCache.delete(viewOnceBufferCache.keys().next().value);
    }
  } catch {
    // Abaikan jika gagal unduh awal; fallback metadata tetap ada.
  }
}

function getCachedViewOnceBuffer(chatJid, messageId) {
  const exact = viewOnceBufferCache.get(`${chatJid}:${messageId}`);
  if (exact) return exact;
  for (const [key, val] of viewOnceBufferCache.entries()) {
    if (key.endsWith(`:${messageId}`)) return val;
  }
  return null;
}

async function recordGhostMessage(msg, options = {}) {
  const record = buildGhostRecord(msg);
  if (!record) return null;
  insertIntoRamCache(record, options.maxMessages);
  appendGhostLogLine(record, options).catch((err) => {
    console.error("[GHOST] Gagal menulis log:", err?.message || err);
  });
  if (record.isViewOnce) {
    console.log(
      `[GHOST] ViewOnce tercatat: id=${record.id} chat=${record.chatJid} unavailable=${Boolean(record.unavailableViewOnce)}`
    );
  }
  if (record.isViewOnce && !record.unavailableViewOnce) {
    cacheViewOnceBuffer(record, options.downloadMediaMessage).catch(() => {});
  }
  return record;
}

async function findInGhostLogFile(chatJid, messageId, logPath = cfg.GHOST_LOG_PATH) {
  const resolved = path.resolve(logPath);
  if (!fs.existsSync(resolved)) return null;

  let matched = null;
  const stream = fs.createReadStream(resolved, { encoding: "utf8" });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of rl) {
      if (!line) continue;
      if (!line.includes(messageId)) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed.id === messageId && (!chatJid || parsed.chatJid === chatJid)) {
          matched = parsed;
        }
      } catch {
        // Lewati baris log yang rusak.
      }
    }
  } finally {
    rl.close();
    stream.destroy();
  }
  return matched;
}

async function findGhostMessage(chatJid, messageId, options = {}) {
  if (!messageId) return null;
  const ramHit = ghostRamCache.get(`${chatJid}:${messageId}`);
  if (ramHit) return { source: "ram", record: ramHit };
  for (const rec of ghostRamCache.values()) {
    if (rec.id === messageId) return { source: "ram", record: rec };
  }
  const diskExact = await findInGhostLogFile(chatJid, messageId, options.logPath);
  if (diskExact) return { source: "log", record: diskExact };
  const diskAny = await findInGhostLogFile(null, messageId, options.logPath);
  if (diskAny) return { source: "log", record: diskAny };
  return null;
}

function recordDeletedArchive(record) {
  const list = deletedArchive.get(record.chatJid) || [];
  list.push({
    id: record.id,
    senderNumber: record.senderNumber,
    text: record.text,
    mediaKind: record.mediaKind,
    deletedAt: Date.now(),
  });
  if (list.length > 20) list.shift();
  deletedArchive.set(record.chatJid, list);
}

function getDeletedArchive(chatJid) {
  return deletedArchive.get(chatJid) || [];
}

function getGhostStats() {
  return {
    ramCount: ghostRamCache.size,
    ramCap: cfg.GHOST_RAM_MAX_MESSAGES,
  };
}

module.exports = {
  appendGhostLogLine,
  buildGhostRecord,
  findGhostMessage,
  findInGhostLogFile,
  getCachedViewOnceBuffer,
  getDeletedArchive,
  getGhostStats,
  ghostRamCache,
  insertIntoRamCache,
  recordDeletedArchive,
  recordGhostMessage,
  rehydrateMediaStub,
  trimLogFileIfOversized,
  viewOnceBufferCache,
};
