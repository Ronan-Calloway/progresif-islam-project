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
const { Resvg } = require("@resvg/resvg-js");
const {
  convertStickerToPng,
  convertToSticker,
  getExistingStickerSource,
  injectWebpExif,
} = require("./sticker.js");
const { downloadBufferFromSource, getImageCandidate } = require("./image-tools.js");
const cfg = require("../../config.js");

const EMOJI_KITCHEN_DATES = [
  "20240530",
  "20240204",
  "20231113",
  "20230803",
  "20230418",
  "20230301",
  "20221101",
  "20220815",
  "20220506",
  "20220203",
  "20211115",
  "20210831",
  "20210521",
  "20210218",
  "20201001",
];

function escapeXml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function wrapLines(text, maxCharsPerLine = 18, maxLines = 4) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    if (word.length > maxCharsPerLine && !current) {
      lines.push(word.slice(0, maxCharsPerLine));
      if (lines.length >= maxLines) break;
      continue;
    }
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxCharsPerLine) {
      current = next;
    } else {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines.slice(0, maxLines);
}

function getVisualSource(message) {
  const img = getImageCandidate(message);
  if (img) return img;
  const sticker = getExistingStickerSource(message);
  if (sticker) return { message: sticker.message, media: sticker.media, kind: "sticker" };
  return null;
}

async function downloadVisualAsPngOrImage(message, downloadImpl) {
  const source = getVisualSource(message);
  if (!source) return null;
  const raw = await downloadBufferFromSource(source, cfg.IMG2PDF_MAX_BYTES, downloadImpl);
  if (source.kind === "sticker") {
    return { buffer: await convertStickerToPng(raw), fromSticker: true };
  }
  return { buffer: raw, fromSticker: false };
}

async function applyImageFilter(inputBuffer, effect, param = "") {
  const base = sharp(inputBuffer).rotate();
  const cmd = String(effect || "").toLowerCase();

  if (cmd === "bw" || cmd === "grayscale") {
    return base.grayscale().png().toBuffer();
  }
  if (cmd === "invert" || cmd === "negatif") {
    return base.negate({ alpha: false }).png().toBuffer();
  }
  if (cmd === "blur") {
    const num = Number(param);
    const radius = Number.isFinite(num) && num >= 1 && num <= 30 ? num : 6;
    return base.blur(radius).png().toBuffer();
  }
  if (cmd === "pixelate") {
    const meta = await sharp(inputBuffer).rotate().metadata();
    const w = meta.width || 512;
    const h = meta.height || 512;
    const block = Number(param);
    const factor = Number.isFinite(block) && block >= 4 && block <= 64 ? block : 18;
    const smallW = Math.max(8, Math.round(w / factor));
    const smallH = Math.max(8, Math.round(h / factor));
    const tiny = await base.resize(smallW, smallH, { kernel: sharp.kernel.nearest }).png().toBuffer();
    return sharp(tiny).resize(w, h, { kernel: sharp.kernel.nearest }).png().toBuffer();
  }
  if (cmd === "mirror") {
    return base.flop().png().toBuffer();
  }
  if (cmd === "flip") {
    return base.flip().png().toBuffer();
  }
  if (cmd === "rotate") {
    const deg = Number(param);
    const angle = Number.isFinite(deg) && deg >= -360 && deg <= 360 ? deg : 90;
    return base.rotate(angle).png().toBuffer();
  }
  if (cmd === "circle") {
    const meta = await sharp(inputBuffer).rotate().metadata();
    const size = Math.min(Math.max(meta.width || 512, 64), Math.max(meta.height || 512, 64), 1024);
    const r = Math.floor(size / 2);
    const circleMask = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${r}" cy="${r}" r="${r}" fill="#fff"/></svg>`
    );
    return base
      .resize(size, size, { fit: "cover", position: "centre" })
      .ensureAlpha()
      .composite([{ input: circleMask, blend: "dest-in" }])
      .png()
      .toBuffer();
  }

  throw new Error(`Efek gambar "${effect}" tidak dikenal.`);
}

