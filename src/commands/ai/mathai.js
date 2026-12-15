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
const store = require("../../core/store.js");
const state = require("../../core/state.js");
const { isConfiguredOwnerJid, numberFromJid } = require("../../core/whatsapp.js");
const { getImageToSkinSource } = require("../../services/image-to-skin.js");
const {
  generateCloudMathFromImage,
  generateCloudMathResponse,
  getLocalDateKey,
  sanitizeMathErrorMessage,
} = require("../../services/math-ai.js");
const { renderMathSolution } = require("../../services/math-image.js");

async function handleDeprecatedAiCommand(sock, chatJid) {
  await sock.sendMessage(chatJid, { text: "Command .ai sudah diganti. Gunakan .mathai <soal matematika>." });
}

async function handleMathAiChat(sock, chatJid, senderJid, text, options = {}) {
  const prompt = text.replace(/^\.mathai\b/i, "").trim();
  const hasImage = Boolean(options.message && getImageToSkinSource(options.message));
  if (!prompt && !hasImage) {
    await sock.sendMessage(chatJid, {
      text: "Format: .mathai <soal matematika> (atau kirim/balas foto soal dengan .mathai)",
    });
    return;
  }
  if (!cfg.OLLAMA_CHAT_ENABLED) {
    await sock.sendMessage(chatJid, { text: "Asisten matematika sedang dinonaktifkan." });
    return;
  }
  if (prompt.length > cfg.OLLAMA_MATHAI_MAX_PROMPT_CHARS) {
    await sock.sendMessage(chatJid, {
      text: `Soal terlalu panjang. Maksimal ${cfg.OLLAMA_MATHAI_MAX_PROMPT_CHARS} karakter.`,
    });
    return;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .mathai diminta di ${chatJid}; soal tidak dikirim ke Cloud AI.`);
    return;
  }

  const apiKey = String(cfg.MATH_AI_PROXY_API_KEY || cfg.IMAGE_SKIN_PROXY_API_KEY || "").trim();
  const hasVisionFallback = hasImage && Boolean(String(cfg.GEMINI_API_KEY || "").trim());
  if (!apiKey && !hasVisionFallback) {
    await sock.sendMessage(chatJid, {
      text: "Provider cloud .mathai belum dikonfigurasi. Isi IMAGE_SKIN_PROXY_API_KEY (atau MATH_AI_PROXY_API_KEY) di file .env lalu mulai ulang bot.",
    });
    return;
  }

  if (state.aiRequestInFlight) {
    await sock.sendMessage(chatJid, { text: "AI sedang memproses soal lain; coba lagi sebentar." });
    return;
  }

  const isOwner = Boolean(options.isOwner) || isConfiguredOwnerJid(senderJid, chatJid);
  const dailyLimit = Math.max(1, Number(cfg.MATH_AI_DAILY_LIMIT_PER_GROUP) || 5);
  const dateKey = getLocalDateKey();
  if (!isOwner) {
    const usedToday = store.getDailyCommandCount(chatJid, "mathai", dateKey);
    if (usedToday >= dailyLimit) {
      await sock.sendMessage(chatJid, {
        text: `Batas penggunaan .mathai hari ini sudah mencapai ${usedToday}/${dailyLimit} untuk chat/grup ini. Coba lagi besok.`,
      });
      return;
    }
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "mathai");
  const cooldownLeft = cfg.OLLAMA_MATHAI_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Asisten matematika bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "mathai", Date.now());
  if (!isOwner) store.incrementDailyCommandCount(chatJid, "mathai", dateKey);
  state.aiRequestInFlight = true;
  try {
    await sock.sendMessage(chatJid, {
      text: hasImage
        ? "Sedang membaca soal dari gambar & menyelesaikannya dengan Cloud AI, mohon tunggu..."
        : "Sedang menyelesaikan soal dengan Cloud AI, mohon tunggu...",
    });
    const answer = hasImage
      ? await generateCloudMathFromImage(options.message, prompt, cfg, options)
      : await generateCloudMathResponse(prompt, cfg, options.fetchImpl);
    const images = renderMathSolution(answer);
    for (const [index, image] of images.entries()) {
      await sock.sendMessage(chatJid, {
        image,
        mimetype: "image/png",
        caption: images.length > 1 ? `Penyelesaian matematika (${index + 1}/${images.length})` : "Penyelesaian matematika",
      });
    }
  } catch (error) {
    const safeMessage = sanitizeMathErrorMessage(error?.message || "kesalahan layanan AI tidak diketahui", apiKey);
    console.error(`[MATHAI] Gagal memproses soal (${safeMessage}).`);
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError" ||
      /timeout|aborted/i.test(error?.message || "");
    await sock.sendMessage(chatJid, {
      text: timedOut
        ? "Layanan Cloud AI belum selesai menyelesaikan soal sebelum batas waktu. Coba pecah soal menjadi beberapa bagian atau sederhanakan prompt."
        : `Asisten matematika gagal: ${safeMessage || "kesalahan layanan Cloud AI"}`,
    });
  } finally {
    state.aiRequestInFlight = false;
  }
}

module.exports = {
  handleDeprecatedAiCommand,
  handleMathAiChat,
};
