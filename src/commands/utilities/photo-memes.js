/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const sharp = require("sharp");
const cfg = require("../../../config.js");
const state = require("../../core/state.js");
const { numberFromJid, parseModerationTarget } = require("../../core/whatsapp.js");
const { downloadVisualAsPngOrImage } = require("../../services/image-effects.js");
const {
  applyAdvancedPhotoFilter,
  renderCertificatePng,
  renderFakeTweetPng,
  renderRipMeme,
  renderTriggeredMeme,
  renderWantedMeme,
  renderWastedMeme,
} = require("../../services/photo-memes.js");

const PHOTO_MEME_COMMANDS = new Set([
  "sepia",
  "sharpen",
  "emboss",
  "vignette",
  "bright",
  "dark",
  "tint",
  "border",
  "wanted",
  "triggered",
  "wasted",
  "rip",
  "sertifikat",
  "faketweet",
]);

async function resolveTargetOrVisualBuffer(sock, senderJid, arg, message, deps) {
  const visual = await downloadVisualAsPngOrImage(message, deps.downloadMediaMessage).catch(() => null);
  if (visual?.buffer) return visual.buffer;

  const targetJid = parseModerationTarget(arg, message) || senderJid;
  if (targetJid && typeof sock?.profilePictureUrl === "function") {
    try {
      const ppUrl = await sock.profilePictureUrl(targetJid, "image");
      if (ppUrl) {
        const res = await (deps.fetchImpl || globalThis.fetch)(ppUrl, { signal: AbortSignal.timeout(4500) });
        if (res.ok) return Buffer.from(await res.arrayBuffer());
      }
    } catch {
      // Fallback ke avatar default berwarna di bawah.
    }
  }
  return sharp({ create: { width: 512, height: 512, channels: 3, background: { r: 30, g: 58, b: 138 } } })
    .png()
    .toBuffer();
}

async function handlePhotoMemeCommand(sock, chatJid, senderJid, text, message, deps = {}) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!PHOTO_MEME_COMMANDS.has(cmd)) return false;

  if (cmd === "sertifikat") {
    const parts = arg.split("|").map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) {
      await sock.sendMessage(chatJid, { text: "Format: .sertifikat <nama> | <penghargaan>" });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    const png = await renderCertificatePng(parts[0], parts[1]);
    await sock.sendMessage(chatJid, { image: png, mimetype: "image/png" });
    return true;
  }

  if (cmd === "faketweet") {
    const parts = arg.split("|").map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) {
      await sock.sendMessage(chatJid, { text: "Format: .faketweet <nama> | <isi tweet>" });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    const png = await renderFakeTweetPng({
      author: parts[0],
      handle: parts[0].toLowerCase().replace(/\s+/g, "_"),
      body: parts[1],
    });
    await sock.sendMessage(chatJid, { image: png, mimetype: "image/png" });
    return true;
  }

  if (["wanted", "triggered", "wasted", "rip"].includes(cmd)) {
    if (cfg.DRY_RUN) return true;
    const buf = await resolveTargetOrVisualBuffer(sock, senderJid, arg, message, deps);
    const targetJid = parseModerationTarget(arg, message);
    const label = targetJid ? `@${numberFromJid(targetJid)}` : (arg || `@${numberFromJid(senderJid || chatJid)}`);
    const out =
      cmd === "wanted"
        ? await renderWantedMeme(buf, label)
        : cmd === "triggered"
        ? await renderTriggeredMeme(buf)
        : cmd === "wasted"
        ? await renderWastedMeme(buf)
        : await renderRipMeme(buf, label);
    await sock.sendMessage(chatJid, { image: out, mimetype: "image/png" });
    return true;
  }

  if (state.mediaEditInFlight) {
    await sock.sendMessage(chatJid, { text: "Proses media lain sedang berjalan; coba lagi sebentar." });
    return true;
  }

  state.mediaEditInFlight = true;
  try {
    const visual = await downloadVisualAsPngOrImage(message, deps.downloadMediaMessage);
    if (!visual) {
      await sock.sendMessage(chatJid, { text: `Kirim atau balas gambar/stiker dengan *.${cmd}*.` });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    const output = await applyAdvancedPhotoFilter(visual.buffer, cmd, arg);
    await sock.sendMessage(chatJid, {
      image: output,
      mimetype: "image/png",
      caption: `🎨 Efek *.${cmd}* selesai.`,
    });
  } catch (error) {
    await sock.sendMessage(chatJid, { text: `Gagal memproses .${cmd}: ${error?.message || "media tidak valid"}` });
  } finally {
    state.mediaEditInFlight = false;
  }
  return true;
}

module.exports = {
  PHOTO_MEME_COMMANDS,
  handlePhotoMemeCommand,
};
