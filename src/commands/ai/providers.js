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
const { splitTextIntoChunks } = require("../../core/text.js");
const { numberFromJid } = require("../../core/whatsapp.js");
const { generateProviderResponse } = require("../../services/ai-providers.js");

async function handleProviderAiChat(sock, chatJid, senderJid, text) {
  const match = text.match(/^\.(groq|gemini|openrouter|soshumai|cerebras)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const command = match[1].toLowerCase();
  const provider = command === "soshumai" ? "openrouter-soshum" : command;
  const prompt = (match[2] || "").trim();
  if (!prompt) {
    await sock.sendMessage(chatJid, { text: `Format: .${command} <pertanyaan>` });
    return true;
  }
  if (!cfg.AI_PROVIDER_CHAT_ENABLED) {
    await sock.sendMessage(chatJid, { text: "Chat AI sedang dinonaktifkan." });
    return true;
  }
  if (prompt.length > cfg.OLLAMA_CHAT_MAX_PROMPT_CHARS) {
    await sock.sendMessage(chatJid, {
      text: `Pertanyaan terlalu panjang. Maksimal ${cfg.OLLAMA_CHAT_MAX_PROMPT_CHARS} karakter.`,
    });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Chat ${command} diminta di ${chatJid}; prompt tidak dikirim ke provider.`);
    return true;
  }
  if (state.aiRequestInFlight) {
    await sock.sendMessage(chatJid, { text: "AI sedang menjawab pesan lain; coba lagi sebentar." });
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const cooldownKey = `ai-${command}`;
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, cooldownKey);
  const cooldownLeft = cfg.OLLAMA_CHAT_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `AI ${command} bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, cooldownKey, Date.now());
  state.aiRequestInFlight = true;
  try {
    const answer = await generateProviderResponse(provider, prompt, cfg);
    const chunks = command === "soshumai" ? splitTextIntoChunks(answer, 3500) : [answer];
    for (const [index, chunk] of chunks.entries()) {
      await sock.sendMessage(chatJid, {
        text: chunks.length > 1 ? `Bagian ${index + 1}/${chunks.length}\n${chunk}` : chunk,
      });
    }
  } catch (error) {
    console.error(`[AI ${command.toUpperCase()}] Permintaan gagal: ${error?.message || "error tidak diketahui"}`);
    const missingKey = error?.message === "API key belum diatur pada environment.";
    await sock.sendMessage(chatJid, {
      text: missingKey
        ? `API key ${command === "soshumai" ? "OPENROUTER_API_KEY" : `${command.toUpperCase()}_API_KEY`} belum diatur di file .env lalu mulai ulang bot.`
        : `AI ${command} gagal: ${String(error?.message || "provider tidak tersedia").slice(0, 300)}`,
    });
  } finally {
    state.aiRequestInFlight = false;
  }
  return true;
}

module.exports = {
  handleProviderAiChat,
};

