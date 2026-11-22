/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const { removeReasoningBlock } = require("./ollama.js");

const MATH_CLOUD_SYSTEM_PROMPT =
  "Kamu adalah asisten matematika Ronan Calloway Bot. Selesaikan soal dengan teliti, " +
  "periksa kembali perhitungan dan jawaban akhir. Tampilkan langkah penyelesaian " +
  "yang ringkas dan mudah diikuti, rumus penting, lalu jawaban akhir dengan jelas. " +
  "Jangan mengarang asumsi; jika soal ambigu, jelaskan bagian yang perlu diperjelas. " +
  "Jangan tampilkan tag <think> atau penalaran internal; berikan hanya penjelasan " +
  "solusi yang relevan untuk pengguna. Untuk rumus, gunakan LaTeX yang valid dan " +
  "bungkus rumus display dengan \\[...\\], rumus inline dengan \\(...\\). Pisahkan " +
  "langkah-langkah dengan baris baru. Tulis uraian dalam Markdown sederhana; hindari " +
  "tabel dan jangan masukkan uraian bahasa ke dalam lingkungan matematika.";

function getLocalDateKey(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function sanitizeMathErrorMessage(message, apiKey) {
  let sanitized = String(message || "");
  if (apiKey) sanitized = sanitized.replaceAll(apiKey, "[REDACTED]");
  return sanitized
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[REDACTED]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

async function generateCloudMathResponse(prompt, config, fetchImpl = globalThis.fetch) {
  const apiKey = String(config.MATH_AI_PROXY_API_KEY || config.IMAGE_SKIN_PROXY_API_KEY || "").trim();
  if (!apiKey) throw new Error("API key cloud mathai belum diatur.");

  const baseUrl = String(
    config.MATH_AI_PROXY_BASE_URL || config.IMAGE_SKIN_PROXY_BASE_URL || "https://api.kelontongai.id/v1"
  )
    .trim()
    .replace(/\/+$/, "");
  const model = String(config.MATH_AI_MODEL || "deepseek-v4.1-flash").trim();
  const timeoutMs = Math.max(1000, Number(config.MATH_AI_TIMEOUT_MS) || 180_000);
  const maxPromptChars = config.OLLAMA_MATHAI_MAX_PROMPT_CHARS || 12000;
  const maxOutputTokens = config.OLLAMA_MATHAI_MAX_OUTPUT_TOKENS || 4096;
  const maxResponseChars = config.OLLAMA_MATHAI_MAX_RESPONSE_CHARS || 16000;

  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model,
      temperature: 0.3,
      max_tokens: maxOutputTokens,
      messages: [
        { role: "system", content: MATH_CLOUD_SYSTEM_PROMPT },
        { role: "user", content: String(prompt).slice(0, maxPromptChars) },
      ],
    }),
  });

  const responseText = await response.text();
  let payload = null;
  try {
    payload = JSON.parse(responseText);
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const detail = payload?.error?.message || payload?.message || responseText;
    const safeDetail = sanitizeMathErrorMessage(detail, apiKey);
    throw new Error(`Cloud AI (${model}) HTTP ${response.status}${safeDetail ? `: ${safeDetail}` : ""}`);
  }
  if (!payload) {
    throw new Error(`Cloud AI (${model}) mengembalikan respons JSON yang tidak valid.`);
  }

  let rawContent = payload?.choices?.[0]?.message?.content;
  if (Array.isArray(rawContent)) {
    rawContent = rawContent.map((part) => part?.text || "").join("");
  }
  const answer = removeReasoningBlock(rawContent);
  if (!answer) {
    throw new Error(`Cloud AI (${model}) tidak mengembalikan solusi yang dapat ditampilkan.`);
  }
  return answer.slice(0, maxResponseChars);
}

module.exports = {
  MATH_CLOUD_SYSTEM_PROMPT,
  generateCloudMathResponse,
  getLocalDateKey,
  sanitizeMathErrorMessage,
};

