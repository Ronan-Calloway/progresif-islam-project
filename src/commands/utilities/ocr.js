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
const { splitTextIntoChunks } = require("../../core/text.js");
const { numberFromJid } = require("../../core/whatsapp.js");
const { getImageToSkinSource, sanitizeErrorMessage } = require("../../services/image-to-skin.js");
const { extractTextFromImageMessage } = require("../../services/ocr.js");

async function handleOcrCommand(sock, chatJid, senderJid, text, message, deps = {}) {
  const source = getImageToSkinSource(message);
  if (!source) {
    await sock.sendMessage(chatJid, {
      text: "Kirim gambar dengan caption *.ocr*, atau balas gambar dengan *.ocr*.",
    });
    return true;
  }

  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Command .ocr di ${chatJid}; gambar tidak diproses.`);
    return true;
  }
  if (state.aiRequestInFlight) {
    await sock.sendMessage(chatJid, { text: "AI sedang memproses permintaan lain; coba lagi sebentar." });
    return true;
  }

  const hasVisionKey =
    Boolean(String(cfg.IMAGE_SKIN_PROXY_API_KEY || cfg.MATH_AI_PROXY_API_KEY || "").trim()) ||
    Boolean(String(cfg.GEMINI_API_KEY || "").trim());
  if (!hasVisionKey) {
    await sock.sendMessage(chatJid, {
      text: "Layanan OCR belum dikonfigurasi. Isi IMAGE_SKIN_PROXY_API_KEY atau GEMINI_API_KEY di file .env.",
    });
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "ocr");
  const cooldownLeft = cfg.OCR_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `OCR bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  const instruction = text.replace(/^\.ocr\b/i, "").trim();
  store.markGroupMemberCommandUsed(chatJid, number, "ocr", Date.now());
  state.aiRequestInFlight = true;
  try {
    const extracted = await extractTextFromImageMessage(message, instruction, cfg, deps);
    const chunks = splitTextIntoChunks(extracted, 3500);
    for (const [index, chunk] of chunks.entries()) {
      await sock.sendMessage(chatJid, {
        text: index === 0 ? `📄 *Hasil OCR:*\n${chunk}` : chunk,
      });
    }
  } catch (error) {
    const apiKey = cfg.IMAGE_SKIN_PROXY_API_KEY || cfg.GEMINI_API_KEY || "";
    const safeMsg = sanitizeErrorMessage(error?.message || "layanan OCR gagal", apiKey);
    console.error(`[OCR] Gagal memproses gambar: ${safeMsg}`);
    await sock.sendMessage(chatJid, {
      text: `OCR gagal: ${safeMsg}`,
    });
  } finally {
    state.aiRequestInFlight = false;
  }
  return true;
}

module.exports = {
  handleOcrCommand,
};
