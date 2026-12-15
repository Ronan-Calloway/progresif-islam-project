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
const {
  downloadVideoBuffer,
  getVideoCandidate,
  transformVideoBuffer,
} = require("../../services/video-effects.js");

const VIDEO_EFFECT_COMMANDS = new Set([
  "togif",
  "reversevid",
  "slowvid",
  "fastvid",
  "mutevid",
  "trimvid",
  "ssvid",
  "rotatevid",
  "squarevid",
]);

async function handleVideoEffectCommand(sock, chatJid, text, message, deps = {}) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!VIDEO_EFFECT_COMMANDS.has(cmd)) return false;

  const source = getVideoCandidate(message);
  if (!source) {
    await sock.sendMessage(chatJid, { text: `Kirim atau balas video dengan *.${cmd}*.` });
    return true;
  }
  if (cfg.DRY_RUN) return true;
  if (state.mediaEditInFlight) {
    await sock.sendMessage(chatJid, { text: "Proses media lain sedang berjalan; coba lagi sebentar." });
    return true;
  }

  state.mediaEditInFlight = true;
  try {
    const raw = await downloadVideoBuffer(source, undefined, deps.downloadMediaMessage);
    const out = await transformVideoBuffer(raw, cmd, arg);
    if (out.isImage) {
      await sock.sendMessage(chatJid, { image: out.buffer, mimetype: "image/png", caption: "📸 Frame video berhasil diambil." });
    } else {
      await sock.sendMessage(chatJid, {
        video: out.buffer,
        mimetype: "video/mp4",
        gifPlayback: out.gifPlayback,
        caption: out.gifPlayback ? "" : `🎞️ Efek *.${cmd}* selesai.`,
      });
    }
  } catch (error) {
    await sock.sendMessage(chatJid, { text: `Gagal memproses .${cmd}: ${error?.message || "video tidak valid"}` });
  } finally {
    state.mediaEditInFlight = false;
  }
  return true;
}

module.exports = {
  VIDEO_EFFECT_COMMANDS,
  handleVideoEffectCommand,
};