async function pngBufferToSticker(pngBuffer, pack = cfg.STICKER_PACK_NAME, author = cfg.STICKER_AUTHOR_NAME) {
  const webp = await convertToSticker(pngBuffer, "image");
  return injectWebpExif(webp, pack, author);
}

async function buildSmemeSticker(imageBuffer, topText, bottomText) {
  const resized = await sharp(imageBuffer)
    .rotate()
    .resize(512, 512, { fit: "inside", withoutEnlargement: false })
    .png()
    .toBuffer();
  const meta = await sharp(resized).metadata();
  const width = meta.width || 512;
  const height = meta.height || 512;
  const fontSize = Math.max(26, Math.min(44, Math.round(height * 0.095)));

  const renderLines = (lines, startY) =>
    lines
      .map(
        (line, idx) =>
          `<text x="${Math.round(width / 2)}" y="${Math.round(startY + idx * (fontSize + 4))}" ` +
          `text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-weight="900" ` +
          `font-size="${fontSize}" fill="#ffffff" stroke="#000000" stroke-width="6" paint-order="stroke">${escapeXml(line.toUpperCase())}</text>`
      )
      .join("");

  const topLines = wrapLines(topText, 16, 2);
  const bottomLines = wrapLines(bottomText, 16, 2);
  const bottomStart = height - 16 - Math.max(0, bottomLines.length - 1) * (fontSize + 4);

  const overlaySvg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    renderLines(topLines, fontSize + 12) +
    renderLines(bottomLines, bottomStart) +
    `</svg>`;
  const overlayPng = new Resvg(overlaySvg, { fitTo: { mode: "original" } }).render().asPng();
  const combined = await sharp(resized).composite([{ input: overlayPng, top: 0, left: 0 }]).png().toBuffer();
  return pngBufferToSticker(combined);
}

async function buildBratSticker(text) {
  const clean = String(text || "").trim();
  const lines = wrapLines(clean, 14, 5);
  const count = lines.length || 1;
  const fontSize = count <= 2 ? 64 : count === 3 ? 52 : 42;
  const lineHeight = Math.round(fontSize * 1.18);
  const totalH = lines.length * lineHeight;
  const startY = Math.round((512 - totalH) / 2 + fontSize * 0.82);

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">` +
    `<rect width="512" height="512" rx="18" fill="#8ACE00"/>` +
    lines
      .map(
        (line, i) =>
          `<text x="256" y="${startY + i * lineHeight}" text-anchor="middle" ` +
          `font-family="DejaVu Sans, sans-serif" font-weight="700" font-size="${fontSize}" fill="#111111">${escapeXml(line)}</text>`
      )
      .join("") +
    `</svg>`;
  const png = new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng();
  return pngBufferToSticker(png);
}

