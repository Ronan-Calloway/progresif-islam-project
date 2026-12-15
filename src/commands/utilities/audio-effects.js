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
const { numberFromJid } = require("../../core/whatsapp.js");
const {
  downloadAudioSourceBuffer,
  getAudioOrVideoSource,
  transformAudioBuffer,
} = require("../../services/audio-effects.js");

const AUDIO_COMMANDS = new Set([
  "bass",
  "nightcore",
  "slow",
  "fast",
  "chipmunk",
  "deep",
  "robot",
  "echo",
  "reverseaudio",
  "earrape",
  "tovn",
  "toaudio",
]);

function inferExtension(source) {
  const mime = String(source?.media?.mimetype || "").toLowerCase();
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("mp4") || source?.kind === "video") return "mp4";
  return "bin";
}

async function handleAudioEffectCommand(sock, chatJid, senderJid, text, message, deps = {}) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s|$)/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  if (!AUDIO_COMMANDS.has(cmd)) return false;

  const source = getAudioOrVideoSource(message);
  if (!source) {
    await sock.sendMessage(chatJid, {
      text: `Balas atau kirim audio/voice note/video dengan *.${cmd}*.`,
    });
    return true;
  }

  if (cmd === "toaudio" && source.kind !== "video") {
    await sock.sendMessage(chatJid, {
      text: "Perintah *.toaudio* digunakan dengan mengirim atau membalas video.",
    });
    return true;
  }

  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .${cmd} di ${chatJid}; audio tidak diproses.`);
    return true;
  }

  if (state.audioEffectInFlight) {
    await sock.sendMessage(chatJid, { text: "Proses audio lain sedang berjalan; coba lagi sebentar." });
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "audio-fx");
  const cooldownLeft = 10_000 - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Efek audio bisa dipakai lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "audio-fx", Date.now());
  state.audioEffectInFlight = true;
  try {
    const raw = await downloadAudioSourceBuffer(source, undefined, deps.downloadMediaMessage);
    const result = await transformAudioBuffer(raw, cmd, inferExtension(source));
    await sock.sendMessage(chatJid, {
      audio: result.buffer,
      mimetype: result.mimetype,
      ptt: result.ptt,
    });
  } catch (error) {
    await sock.sendMessage(chatJid, {
      text: `Gagal memproses .${cmd}: ${error?.message || "media tidak valid"}`,
    });
  } finally {
    state.audioEffectInFlight = false;
  }
  return true;
}

module.exports = {
  AUDIO_COMMANDS,
  handleAudioEffectCommand,
};
