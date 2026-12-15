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

const callNoticeCooldowns = new Map();
const CALL_COOLDOWN_MS = 60_000;

async function withPresence(sock, chatJid, type, fn) {
  const active = cfg.AUTO_PRESENCE_ON_HEAVY && typeof sock?.sendPresenceUpdate === "function";
  if (active) {
    try {
      await sock.sendPresenceUpdate(type, chatJid);
    } catch {
      // Abaikan kegagalan presence agar tidak membatalkan command utama.
    }
  }
  try {
    return await fn();
  } finally {
    if (active) {
      try {
        await sock.sendPresenceUpdate("paused", chatJid);
      } catch {
        // Ignore cleanup error.
      }
    }
  }
}

async function handleIncomingCalls(sock, calls = []) {
  if (!cfg.AUTO_REJECT_CALLS) return;
  for (const call of calls) {
    if (call?.status !== "offer" || !call?.id || !call?.from) continue;
    if (cfg.DRY_RUN) continue;
    try {
      if (typeof sock?.rejectCall === "function") {
        await sock.rejectCall(call.id, call.from);
      }
      const lastSent = callNoticeCooldowns.get(call.from) || 0;
      if (Date.now() - lastSent > CALL_COOLDOWN_MS) {
        callNoticeCooldowns.set(call.from, Date.now());
        await sock.sendMessage(call.from, {
          text: "📵 Panggilan ditolak otomatis: nomor ini adalah akun bot WhatsApp dan tidak menerima panggilan suara/video. Silakan kirim pesan teks (.menu).",
        });
      }
    } catch (err) {
      console.error("[CALL] Gagal menolak panggilan:", err?.message || err);
    }
  }
}

module.exports = {
  callNoticeCooldowns,
  handleIncomingCalls,
  withPresence,
};
