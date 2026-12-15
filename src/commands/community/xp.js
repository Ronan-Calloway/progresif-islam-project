/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const { Resvg } = require("@resvg/resvg-js");
const store = require("../../core/store.js");
const { numberFromJid, parseModerationTarget } = require("../../core/whatsapp.js");

const XP_COMMANDS = new Set(["xp", "level", "rank", "topxp"]);
const XP_COOLDOWN_MS = 30_000;
const xpCooldowns = new Map();

function computeLevelFromXp(xp) {
  const safeXp = Math.max(0, Number(xp || 0));
  const level = Math.floor(Math.sqrt(safeXp / 25)) + 1;
  const currentFloor = 25 * ((level - 1) ** 2);
  const nextFloor = 25 * (level ** 2);
  const inLevel = safeXp - currentFloor;
  const needed = Math.max(1, nextFloor - currentFloor);
  return { xp: safeXp, level, inLevel, needed };
}

function recordChatXpActivity(chatJid, senderJid) {
  if (!chatJid || !senderJid || !chatJid.endsWith("@g.us")) return null;
  const num = numberFromJid(senderJid);
  if (!num) return null;
  const key = `${chatJid}:${num}`;
  const now = Date.now();
  if (now - (xpCooldowns.get(key) || 0) < XP_COOLDOWN_MS) return null;
  xpCooldowns.set(key, now);
  return store.addChatXp(chatJid, num, 15);
}

function renderRankCardPng({ name, xp, level, inLevel, needed, rank, messages }) {
  const pct = Math.min(1, Math.max(0.03, inLevel / needed));
  const barWidth = Math.round(520 * pct);
  const safeName = String(name || "Anggota")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .slice(0, 26);

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="240">` +
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#1e293b"/></linearGradient></defs>` +
    `<rect width="800" height="240" rx="22" fill="url(#bg)"/>` +
    `<rect x="16" y="16" width="768" height="208" rx="16" fill="none" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="2"/>` +
    `<circle cx="110" cy="120" r="56" fill="#0284c7"/>` +
    `<text x="110" y="114" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="16" fill="#bae6fd">LEVEL</text>` +
    `<text x="110" y="148" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="40" font-weight="900" fill="#ffffff">${level}</text>` +
    `<text x="200" y="78" font-family="DejaVu Sans, sans-serif" font-size="30" font-weight="700" fill="#f8fafc">${safeName}</text>` +
    `<text x="740" y="78" text-anchor="end" font-family="DejaVu Sans, sans-serif" font-size="22" font-weight="700" fill="#38bdf8">${rank ? `Rank #${rank}` : ""}</text>` +
    `<text x="200" y="114" font-family="DejaVu Sans, sans-serif" font-size="18" fill="#94a3b8">${xp} XP · ${messages} pesan</text>` +
    `<rect x="200" y="142" width="520" height="26" rx="13" fill="#0f172a" stroke="#334155" stroke-width="1.5"/>` +
    `<rect x="200" y="142" width="${barWidth}" height="26" rx="13" fill="#38bdf8"/>` +
    `<text x="200" y="196" font-family="DejaVu Sans, sans-serif" font-size="15" fill="#cbd5e1">${inLevel} / ${needed} XP menuju Level ${level + 1}</text>` +
    `</svg>`;
  return new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng();
}

async function handleXpCommand(sock, chatJid, senderJid, text, message) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!XP_COMMANDS.has(cmd)) return false;

  const scope = chatJid;

  if (cmd === "topxp") {
    const top = store.listTopChatXp(scope, 10);
    if (top.length === 0) {
      await sock.sendMessage(chatJid, { text: "Belum ada aktivitas XP di chat ini." });
      return true;
    }
    const lines = top.map((row, idx) => {
      const lvl = computeLevelFromXp(row.xp).level;
      return `${idx + 1}. @${row.number} — *Lv.${lvl}* (${row.xp} XP)`;
    });
    await sock.sendMessage(chatJid, {
      text: `🏅 *Papan Peringkat XP Aktivitas*\n\n${lines.join("\n")}`,
      mentions: top.map((r) => `${r.number}@s.whatsapp.net`),
    });
    return true;
  }

  const targetJid = parseModerationTarget(arg, message) || senderJid || chatJid;
  const num = numberFromJid(targetJid);
  const rec = store.getChatXp(scope, num);
  const info = computeLevelFromXp(rec.xp);
  const board = store.listTopChatXp(scope, 100);
  const rankIdx = board.findIndex((r) => r.number === num);
  const rank = rankIdx >= 0 ? rankIdx + 1 : null;

  const card = renderRankCardPng({
    name: `@${num}`,
    xp: info.xp,
    level: info.level,
    inLevel: info.inLevel,
    needed: info.needed,
    rank,
    messages: rec.messages,
  });

  await sock.sendMessage(chatJid, {
    image: card,
    mimetype: "image/png",
    caption: `✨ *@${num}* · Level *${info.level}* (${info.xp} XP${rank ? `, Rank #${rank}` : ""})`,
    mentions: targetJid ? [targetJid] : [],
  });
  return true;
}

module.exports = {
  XP_COMMANDS,
  computeLevelFromXp,
  handleXpCommand,
  recordChatXpActivity,
  renderRankCardPng,
};
