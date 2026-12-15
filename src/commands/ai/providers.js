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
const { numberFromJid, unwrapMessageContent } = require("../../core/whatsapp.js");
const { generateProviderResponse } = require("../../services/ai-providers.js");

const MAX_CONVERSATION_ENTRIES = 200;

function getConversationHistory(chatJid, provider) {
  const key = `${chatJid}:${provider}`;
  const entry = state.aiConversations.get(key);
  if (!entry) return [];
  const ttl = Number(cfg.AI_MEMORY_TTL_MS) || 30 * 60 * 1000;
  if (Date.now() - entry.updatedAt > ttl) {
    state.aiConversations.delete(key);
    return [];
  }
  return entry.turns;
}

function appendConversationTurn(chatJid, provider, userText, assistantText) {
  const key = `${chatJid}:${provider}`;
  const existing = getConversationHistory(chatJid, provider);
  const maxMessages = Math.max(2, (Number(cfg.AI_MEMORY_MAX_TURNS) || 6) * 2);
  const turns = [
    ...existing,
    { role: "user", content: userText },
    { role: "assistant", content: assistantText },
  ].slice(-maxMessages);

  if (!state.aiConversations.has(key) && state.aiConversations.size >= MAX_CONVERSATION_ENTRIES) {
    state.aiConversations.delete(state.aiConversations.keys().next().value);
  }
  state.aiConversations.set(key, { turns, updatedAt: Date.now() });
}

function clearChatAiMemory(chatJid, provider = null) {
  if (provider) {
    state.aiConversations.delete(`${chatJid}:${provider}`);
    return;
  }
  for (const key of state.aiConversations.keys()) {
    if (key.startsWith(`${chatJid}:`)) {
      state.aiConversations.delete(key);
    }
  }
}

function extractQuotedText(message) {
  const content = unwrapMessageContent(message?.message);
  const quoted = unwrapMessageContent(content?.extendedTextMessage?.contextInfo?.quotedMessage);
  if (!quoted) return "";
  return (
    quoted.conversation ||
    quoted.extendedTextMessage?.text ||
    quoted.imageMessage?.caption ||
    quoted.videoMessage?.caption ||
    ""
  ).trim();
}

async function handleResetAiCommand(sock, chatJid) {
  clearChatAiMemory(chatJid);
  await sock.sendMessage(chatJid, {
    text: "🧹 Memori percakapan AI untuk chat ini telah direset.",
  });
  return true;
}

async function handleProviderAiChat(sock, chatJid, senderJid, text, options = {}) {
  const match = text.match(/^\.(groq|gemini|openrouter|soshumai|cerebras)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const command = match[1].toLowerCase();
  const provider = command === "soshumai" ? "openrouter-soshum" : command;
  const prompt = (match[2] || "").trim();
  if (!prompt) {
    await sock.sendMessage(chatJid, { text: `Format: .${command} <pertanyaan>` });
    return true;
  }
  if (prompt.toLowerCase() === "reset") {
    clearChatAiMemory(chatJid, provider);
    await sock.sendMessage(chatJid, {
      text: `🧹 Memori percakapan .${command} untuk chat ini telah direset.`,
    });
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
    const quoted = extractQuotedText(options.message);
    const effectivePrompt = quoted
      ? `[Konteks pesan yang dibalas: "${quoted.slice(0, 500)}"]\n${prompt}`
      : prompt;
    const history = getConversationHistory(chatJid, provider);
    const answer = await generateProviderResponse(provider, effectivePrompt, cfg, options.fetchImpl, {
      history,
    });
    appendConversationTurn(chatJid, provider, effectivePrompt, answer);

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
  clearChatAiMemory,
  getConversationHistory,
  handleProviderAiChat,
  handleResetAiCommand,
};
