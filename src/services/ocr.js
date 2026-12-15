/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const {
  downloadInputImage,
  getImageToSkinSource,
  prepareProxyInputImage,
  sanitizeErrorMessage,
} = require("./image-to-skin.js");

const OCR_SYSTEM_PROMPT =
  "Kamu adalah mesin OCR yang akurat. Baca seluruh teks yang terlihat pada gambar secara presisi " +
  "sesuai urutan baca aslinya. Pertahankan pemformatan baris/daftar dan tulis rumus matematika dengan jelas. " +
  "Jangan mengarang teks yang tidak ada di gambar dan jangan menambahkan komentar yang tidak diminta.";

async function requestVisionCompletion(
  { systemPrompt, userText, imageBuffer, mimetype },
  { model, timeoutMs, config, fetchImpl = globalThis.fetch }
) {
  const proxyApiKey = String(config.IMAGE_SKIN_PROXY_API_KEY || config.MATH_AI_PROXY_API_KEY || "").trim();
  const proxyBaseUrl = String(config.IMAGE_SKIN_PROXY_BASE_URL || config.MATH_AI_PROXY_BASE_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const geminiKey = String(config.GEMINI_API_KEY || "").trim();

  if (proxyApiKey && proxyBaseUrl) {
    const dataUrl = `data:${mimetype};base64,${imageBuffer.toString("base64")}`;
    const response = await fetchImpl(`${proxyBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${proxyApiKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(Math.max(1000, Number(timeoutMs) || 60_000)),
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: 4096,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: [
              { type: "text", text: userText },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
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
      throw new Error(`Vision AI HTTP ${response.status}${detail ? `: ${sanitizeErrorMessage(detail, proxyApiKey)}` : ""}`);
    }
    let content = payload?.choices?.[0]?.message?.content;
    if (Array.isArray(content)) {
      content = content.map((part) => part?.text || "").join("");
    }
    const result = String(content || "").trim();
    if (!result) throw new Error("Vision AI tidak mengembalikan hasil.");
    return result;
  }

  if (geminiKey) {
    const geminiModel = String(config.GEMINI_MODEL || "gemini-2.5-flash").trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`;
    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": geminiKey,
      },
      signal: AbortSignal.timeout(Math.max(1000, Number(timeoutMs) || 60_000)),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            role: "user",
            parts: [
              { text: userText },
              {
                inlineData: {
                  mimeType: mimetype,
                  data: imageBuffer.toString("base64"),
                },
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.1, maxOutputTokens: 4096 },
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
      throw new Error(`Gemini Vision HTTP ${response.status}${detail ? `: ${sanitizeErrorMessage(detail, geminiKey)}` : ""}`);
    }
    const result = payload?.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || "")
      .join("")
      .trim();
    if (!result) throw new Error("Gemini Vision tidak mengembalikan hasil.");
    return result;
  }

  throw new Error("API key vision (IMAGE_SKIN_PROXY_API_KEY atau GEMINI_API_KEY) belum diatur.");
}

async function extractTextFromImageMessage(message, instruction, config, deps = {}) {
  const source = getImageToSkinSource(message);
  if (!source) {
    throw new Error("Kirim gambar dengan caption .ocr, atau balas gambar dengan pesan .ocr.");
  }
  const inputBuffer = await downloadInputImage(source, deps.downloadMediaMessage);
  const prepared = await prepareProxyInputImage(inputBuffer);
  const userText = instruction
    ? `Instruksi: ${instruction}\nEkstrak atau proses teks dari gambar ini.`
    : "Ekstrak seluruh teks yang ada di gambar ini secara akurat.";

  return requestVisionCompletion(
    {
      systemPrompt: OCR_SYSTEM_PROMPT,
      userText,
      imageBuffer: prepared.buffer,
      mimetype: prepared.mimetype,
    },
    {
      model: String(config.OCR_MODEL || config.IMAGE_SKIN_MODEL || "gpt-6-astra").trim(),
      timeoutMs: config.OCR_TIMEOUT_MS || 60_000,
      config,
      fetchImpl: deps.fetchImpl,
    }
  );
}

module.exports = {
  OCR_SYSTEM_PROMPT,
  extractTextFromImageMessage,
  requestVisionCompletion,
};
