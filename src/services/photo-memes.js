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

const NAMED_COLORS = {
  merah: "#ef4444",
  red: "#ef4444",
  biru: "#3b82f6",
  blue: "#3b82f6",
  hijau: "#22c55e",
  green: "#22c55e",
  kuning: "#eab308",
  yellow: "#eab308",
  ungu: "#a855f7",
  purple: "#a855f7",
  hitam: "#0f172a",
  black: "#0f172a",
  putih: "#ffffff",
  white: "#ffffff",
  pink: "#ec4899",
  emas: "#f59e0b",
  gold: "#f59e0b",
  cyan: "#06b6d4",
};

function escapeXml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function parseColorArg(raw, fallback = "#38bdf8") {
  const cleaned = String(raw || "").trim().toLowerCase();
  if (!cleaned) return fallback;
  if (NAMED_COLORS[cleaned]) return NAMED_COLORS[cleaned];
  if (/^#[0-9a-f]{6}$/i.test(cleaned)) return cleaned;
  return fallback;
}

async function applyAdvancedPhotoFilter(inputBuffer, effect, param = "") {
  const cmd = String(effect || "").toLowerCase();
  const base = sharp(inputBuffer).rotate();

  if (cmd === "sepia") {
    return base
      .recomb([
        [0.393, 0.769, 0.189],
        [0.349, 0.686, 0.168],
        [0.272, 0.534, 0.131],
      ])
      .png()
      .toBuffer();
  }
  if (cmd === "sharpen") {
    return base.sharpen({ sigma: 2.2 }).png().toBuffer();
  }
  if (cmd === "emboss") {
    return base
      .convolve({
        width: 3,
        height: 3,
        kernel: [-2, -1, 0, -1, 1, 1, 0, 1, 2],
      })
      .png()
      .toBuffer();
  }
  if (cmd === "bright") {
    const val = Number(param);
    const mult = Number.isFinite(val) && val >= 1.05 && val <= 3 ? val : 1.35;
    return base.modulate({ brightness: mult }).png().toBuffer();
  }
  if (cmd === "dark") {
    const val = Number(param);
    const mult = Number.isFinite(val) && val >= 0.1 && val <= 0.95 ? val : 0.6;
    return base.modulate({ brightness: mult }).png().toBuffer();
  }
  if (cmd === "tint") {
    const hex = parseColorArg(param, "#3b82f6");
    return base.tint(hex).png().toBuffer();
  }
  if (cmd === "border") {
    const hex = parseColorArg(param, "#f8fafc");
    return base
      .extend({ top: 28, bottom: 28, left: 28, right: 28, background: hex })
      .png()
      .toBuffer();
  }
  if (cmd === "vignette") {
    const resized = await base.resize(720, 720, { fit: "inside" }).png().toBuffer();
    const meta = await sharp(resized).metadata();
    const w = meta.width || 720;
    const h = meta.height || 720;
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
        `<defs><radialGradient id="v" cx="50%" cy="50%" r="65%">` +
        `<stop offset="50%" stop-color="#000" stop-opacity="0"/>` +
        `<stop offset="100%" stop-color="#000" stop-opacity="0.78"/>` +
        `</radialGradient></defs><rect width="${w}" height="${h}" fill="url(#v)"/></svg>`
    );
    return sharp(resized).composite([{ input: svg, top: 0, left: 0 }]).png().toBuffer();
  }

  throw new Error(`Filter "${effect}" tidak dikenal.`);
}

