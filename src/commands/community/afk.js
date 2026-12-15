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
const state = require("../../core/state.js");
const store = require("../../core/store.js");
const { numberFromJid, unwrapMessageContent } = require("../../core/whatsapp.js");

const AFK_NOTIFY_COOLDOWN_MS = 30_000;

function formatAfkDuration(ms) {
  const totalSeconds = Math.max(1, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts = [];
  if (hours > 0) parts.push(`${hours} jam`);
  if (minutes > 0) parts.push(`${minutes} menit`);
  if (parts.length === 0) parts.push(`${seconds} detik`);
  return parts.join(" ");
}

function extractContextTargets(message) {
  const content = unwrapMessageContent(message?.message);
  if (!content) return [];
  const contexts = [
    content.extendedTextMessage?.contextInfo,
    content.imageMessage?.contextInfo,
    content.videoMessage?.contextInfo,
    content.documentMessage?.contextInfo,
  ].filter(Boolean);

  const seen = new Set();
  const targets = [];
  for (const ctx of contexts) {
    for (const jid of ctx.mentionedJid || []) {
      if (jid && !seen.has(jid)) {
        seen.add(jid);
        targets.push(jid);
      }
    }
    if (ctx.participant && !seen.has(ctx.participant)) {
      seen.add(ctx.participant);
      targets.push(ctx.participant);
    }
  }
  return targets;
}

async function handleAfkCommand(sock, group, senderJid, text) {
  if (!senderJid) return true;
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .afk di grup "${group.name}".`);
    return true;
  }
  const number = numberFromJid(senderJid);
  const reason = text.replace(/^\.afk\b/i, "").trim().slice(0, 150) || "Tidak disebutkan";
  store.setGroupAfk(group.jid, number, {
    number,
    jid: senderJid,
    reason,
    since: Date.now(),
  });
  await sock.sendMessage(group.jid, {
    text: `💤 @${number} sekarang AFK (${reason}).`,
    mentions: [senderJid],
  });
  return true;
}

async function processGroupAfkActivity(sock, group, senderJid, text, message) {
  if (!senderJid || cfg.DRY_RUN) return;
  const senderNumber = numberFromJid(senderJid);

  if (!/^\.afk(?:\s|$)/i.test(text.trim())) {
    const existing = store.getGroupAfk(group.jid, senderNumber);
    if (existing) {
      store.clearGroupAfk(group.jid, senderNumber);
      const duration = formatAfkDuration(Date.now() - existing.since);
      await sock.sendMessage(group.jid, {
        text: `👋 Selamat datang kembali @${senderNumber}! Kamu AFK selama ${duration}.`,
        mentions: [senderJid],
      });
    }
  }

  const targetJids = extractContextTargets(message);
  for (const targetJid of targetJids) {
    const targetNumber = numberFromJid(targetJid);
    if (!targetNumber || targetNumber === senderNumber) continue;
    const targetAfk = store.getGroupAfk(group.jid, targetNumber);
    if (!targetAfk) continue;

    const cooldownKey = `${group.jid}:${targetNumber}`;
    const lastNotified = state.afkReplyCooldowns.get(cooldownKey) || 0;
    if (Date.now() - lastNotified < AFK_NOTIFY_COOLDOWN_MS) continue;
    state.afkReplyCooldowns.set(cooldownKey, Date.now());

    const duration = formatAfkDuration(Date.now() - targetAfk.since);
    await sock.sendMessage(group.jid, {
      text: `💤 @${targetNumber} sedang AFK sejak ${duration} lalu (alasan: ${targetAfk.reason}).`,
      mentions: [targetJid],
    });
  }
}

module.exports = {
  formatAfkDuration,
  handleAfkCommand,
  processGroupAfkActivity,
};
