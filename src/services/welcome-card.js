/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const fs = require("fs/promises");
const path = require("path");
const sharp = require("sharp");
const { Resvg } = require("@resvg/resvg-js");

const CARD_WIDTH = 1000;
const CARD_HEIGHT = 520;
const AVATAR_SIZE = 124;
const AVATAR_RADIUS = 28;
const DEFAULT_BG_PATH = path.resolve(__dirname, "../../assets/welcome-bg.jpg");

function escapeXml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function truncateLabel(value, maxLength) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

function buildRoundedMaskSvg(size, radius) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
      `<rect width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#ffffff"/>` +
      "</svg>"
  );
}

function buildDefaultAvatarSvg(size) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
      `<defs><linearGradient id="av" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0%" stop-color="#1d4ed8"/><stop offset="100%" stop-color="#0f172a"/>` +
      `</linearGradient></defs>` +
      `<rect width="${size}" height="${size}" rx="${AVATAR_RADIUS}" fill="url(#av)"/>` +
      `<circle cx="${size / 2}" cy="${Math.round(size * 0.39)}" r="${Math.round(size * 0.17)}" fill="#e2e8f0" opacity="0.92"/>` +
      `<path d="M${Math.round(size * 0.22)} ${Math.round(size * 0.84)} C${Math.round(size * 0.22)} ${Math.round(size * 0.62)} ${Math.round(size * 0.78)} ${Math.round(size * 0.62)} ${Math.round(size * 0.78)} ${Math.round(size * 0.84)} Z" fill="#e2e8f0" opacity="0.92"/>` +
      `</svg>`
  );
}

async function prepareAvatarPng(avatarBuffer) {
  if (!avatarBuffer) {
    return new Resvg(buildDefaultAvatarSvg(AVATAR_SIZE), {
      fitTo: { mode: "original" },
    }).render().asPng();
  }
  const mask = buildRoundedMaskSvg(AVATAR_SIZE, AVATAR_RADIUS);
  return sharp(avatarBuffer)
    .rotate()
    .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover", position: "centre" })
    .ensureAlpha()
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
}

async function prepareBackgroundPng(backgroundPath) {
  const resolvedPath = backgroundPath
    ? path.resolve(__dirname, "../..", backgroundPath)
    : DEFAULT_BG_PATH;

  try {
    const rawBg = await fs.readFile(resolvedPath);
    return sharp(rawBg)
      .rotate()
      .resize(CARD_WIDTH, CARD_HEIGHT, { fit: "cover", position: "centre" })
      .modulate({ brightness: 0.92, saturation: 1.05 })
      .png()
      .toBuffer();
  } catch {
    const fallbackSvg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}">` +
      `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0%" stop-color="#0b1736"/><stop offset="50%" stop-color="#132a5e"/><stop offset="100%" stop-color="#070d1d"/>` +
      `</linearGradient></defs>` +
      `<rect width="100%" height="100%" fill="url(#bg)"/>` +
      `</svg>`;
    return new Resvg(fallbackSvg, { fitTo: { mode: "original" } }).render().asPng();
  }
}

function buildOverlaySvg({ groupName, memberName, memberCount, variant = "welcome" }) {
  const isBye = variant === "bye";
  const safeMember = escapeXml(truncateLabel(memberName || (isBye ? "Anggota" : "Anggota Baru"), 28));
  const safeGroup = escapeXml(truncateLabel(groupName || "Grup Komunitas", 38));
  const badgeText = Number.isInteger(memberCount) && memberCount > 0
    ? `${memberCount} members`
    : isBye ? "Sampai jumpa" : "Anggota Baru";
  const badgeWidth = Math.max(142, Math.min(260, badgeText.length * 10 + 44));
  const badgeX = Math.round((CARD_WIDTH - badgeWidth) / 2);

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">` +
      `<defs>` +
        `<radialGradient id="vignette" cx="50%" cy="45%" r="70%">` +
          `<stop offset="0%" stop-color="#020617" stop-opacity="0.10"/>` +
          `<stop offset="100%" stop-color="#020617" stop-opacity="0.58"/>` +
        `</radialGradient>` +
        `<linearGradient id="cardBg" x1="0" y1="0" x2="0" y2="1">` +
          `<stop offset="0%" stop-color="#091124" stop-opacity="0.78"/>` +
          `<stop offset="100%" stop-color="#050a16" stop-opacity="0.88"/>` +
        `</linearGradient>` +
      `</defs>` +
      `<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="url(#vignette)"/>` +
      // Kartu tengah bergaya glassmorphism
      `<rect x="175" y="114" width="650" height="332" rx="24" fill="url(#cardBg)" stroke="#93c5fd" stroke-opacity="0.32" stroke-width="1.5"/>` +
      // Bingkai luar avatar
      `<rect x="432" y="46" width="136" height="136" rx="32" fill="#070d1d" stroke="#7dd3fc" stroke-opacity="0.65" stroke-width="2.5"/>` +
      // Eyebrow
      `<text x="500" y="218" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="16" font-weight="700" letter-spacing="5" fill="#7dd3fc">${isBye ? "GOODBYE" : "WELCOME"}</text>` +
      // Nama / label member
      `<text x="500" y="268" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="34" font-weight="700" fill="#f8fafc">${safeMember}</text>` +
      // Garis pemisah tipis
      `<line x1="255" y1="296" x2="745" y2="296" stroke="#cbd5e1" stroke-opacity="0.22" stroke-width="1.2"/>` +
      // Nama grup
      `<text x="500" y="340" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="22" font-weight="600" fill="#e2e8f0">${safeGroup}</text>` +
      // Pill jumlah member
      `<rect x="${badgeX}" y="376" width="${badgeWidth}" height="34" rx="17" fill="#0f172a" fill-opacity="0.92" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.2"/>` +
      `<text x="500" y="399" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="15" font-weight="700" fill="#bae6fd">${escapeXml(badgeText)}</text>` +
    `</svg>`
  );
}

async function renderWelcomeCard({ groupName, memberName, memberCount, avatarBuffer = null, backgroundPath = null, variant = "welcome" }) {
  const [backgroundPng, avatarPng] = await Promise.all([
    prepareBackgroundPng(backgroundPath),
    prepareAvatarPng(avatarBuffer),
  ]);

  const overlayPng = new Resvg(
    buildOverlaySvg({ groupName, memberName, memberCount, variant }),
    { fitTo: { mode: "original" } }
  ).render().asPng();

  const avatarLeft = Math.round((CARD_WIDTH - AVATAR_SIZE) / 2);
  const avatarTop = 52;

  return sharp(backgroundPng)
    .composite([
      { input: overlayPng, top: 0, left: 0 },
      { input: avatarPng, top: avatarTop, left: avatarLeft },
    ])
    .png()
    .toBuffer();
}

module.exports = {
  CARD_HEIGHT,
  CARD_WIDTH,
  renderWelcomeCard,
};