async function renderWantedMeme(avatarBuffer, label = "BURONAN GRUP") {
  const posterW = 600;
  const posterH = 760;
  const photo = await sharp(avatarBuffer).rotate().resize(420, 360, { fit: "cover" }).grayscale().png().toBuffer();
  const safeLabel = escapeXml(String(label || "BURONAN GRUP").toUpperCase().slice(0, 26));
  const bgSvg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${posterW}" height="${posterH}">` +
    `<rect width="${posterW}" height="${posterH}" fill="#e6cfa7"/>` +
    `<rect x="20" y="20" width="${posterW - 40}" height="${posterH - 40}" fill="none" stroke="#451a03" stroke-width="6"/>` +
    `<text x="300" y="102" text-anchor="middle" font-family="DejaVu Serif, serif" font-size="64" font-weight="900" fill="#451a03" letter-spacing="6">WANTED</text>` +
    `<text x="300" y="146" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="22" font-weight="700" fill="#78350f">DEAD OR ALIVE</text>` +
    `<rect x="86" y="168" width="428" height="368" fill="#451a03"/>` +
    `<text x="300" y="608" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="30" font-weight="900" fill="#451a03">${safeLabel}</text>` +
    `<text x="300" y="668" text-anchor="middle" font-family="DejaVu Serif, serif" font-size="34" font-weight="700" fill="#78350f">REWARD $1,000,000</text>` +
    `</svg>`;
  const basePng = new Resvg(bgSvg, { fitTo: { mode: "original" } }).render().asPng();
  return sharp(basePng).composite([{ input: photo, top: 172, left: 90 }]).png().toBuffer();
}

async function renderTriggeredMeme(avatarBuffer) {
  const base = await sharp(avatarBuffer).rotate().resize(512, 512, { fit: "cover" }).tint("#ef4444").png().toBuffer();
  const bannerSvg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">` +
    `<rect x="0" y="410" width="512" height="102" fill="#dc2626" fill-opacity="0.92"/>` +
    `<text x="256" y="480" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="56" font-weight="900" fill="#ffffff" letter-spacing="4">TRIGGERED</text>` +
    `</svg>`;
  const overlay = new Resvg(bannerSvg, { fitTo: { mode: "original" } }).render().asPng();
  return sharp(base).composite([{ input: overlay, top: 0, left: 0 }]).png().toBuffer();
}

async function renderWastedMeme(avatarBuffer) {
  const base = await sharp(avatarBuffer).rotate().resize(600, 600, { fit: "cover" }).grayscale().modulate({ brightness: 0.72 }).png().toBuffer();
  const overlaySvg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600">` +
    `<rect x="0" y="230" width="600" height="140" fill="#000000" fill-opacity="0.72"/>` +
    `<text x="300" y="324" text-anchor="middle" font-family="DejaVu Serif, serif" font-size="78" font-weight="900" fill="#dc2626" stroke="#000000" stroke-width="3">WASTED</text>` +
    `</svg>`;
  const overlay = new Resvg(overlaySvg, { fitTo: { mode: "original" } }).render().asPng();
  return sharp(base).composite([{ input: overlay, top: 0, left: 0 }]).png().toBuffer();
}

