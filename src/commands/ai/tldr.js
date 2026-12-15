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
const { numberFromJid, unwrapMessageContent } = require("../../core/whatsapp.js");
const { generateProviderResponse } = require("../../services/ai-providers.js");

const MAX_HISTORY_PER_GROUP = 60;

function recordGroupMessageForSummary(groupJid, senderJid, text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean || clean.startsWith(".") || clean.startsWith("!")) return;
  const sender = numberFromJid(senderJid) || "anggota";
  const list = state.groupMessageHistory.get(groupJid) || [];
  list.push({ sender, text: clean.slice(0, 400), timestamp: Date.now() });
  if (list.length > MAX_HISTORY_PER_GROUP) {
    list.splice(0, list.length - MAX_HISTORY_PER_GROUP);
  }
  state.groupMessageHistory.set(groupJid, list);
}

function selectSummaryProvider(config) {
  if (config.GROQ_API_KEY) return "groq";
  if (config.GEMINI_API_KEY) return "gemini";
  if (config.OPENROUTER_API_KEY) return "openrouter";
  if (config.CEREBRAS_API_KEY) return "cerebras";
  return null;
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

async function handleTldrCommand(sock, chatJid, senderJid, text, message, deps = {}) {
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .tldr diminta di ${chatJid}.`);
    return true;
  }

  const quotedText = extractQuotedText(message);
  const arg = text.replace(/^\.(tldr|ringkas)\b/i, "").trim();
  const count = Math.min(cfg.TLDR_MAX_MESSAGES || 50, Math.max(5, Number(arg) || 30));

  let sourceText = "";
  let sourceLabel = "";
  if (quotedText) {
    sourceText = quotedText.slice(0, 3500);
    sourceLabel = "Ringkasan Pesan";
  } else {
    const history = (state.groupMessageHistory.get(chatJid) || []).slice(-count);
    if (history.length < 3) {
      await sock.sendMessage(chatJid, {
        text: "Belum cukup pesan diskusi untuk diringkas (minimal 3 pesan teks terakhir atau balas pesan panjang dengan *.tldr*).",
      });
      return true;
    }
    sourceText = history.map((item) => `@${item.sender}: ${item.text}`).join("\n");
    sourceLabel = `Ringkasan ${history.length} Pesan Terakhir`;
  }

  if (state.aiRequestInFlight) {
    await sock.sendMessage(chatJid, { text: "AI sedang memproses permintaan lain; coba lagi sebentar." });
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "tldr");
  const cooldownLeft = cfg.TLDR_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Ringkasan diskusi bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  const provider = selectSummaryProvider(cfg);
  if (!provider) {
    await sock.sendMessage(chatJid, {
      text: "Belum ada API key AI yang dikonfigurasi (GROQ_API_KEY / GEMINI_API_KEY / OPENROUTER_API_KEY / CEREBRAS_API_KEY) untuk membuat ringkasan.",
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "tldr", Date.now());
  state.aiRequestInFlight = true;
  try {
    const prompt =
      "Buat ringkasan singkat dan netral dalam Bahasa Indonesia (poin-poin penting, keputusan, atau pertanyaan terbuka) dari teks diskusi berikut:\n\n" +
      sourceText;
    const summary = await generateProviderResponse(
      provider,
      prompt,
      { ...cfg, OLLAMA_CHAT_MAX_PROMPT_CHARS: 4000, OLLAMA_CHAT_MAX_RESPONSE_CHARS: 2500 },
      deps.fetchImpl
    );
    await sock.sendMessage(chatJid, {
      text: `📝 *${sourceLabel}*\n${summary}`,
    });
  } catch (error) {
    await sock.sendMessage(chatJid, {
      text: `Gagal merangkum diskusi: ${error?.message || "layanan AI tidak tersedia"}`,
    });
  } finally {
    state.aiRequestInFlight = false;
  }
  return true;
}

module.exports = {
  handleTldrCommand,
  recordGroupMessageForSummary,
};
