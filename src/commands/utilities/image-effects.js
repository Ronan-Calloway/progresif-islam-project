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
const { numberFromJid } = require("../../core/whatsapp.js");
const {
  applyImageFilter,
  buildBratSticker,
  buildQcSticker,
  buildSmemeSticker,
  downloadVisualAsPngOrImage,
  fetchEmojiMixSticker,
  splitEmojiPair,
} = require("../../services/image-effects.js");

const IMAGE_FILTER_COMMANDS = new Set([
  "bw",
  "grayscale",
  "invert",
  "negatif",
  "blur",
  "pixelate",
  "mirror",
  "flip",
  "rotate",
  "circle",
]);

async function handleImageFilterAndViralStickerCommand(sock, chatJid, senderJid, text, message, deps = {}) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();

  if (cmd === "brat") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .brat <teks>" });
      return true;
    }
    if (arg.length > 120) {
      await sock.sendMessage(chatJid, { text: "Teks .brat maksimal 120 karakter." });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    const sticker = await buildBratSticker(arg);
    await sock.sendMessage(chatJid, { sticker });
    return true;
  }

  if (cmd === "qc") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .qc <teks>" });
      return true;
    }
    if (arg.length > 220) {
      await sock.sendMessage(chatJid, { text: "Teks .qc maksimal 220 karakter." });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    const authorName = message?.pushName || `@${numberFromJid(senderJid || chatJid)}`;
    let avatarBuffer = null;
    if (senderJid && typeof sock?.profilePictureUrl === "function") {
      try {
        const ppUrl = await sock.profilePictureUrl(senderJid, "image");
        if (ppUrl) {
          const res = await (deps.fetchImpl || globalThis.fetch)(ppUrl, { signal: AbortSignal.timeout(4000) });
          if (res.ok) avatarBuffer = Buffer.from(await res.arrayBuffer());
        }
      } catch {
        avatarBuffer = null;
      }
    }
    const sticker = await buildQcSticker({ authorName, text: arg, avatarBuffer });
    await sock.sendMessage(chatJid, { sticker });
    return true;
  }

  if (cmd === "emojimix") {
    const pair = splitEmojiPair(arg);
    if (!pair) {
      await sock.sendMessage(chatJid, { text: "Format: .emojimix 😍+🔥 (atau pisahkan dengan spasi)" });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    try {
      const sticker = await fetchEmojiMixSticker(pair[0], pair[1], deps.fetchImpl);
      await sock.sendMessage(chatJid, { sticker });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: error?.message || "Gagal menggabungkan emoji." });
    }
    return true;
  }

  if (cmd === "smeme") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .smeme <teks atas>|<teks bawah> (balas/kirim gambar atau stiker)." });
      return true;
    }
    const visual = await downloadVisualAsPngOrImage(message, deps.downloadMediaMessage).catch((err) => ({ error: err }));
    if (!visual) {
      await sock.sendMessage(chatJid, { text: "Kirim atau balas gambar/stiker dengan *.smeme <atas>|<bawah>*." });
      return true;
    }
    if (visual.error) {
      await sock.sendMessage(chatJid, { text: `Gagal mengunduh media: ${visual.error.message}` });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    const [rawTop, rawBottom] = arg.includes("|") ? arg.split("|", 2) : ["", arg];
    const sticker = await buildSmemeSticker(visual.buffer, rawTop.trim(), (rawBottom || "").trim());
    await sock.sendMessage(chatJid, { sticker });
    return true;
  }

  if (!IMAGE_FILTER_COMMANDS.has(cmd)) return false;

  if (state.mediaEditInFlight) {
    await sock.sendMessage(chatJid, { text: "Proses media lain sedang berjalan; coba lagi sebentar." });
    return true;
  }

  let visual;
  state.mediaEditInFlight = true;
  try {
    visual = await downloadVisualAsPngOrImage(message, deps.downloadMediaMessage);
    if (!visual) {
      await sock.sendMessage(chatJid, { text: `Kirim atau balas gambar/stiker dengan *.${cmd}*.` });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    const output = await applyImageFilter(visual.buffer, cmd, arg);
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
  IMAGE_FILTER_COMMANDS,
  handleImageFilterAndViralStickerCommand,
};