async function renderRipMeme(avatarBuffer, name = "Seseorang") {
  const photo = await sharp(avatarBuffer).rotate().resize(180, 180, { fit: "cover" }).grayscale().png().toBuffer();
  const safeName = escapeXml(String(name || "Seseorang").slice(0, 26));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="640">` +
    `<rect width="560" height="640" fill="#1e293b"/>` +
    `<path d="M110 560 L110 200 C110 90 450 90 450 200 L450 560 Z" fill="#64748b" stroke="#94a3b8" stroke-width="6"/>` +
    `<text x="280" y="185" text-anchor="middle" font-family="DejaVu Serif, serif" font-size="54" font-weight="900" fill="#0f172a">R.I.P</text>` +
    `<text x="280" y="450" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="28" font-weight="700" fill="#0f172a">${safeName}</text>` +
    `<text x="280" y="492" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="18" fill="#1e293b">Semoga tenang di sana</text>` +
    `<rect x="60" y="556" width="440" height="44" rx="8" fill="#334155"/>` +
    `</svg>`;
  const basePng = new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng();
  return sharp(basePng).composite([{ input: photo, top: 214, left: 190 }]).png().toBuffer();
}

async function renderCertificatePng(recipient, achievement) {
  const safeName = escapeXml(String(recipient || "Penerima").slice(0, 34));
  const safeTitle = escapeXml(String(achievement || "Peserta Teladan").slice(0, 48));
  const today = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="620">` +
    `<rect width="960" height="620" fill="#fffbeb"/>` +
    `<rect x="24" y="24" width="912" height="572" fill="none" stroke="#b45309" stroke-width="6"/>` +
    `<rect x="38" y="38" width="884" height="544" fill="none" stroke="#f59e0b" stroke-width="2"/>` +
    `<text x="480" y="124" text-anchor="middle" font-family="DejaVu Serif, serif" font-size="44" font-weight="700" fill="#78350f">SERTIFIKAT PENGHARGAAN</text>` +
    `<text x="480" y="190" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="22" fill="#92400e">Dengan bangga diberikan kepada:</text>` +
    `<text x="480" y="275" text-anchor="middle" font-family="DejaVu Serif, serif" font-size="48" font-weight="700" fill="#0f172a">${safeName}</text>` +
    `<line x1="220" y1="302" x2="740" y2="302" stroke="#d97706" stroke-width="2"/>` +
    `<text x="480" y="362" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="22" fill="#92400e">Atas pencapaian / predikat:</text>` +
    `<text x="480" y="422" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="30" font-weight="700" fill="#1e293b">${safeTitle}</text>` +
    `<text x="480" y="520" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="18" fill="#64748b">Diterbitkan ${escapeXml(today)} · Ronan Calloway Bot</text>` +
    `</svg>`;
  return new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng();
}

async function renderFakeTweetPng({ author, handle, body }) {
  const safeAuthor = escapeXml(String(author || "Warga Komunitas").slice(0, 28));
  const safeHandle = escapeXml(String(handle || "komunitas").replace(/^@/, "").slice(0, 22));
  const words = String(body || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const w of words) {
    const next = current ? `${current} ${w}` : w;
    if (next.length <= 42) current = next;
    else {
      lines.push(current);
      current = w;
      if (lines.length >= 4) break;
    }
  }
  if (current && lines.length < 4) lines.push(current);

  const height = 250 + lines.length * 36;
  const initial = escapeXml((safeAuthor[0] || "W").toUpperCase());
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="${height}">` +
    `<rect width="760" height="${height}" rx="20" fill="#0f172a"/>` +
    `<circle cx="64" cy="64" r="28" fill="#1d9bf0"/>` +
    `<text x="64" y="74" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="26" font-weight="700" fill="#ffffff">${initial}</text>` +
    `<text x="108" y="58" font-family="DejaVu Sans, sans-serif" font-size="22" font-weight="700" fill="#f8fafc">${safeAuthor}</text>` +
    `<text x="108" y="86" font-family="DejaVu Sans, sans-serif" font-size="17" fill="#94a3b8">@${safeHandle}</text>` +
    lines
      .map(
        (line, idx) =>
          `<text x="38" y="${142 + idx * 36}" font-family="DejaVu Sans, sans-serif" font-size="25" fill="#f8fafc">${escapeXml(line)}</text>`
      )
      .join("") +
    `<line x1="38" y1="${height - 58}" x2="722" y2="${height - 58}" stroke="#334155" stroke-width="1.5"/>` +
    `<text x="38" y="${height - 26}" font-family="DejaVu Sans, sans-serif" font-size="16" fill="#64748b">12:00 · Progresif Islam Network · 1.2K Reposts</text>` +
    `</svg>`;
  return new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng();
}

module.exports = {
  applyAdvancedPhotoFilter,
  renderCertificatePng,
  renderFakeTweetPng,
  renderRipMeme,
  renderTriggeredMeme,
  renderWantedMeme,
  renderWastedMeme,
};