async function buildQcSticker({ authorName, text, avatarBuffer = null }) {
  const safeName = escapeXml(String(authorName || "Anggota").slice(0, 26));
  const lines = wrapLines(text, 26, 6);
  const bodyHeight = Math.max(120, 74 + lines.length * 30);
  const cardTop = Math.max(40, Math.round((512 - bodyHeight) / 2));
  const initial = escapeXml((String(authorName || "A").trim()[0] || "A").toUpperCase());

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">` +
    `<circle cx="60" cy="${cardTop + 34}" r="30" fill="#0284c7"/>` +
    `<text x="60" y="${cardTop + 44}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-weight="700" font-size="26" fill="#ffffff">${initial}</text>` +
    `<rect x="104" y="${cardTop}" width="376" height="${bodyHeight}" rx="24" fill="#1e293b" stroke="#334155" stroke-width="2"/>` +
    `<text x="128" y="${cardTop + 36}" font-family="DejaVu Sans, sans-serif" font-weight="700" font-size="21" fill="#38bdf8">${safeName}</text>` +
    lines
      .map(
        (line, idx) =>
          `<text x="128" y="${cardTop + 72 + idx * 30}" font-family="DejaVu Sans, sans-serif" font-size="22" fill="#f8fafc">${escapeXml(line)}</text>`
      )
      .join("") +
    `</svg>`;
  let png = new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng();

  if (avatarBuffer) {
    try {
      const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><circle cx="30" cy="30" r="30" fill="#fff"/></svg>`);
      const av = await sharp(avatarBuffer)
        .rotate()
        .resize(60, 60, { fit: "cover" })
        .ensureAlpha()
        .composite([{ input: mask, blend: "dest-in" }])
        .png()
        .toBuffer();
      png = await sharp(png).composite([{ input: av, left: 30, top: cardTop + 4 }]).png().toBuffer();
    } catch {
      // Tetap gunakan inisial jika avatar gagal diproses.
    }
  }
  return pngBufferToSticker(png);
}

function emojiToCodepoint(emoji, stripFe0f = false) {
  const cps = [];
  for (const ch of String(emoji || "").trim()) {
    const cp = ch.codePointAt(0);
    if (stripFe0f && cp === 0xfe0f) continue;
    cps.push(`u${cp.toString(16)}`);
  }
  return cps.join("-");
}

function splitEmojiPair(rawArg) {
  const cleaned = String(rawArg || "").trim();
  if (!cleaned) return null;
  if (cleaned.includes("+")) {
    const parts = cleaned.split("+").map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) return [parts[0], parts[1]];
  }
  const spaceParts = cleaned.split(/\s+/).filter(Boolean);
  if (spaceParts.length >= 2) return [spaceParts[0], spaceParts[1]];
  if (typeof Intl !== "undefined" && Intl.Segmenter) {
    const segs = Array.from(new Intl.Segmenter("id", { granularity: "grapheme" }).segment(cleaned))
      .map((s) => s.segment.trim())
      .filter(Boolean);
    if (segs.length >= 2) return [segs[0], segs[1]];
  }
  return null;
}

async function fetchEmojiMixSticker(emojiA, emojiB, fetchImpl = globalThis.fetch) {
  const variantsA = [...new Set([emojiToCodepoint(emojiA, false), emojiToCodepoint(emojiA, true)].filter(Boolean))];
  const variantsB = [...new Set([emojiToCodepoint(emojiB, false), emojiToCodepoint(emojiB, true)].filter(Boolean))];
  if (variantsA.length === 0 || variantsB.length === 0) {
    throw new Error("Emoji tidak valid.");
  }

  const candidateUrls = [];
  for (const date of EMOJI_KITCHEN_DATES) {
    for (const a of variantsA) {
      for (const b of variantsB) {
        candidateUrls.push(`https://www.gstatic.com/android/keyboard/emojikitchen/${date}/${a}/${a}_${b}.png`);
        if (a !== b) {
          candidateUrls.push(`https://www.gstatic.com/android/keyboard/emojikitchen/${date}/${b}/${b}_${a}.png`);
        }
      }
    }
  }

  // Periksa dalam batch paralel kecil agar cepat
  const batchSize = 10;
  for (let i = 0; i < candidateUrls.length; i += batchSize) {
    const batch = candidateUrls.slice(i, i + batchSize);
    try {
      const pngBuffer = await Promise.any(
        batch.map(async (url) => {
          const res = await fetchImpl(url, { signal: AbortSignal.timeout(4500) });
          if (!res.ok) throw new Error("not found");
          const buf = Buffer.from(await res.arrayBuffer());
          if (!buf.length) throw new Error("empty");
          return buf;
        })
      );
      if (pngBuffer) return pngBufferToSticker(pngBuffer);
    } catch {
      // Coba batch tanggal berikutnya.
    }
  }

  throw new Error("Kombinasi emoji tersebut belum tersedia di Emoji Kitchen.");
}

module.exports = {
  applyImageFilter,
  buildBratSticker,
  buildQcSticker,
  buildSmemeSticker,
  downloadVisualAsPngOrImage,
  emojiToCodepoint,
  fetchEmojiMixSticker,
  pngBufferToSticker,
  splitEmojiPair,
};
