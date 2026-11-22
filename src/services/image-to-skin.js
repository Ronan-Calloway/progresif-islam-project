/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const sharp = require("sharp");

const SKIN_SIZE = 64;
const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const MAX_PROXY_UPLOAD_BYTES = Math.floor(4.5 * 1024 * 1024);
const MAX_PROXY_IMAGE_SIDE = 1024;
const SUPPORTED_IMAGE_MIMETYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
]);

/**
 * Spesifikasi UV Minecraft Java Edition 1.8+ (64x64, base layer).
 * Seluruh region 1:1 terhadap template resmi Minecraft 64x64.
 */
const MINECRAFT_SKIN_UV_64 = {
  // Kepala (origin: 0, 0 | 8x8x8)
  head: {
    top: { left: 8, top: 0, width: 8, height: 8 },
    bottom: { left: 16, top: 0, width: 8, height: 8 },
    right: { left: 0, top: 8, width: 8, height: 8 },
    front: { left: 8, top: 8, width: 8, height: 8 },
    left: { left: 16, top: 8, width: 8, height: 8 },
    back: { left: 24, top: 8, width: 8, height: 8 },
  },
  // Kaki Kanan (origin: 0, 16 | 4x12x4)
  rightLeg: {
    top: { left: 4, top: 16, width: 4, height: 4 },
    bottom: { left: 8, top: 16, width: 4, height: 4 },
    right: { left: 0, top: 20, width: 4, height: 12 },
    front: { left: 4, top: 20, width: 4, height: 12 },
    left: { left: 8, top: 20, width: 4, height: 12 },
    back: { left: 12, top: 20, width: 4, height: 12 },
  },
  // Badan / Torso (origin: 16, 16 | 8x12x4)
  body: {
    top: { left: 20, top: 16, width: 8, height: 4 },
    bottom: { left: 28, top: 16, width: 8, height: 4 },
    right: { left: 16, top: 20, width: 4, height: 12 },
    front: { left: 20, top: 20, width: 8, height: 12 },
    left: { left: 28, top: 20, width: 4, height: 12 },
    back: { left: 32, top: 20, width: 8, height: 12 },
  },
  // Lengan Kanan (origin: 40, 16 | 4x12x4)
  rightArm: {
    top: { left: 44, top: 16, width: 4, height: 4 },
    bottom: { left: 48, top: 16, width: 4, height: 4 },
    right: { left: 40, top: 20, width: 4, height: 12 },
    front: { left: 44, top: 20, width: 4, height: 12 },
    left: { left: 48, top: 20, width: 4, height: 12 },
    back: { left: 52, top: 20, width: 4, height: 12 },
  },
  // Kaki Kiri (origin: 16, 48 | 4x12x4)
  leftLeg: {
    top: { left: 20, top: 48, width: 4, height: 4 },
    bottom: { left: 24, top: 48, width: 4, height: 4 },
    right: { left: 16, top: 52, width: 4, height: 12 },
    front: { left: 20, top: 52, width: 4, height: 12 },
    left: { left: 24, top: 52, width: 4, height: 12 },
    back: { left: 28, top: 52, width: 4, height: 12 },
  },
  // Lengan Kiri (origin: 32, 48 | 4x12x4)
  leftArm: {
    top: { left: 36, top: 48, width: 4, height: 4 },
    bottom: { left: 40, top: 48, width: 4, height: 4 },
    right: { left: 32, top: 52, width: 4, height: 12 },
    front: { left: 36, top: 52, width: 4, height: 12 },
    left: { left: 40, top: 52, width: 4, height: 12 },
    back: { left: 44, top: 52, width: 4, height: 12 },
  },
};

/**
 * Overlay kepala (Hat/Hair/Ears outer layer, origin: 32, 0 | 8x8x8).
 * Karakter '.' dirender transparan (alpha 0).
 */
const MINECRAFT_SKIN_OVERLAY_UV_64 = {
  headOverlay: {
    top: { left: 40, top: 0, width: 8, height: 8 },
    bottom: { left: 48, top: 0, width: 8, height: 8 },
    right: { left: 32, top: 8, width: 8, height: 8 },
    front: { left: 40, top: 8, width: 8, height: 8 },
    left: { left: 48, top: 8, width: 8, height: 8 },
    back: { left: 56, top: 8, width: 8, height: 8 },
  },
};

const CANONICAL_PART_NAMES = {
  head: "head",
  body: "body",
  rightarm: "rightArm",
  leftarm: "leftArm",
  rightleg: "rightLeg",
  leftleg: "leftLeg",
  headoverlay: "headOverlay",
};

const CANONICAL_FACE_NAMES = new Set(["front", "back", "left", "right", "top", "bottom"]);

const SKIN_BLUEPRINT_SYSTEM_PROMPT = [
  "You are an expert Minecraft 64x64 (Java 1.8+) pixel-art skin designer.",
  "Carefully inspect the input character image (both front and back details if shown, or infer coherent back details from the front) and design a crisp, faithful 64x64 Minecraft skin texture.",
  "",
  "THINK CAREFULLY BEFORE OUTPUTTING:",
  "1. Identify exact colors from the input image (fur/skin, hair, eyes, snout/mouth, sweater/shirt, horizontal stripes, collar, sleeves, hands, pants, cuffs, shoes, tail/back pattern). Ignore any background scenery.",
  "2. Plan pixel alignment across parts so clothing seams line up:",
  "   - head (8x8 faces): face goes on [head.front] with eyes cleanly placed around rows 4-5 (columns 1-2 and 5-6), snout/mouth below, hair/fur on top & back. Put hair bangs, ears, or accessories in [headOverlay.*] using '.' for transparent pixels.",
  "   - body (8x12 front/back, 4x12 left/right, 8x4 top/bottom): horizontal shirt stripes, collar, and waist edge must align cleanly across [body.front], [body.back], [body.left], and [body.right]. Include tail or back pattern on [body.back] if visible.",
  "   - rightArm & leftArm (4x12 front/back/left/right, 4x4 top/bottom): match sleeve shoulder/stripe rows to body rows, and end bottom 2-3 rows with skin/paw/hand color.",
  "   - rightLeg & leftLeg (4x12 front/back/left/right, 4x4 top/bottom): pants waist at top rows, socks/stripes/shoes at bottom 2-3 rows.",
  "   - NEVER use background color inside base-layer faces (head, body, arms, legs must be 100% character colors).",
  "",
  "OUTPUT FORMAT (PLAIN TEXT SECTIONS — DO NOT OUTPUT JSON, NO QUOTES, NO COMMAS, NO BRACES):",
  "Start with [palette] using single alphanumeric keys (a-z, A-Z, 0-9) mapped to #RRGGBB, then write every [part.face] block as exact rows of single characters:",
  "",
  "Example format:",
  "[palette]",
  "a=#2D4A9E",
  "b=#F2D3C4",
  "w=#FFFFFF",
  "e=#D8266A",
  "",
  "[head.front]",
  "aaaaaaaa",
  "aaaaaaaa",
  "abbbbbba",
  "abebbbba",
  "abwbbwba",
  "abbbbbba",
  "abbbbba",
  "aaaaaaaa",
  "",
  "Required sections and exact (width x height) dimensions:",
  "- [head.front] [head.back] [head.left] [head.right] [head.top] [head.bottom] -> 8 chars x 8 lines each",
  "- [body.front] [body.back] -> 8 chars x 12 lines each",
  "- [body.left] [body.right] -> 4 chars x 12 lines each",
  "- [body.top] [body.bottom] -> 8 chars x 4 lines each",
  "- [rightArm.front] [rightArm.back] [rightArm.left] [rightArm.right] -> 4 chars x 12 lines each",
  "- [rightArm.top] [rightArm.bottom] -> 4 chars x 4 lines each",
  "- [leftArm.front] [leftArm.back] [leftArm.left] [leftArm.right] -> 4 chars x 12 lines each",
  "- [leftArm.top] [leftArm.bottom] -> 4 chars x 4 lines each",
  "- [rightLeg.front] [rightLeg.back] [rightLeg.left] [rightLeg.right] -> 4 chars x 12 lines each",
  "- [rightLeg.top] [rightLeg.bottom] -> 4 chars x 4 lines each",
  "- [leftLeg.front] [leftLeg.back] [leftLeg.left] [leftLeg.right] -> 4 chars x 12 lines each",
  "- [leftLeg.top] [leftLeg.bottom] -> 4 chars x 4 lines each",
  "- Optional [headOverlay.front] [headOverlay.back] [headOverlay.left] [headOverlay.right] [headOverlay.top] [headOverlay.bottom] -> 8 chars x 8 lines (use '.' for transparent)",
].join("\n");

function unwrapMessage(message) {
  let current = message;
  while (current) {
    const wrapped = current.ephemeralMessage?.message ||
      current.viewOnceMessage?.message ||
      current.viewOnceMessageV2?.message ||
      current.documentWithCaptionMessage?.message;
    if (!wrapped) break;
    current = wrapped;
  }
  return current;
}

function getImageFromContent(wrapperMessage, content) {
  if (!content) return null;
  if (content.imageMessage) {
    return { message: wrapperMessage, media: content.imageMessage };
  }
  const mimetype = String(content.documentMessage?.mimetype || "").toLowerCase();
  if (SUPPORTED_IMAGE_MIMETYPES.has(mimetype)) {
    return { message: wrapperMessage, media: content.documentMessage };
  }
  return null;
}

function getImageToSkinSource(message) {
  const content = unwrapMessage(message?.message);
  if (!content) return null;

  const direct = getImageFromContent(message, content);
  if (direct) return direct;

  const quoted = unwrapMessage(content.extendedTextMessage?.contextInfo?.quotedMessage);
  return getImageFromContent({ ...message, message: quoted }, quoted);
}

async function downloadInputImage(source, downloadMediaImpl = downloadMediaMessage) {
  const inputSize = Number(source?.media?.fileLength || 0);
  if (inputSize > MAX_INPUT_BYTES) {
    throw new Error("Ukuran gambar maksimal 10 MB.");
  }

  const stream = await downloadMediaImpl(source.message, "stream", {});
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > MAX_INPUT_BYTES) {
      stream.destroy();
      throw new Error("Ukuran gambar maksimal 10 MB.");
    }
    chunks.push(chunk);
  }
  if (size === 0) {
    throw new Error("Gambar input kosong atau gagal diunduh.");
  }
  return Buffer.concat(chunks, size);
}

function sanitizeErrorMessage(value, apiKey) {
  let sanitized = String(value || "");
  if (apiKey) {
    sanitized = sanitized.replaceAll(apiKey, "[REDACTED]");
  }
  return sanitized
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[REDACTED]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

async function encodeWithinLimit(pipeline, side) {
  const resized = pipeline
    .clone()
    .resize({
      width: side,
      height: side,
      fit: "inside",
      withoutEnlargement: true,
    });

  const pngResult = await resized
    .clone()
    .png({ compressionLevel: 9 })
    .toBuffer({ resolveWithObject: true });
  if (pngResult.data.length <= MAX_PROXY_UPLOAD_BYTES) {
    return {
      buffer: pngResult.data,
      mimetype: "image/png",
      filename: "character.png",
      width: pngResult.info.width,
      height: pngResult.info.height,
    };
  }

  const webpResult = await resized
    .clone()
    .webp({ quality: 90 })
    .toBuffer({ resolveWithObject: true });
  if (webpResult.data.length <= MAX_PROXY_UPLOAD_BYTES) {
    return {
      buffer: webpResult.data,
      mimetype: "image/webp",
      filename: "character.webp",
      width: webpResult.info.width,
      height: webpResult.info.height,
    };
  }

  for (const quality of [90, 80]) {
    const jpegResult = await resized
      .clone()
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality })
      .toBuffer({ resolveWithObject: true });
    if (jpegResult.data.length <= MAX_PROXY_UPLOAD_BYTES) {
      return {
        buffer: jpegResult.data,
        mimetype: "image/jpeg",
        filename: "character.jpg",
        width: jpegResult.info.width,
        height: jpegResult.info.height,
      };
    }
  }
  return null;
}

async function prepareProxyInputImage(inputImageBuffer) {
  const basePipeline = sharp(inputImageBuffer).rotate();
  for (const side of [MAX_PROXY_IMAGE_SIDE, 768]) {
    const candidate = await encodeWithinLimit(basePipeline, side);
    if (candidate) return candidate;
  }
  throw new Error("Gambar input tetap melebihi batas ukuran 5 MiB setelah dikompresi.");
}

function stripReasoningTags(content) {
  const text = String(content || "");
  const closingTag = text.lastIndexOf("</think>");
  if (closingTag >= 0) return text.slice(closingTag + "</think>".length).trim();
  return text.replace(/<think>[\s\S]*$/i, "").trim();
}

function parseProxyErrorMessage(responseBuffer) {
  let message = responseBuffer.toString("utf8");
  try {
    const payload = JSON.parse(message);
    message = payload?.error?.message || payload?.message || message;
  } catch {
    // Gunakan teks respons mentah jika error API bukan JSON.
  }
  return message;
}

function stripJsonCommentsOutsideStrings(text) {
  let result = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      result += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") {
      inString = true;
      result += ch;
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      result += "\n";
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 1;
      continue;
    }
    result += ch;
  }
  return result;
}

function repairSkinJson(rawJson) {
  return stripJsonCommentsOutsideStrings(rawJson)
    .replace(/("[ \t]*)\r?\n([ \t]*")/g, "$1,\n$2")
    .replace(/([\]\}])[ \t]*\r?\n([ \t]*")/g, "$1,\n$2")
    .replace(/,\s*([\]\}])/g, "$1");
}

function parseSkinBlueprintJson(rawText) {
  const cleaned = stripReasoningTags(rawText)
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  const jsonStart = cleaned.indexOf("{");
  const jsonEnd = cleaned.lastIndexOf("}");
  if (jsonStart < 0 || jsonEnd <= jsonStart) {
    throw new Error("Model tidak mengembalikan JSON blueprint skin yang valid.");
  }

  const jsonSlice = cleaned.slice(jsonStart, jsonEnd + 1);
  let parsed;
  try {
    parsed = JSON.parse(jsonSlice);
  } catch {
    parsed = JSON.parse(repairSkinJson(jsonSlice));
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    !parsed.palette ||
    typeof parsed.palette !== "object" ||
    !parsed.head?.front ||
    !parsed.body?.front
  ) {
    throw new Error("Blueprint skin tidak lengkap (membutuhkan palette, head.front, dan body.front).");
  }
  return parsed;
}

function parseSectionBlueprint(rawText) {
  const cleaned = stripReasoningTags(rawText)
    .replace(/```[a-zA-Z0-9_-]*\r?\n?/g, "")
    .replace(/```/g, "");

  const blueprint = { palette: {} };
  let activeSection = null;

  for (const rawLine of cleaned.split(/\r?\n/)) {
    const lineWithoutComment = rawLine.replace(/\/\/.*$/, "").trim();
    if (!lineWithoutComment) continue;

    const sectionMatch = lineWithoutComment.match(/^\[([a-zA-Z0-9_.-]+)\]$/);
    if (sectionMatch) {
      const header = sectionMatch[1].toLowerCase();
      if (header === "palette") {
        activeSection = { type: "palette" };
        continue;
      }
      const dotIndex = header.indexOf(".");
      if (dotIndex > 0) {
        const partKey = header.slice(0, dotIndex).replace(/[_-]/g, "");
        const faceKey = header.slice(dotIndex + 1).replace(/[_-]/g, "");
        const canonicalPart = CANONICAL_PART_NAMES[partKey];
        if (canonicalPart && CANONICAL_FACE_NAMES.has(faceKey)) {
          if (!blueprint[canonicalPart]) blueprint[canonicalPart] = {};
          if (!blueprint[canonicalPart][faceKey]) blueprint[canonicalPart][faceKey] = [];
          activeSection = { type: "face", part: canonicalPart, face: faceKey };
          continue;
        }
      }
      activeSection = null;
      continue;
    }

    if (!activeSection) continue;

    if (activeSection.type === "palette") {
      const paletteMatch = lineWithoutComment.match(
        /^["']?([A-Za-z0-9])["']?\s*[:=]\s*["']?(#[0-9a-fA-F]{3,8}|[0-9a-fA-F]{6}|transparent)["']?/
      );
      if (paletteMatch) {
        blueprint.palette[paletteMatch[1]] = paletteMatch[2];
      }
      continue;
    }

    if (activeSection.type === "face") {
      const row = lineWithoutComment.replace(/["',`\s]/g, "");
      if (row) {
        blueprint[activeSection.part][activeSection.face].push(row);
      }
    }
  }

  if (
    Object.keys(blueprint.palette).length === 0 ||
    !blueprint.head?.front?.length ||
    !blueprint.body?.front?.length
  ) {
    throw new Error("Blueprint skin tidak lengkap (membutuhkan [palette], [head.front], dan [body.front]).");
  }

  return blueprint;
}

function parseSkinBlueprint(rawText) {
  const cleaned = stripReasoningTags(rawText).trim();
  if (/\[palette\]/i.test(cleaned)) {
    return parseSectionBlueprint(cleaned);
  }
  if (cleaned.includes("{") && cleaned.includes("}")) {
    return parseSkinBlueprintJson(cleaned);
  }
  throw new Error("Model tidak mengembalikan blueprint skin dalam format [palette] atau JSON.");
}

function parseHexColor(hexValue) {
  const raw = String(hexValue || "").trim();
  if (!raw || raw === "transparent") return [0, 0, 0, 0];
  const hex = raw.startsWith("#") ? raw.slice(1) : raw;
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return [
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16),
      255,
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(hex)) {
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
      255,
    ];
  }
  if (/^[0-9a-f]{8}$/i.test(hex)) {
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
      parseInt(hex.slice(6, 8), 16),
    ];
  }
  return null;
}

function buildColorLookup(palette) {
  const lookup = new Map();
  let defaultOpaqueRgba = null;

  for (const [key, value] of Object.entries(palette || {})) {
    if (!key) continue;
    const ch = String(key)[0];
    const rgba = parseHexColor(value);
    if (!rgba) continue;
    lookup.set(ch, rgba);
    if (!defaultOpaqueRgba && rgba[3] >= 128) {
      defaultOpaqueRgba = rgba;
    }
  }

  return {
    lookup,
    defaultOpaqueRgba: defaultOpaqueRgba || [180, 160, 145, 255],
  };
}

function lookupPaletteColor(lookup, ch) {
  return lookup.get(ch) || lookup.get(ch.toLowerCase()) || lookup.get(ch.toUpperCase()) || null;
}

function mirrorGridHorizontally(rows) {
  if (!Array.isArray(rows)) return null;
  return rows.map((row) => String(row || "").replace(/\s+/g, "").split("").reverse().join(""));
}

function mirrorPartHorizontally(part) {
  if (!part || typeof part !== "object") return null;
  return {
    top: mirrorGridHorizontally(part.top),
    bottom: mirrorGridHorizontally(part.bottom),
    front: mirrorGridHorizontally(part.front),
    back: mirrorGridHorizontally(part.back),
    left: mirrorGridHorizontally(part.right),
    right: mirrorGridHorizontally(part.left),
  };
}

function normalizeGridRows(rows, width, height) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const normalized = [];
  for (let y = 0; y < height; y += 1) {
    const sourceRow = String(rows[Math.min(y, rows.length - 1)] || "").replace(/\s+/g, "");
    if (!sourceRow) return null;
    let row = "";
    for (let x = 0; x < width; x += 1) {
      row += sourceRow[Math.min(x, sourceRow.length - 1)];
    }
    normalized.push(row);
  }
  return normalized;
}

function fillSolidGrid(ch, width, height) {
  return Array.from({ length: height }, () => ch.repeat(width));
}

function resolvePartFaces(partData, partUv, fallbackChar) {
  const data = partData && typeof partData === "object" ? partData : {};
  const frontDims = partUv.front;
  const sideDims = partUv.left;
  const capDims = partUv.top;

  const front = normalizeGridRows(data.front, frontDims.width, frontDims.height) ||
    mirrorGridHorizontally(normalizeGridRows(data.back, frontDims.width, frontDims.height)) ||
    fillSolidGrid(fallbackChar, frontDims.width, frontDims.height);

  const back = normalizeGridRows(data.back, frontDims.width, frontDims.height) ||
    mirrorGridHorizontally(front);

  const top = normalizeGridRows(data.top, capDims.width, capDims.height) ||
    Array.from({ length: capDims.height }, () => front[0].slice(0, capDims.width));

  const bottom = normalizeGridRows(data.bottom, capDims.width, capDims.height) ||
    Array.from({ length: capDims.height }, () => front[front.length - 1].slice(0, capDims.width));

  const right = normalizeGridRows(data.right, sideDims.width, sideDims.height) ||
    front.map((row) => row[0].repeat(sideDims.width));

  const left = normalizeGridRows(data.left, sideDims.width, sideDims.height) ||
    front.map((row) => row[row.length - 1].repeat(sideDims.width));

  return { top, bottom, right, front, left, back };
}

function resolveOverlayFaces(overlayData, overlayUv) {
  if (!overlayData || typeof overlayData !== "object") return null;
  const faces = {};
  for (const [faceName, uv] of Object.entries(overlayUv)) {
    const grid = normalizeGridRows(overlayData[faceName], uv.width, uv.height);
    if (grid) faces[faceName] = grid;
  }
  return Object.keys(faces).length > 0 ? faces : null;
}

function writeFaceToCanvas(canvas, uv, grid, colorInfo, allowTransparency) {
  let lastOpaque = colorInfo.defaultOpaqueRgba;

  // Cari piksel opaque pertama di face ini sebagai fallback lokal agar warna tetap koheren
  for (const row of grid) {
    for (const ch of row) {
      if (ch === ".") continue;
      const rgba = lookupPaletteColor(colorInfo.lookup, ch);
      if (rgba && rgba[3] >= 128) {
        lastOpaque = rgba;
        break;
      }
    }
    if (lastOpaque !== colorInfo.defaultOpaqueRgba) break;
  }

  for (let dy = 0; dy < uv.height; dy += 1) {
    const row = grid[dy];
    for (let dx = 0; dx < uv.width; dx += 1) {
      const ch = row[dx];
      let rgba;
      if (allowTransparency) {
        rgba = ch === "." || ch === " "
          ? [0, 0, 0, 0]
          : lookupPaletteColor(colorInfo.lookup, ch) || [0, 0, 0, 0];
      } else {
        const candidate = ch === "." || ch === " " ? null : lookupPaletteColor(colorInfo.lookup, ch);
        if (candidate && candidate[3] >= 128) {
          rgba = candidate;
          lastOpaque = candidate;
        } else {
          rgba = lastOpaque;
        }
      }

      const canvasOffset = ((uv.top + dy) * SKIN_SIZE + (uv.left + dx)) * 4;
      canvas[canvasOffset] = rgba[0];
      canvas[canvasOffset + 1] = rgba[1];
      canvas[canvasOffset + 2] = rgba[2];
      canvas[canvasOffset + 3] = rgba[3];
    }
  }
}

async function renderSkinBlueprintToPng64(blueprint) {
  const colorInfo = buildColorLookup(blueprint?.palette);
  const firstColorKey = [...colorInfo.lookup.keys()].find((key) => {
    const rgba = colorInfo.lookup.get(key);
    return rgba && rgba[3] >= 128;
  }) || "a";

  const canvas = Buffer.alloc(SKIN_SIZE * SKIN_SIZE * 4, 0);

  const normalizedParts = {
    head: resolvePartFaces(blueprint?.head, MINECRAFT_SKIN_UV_64.head, firstColorKey),
    body: resolvePartFaces(blueprint?.body, MINECRAFT_SKIN_UV_64.body, firstColorKey),
    rightArm: resolvePartFaces(blueprint?.rightArm, MINECRAFT_SKIN_UV_64.rightArm, firstColorKey),
    rightLeg: resolvePartFaces(blueprint?.rightLeg, MINECRAFT_SKIN_UV_64.rightLeg, firstColorKey),
  };

  normalizedParts.leftArm = resolvePartFaces(
    blueprint?.leftArm || mirrorPartHorizontally(normalizedParts.rightArm),
    MINECRAFT_SKIN_UV_64.leftArm,
    firstColorKey
  );
  normalizedParts.leftLeg = resolvePartFaces(
    blueprint?.leftLeg || mirrorPartHorizontally(normalizedParts.rightLeg),
    MINECRAFT_SKIN_UV_64.leftLeg,
    firstColorKey
  );

  for (const [partName, facesUv] of Object.entries(MINECRAFT_SKIN_UV_64)) {
    const partGrid = normalizedParts[partName];
    for (const [faceName, uv] of Object.entries(facesUv)) {
      writeFaceToCanvas(canvas, uv, partGrid[faceName], colorInfo, false);
    }
  }

  const headOverlayFaces = resolveOverlayFaces(
    blueprint?.headOverlay,
    MINECRAFT_SKIN_OVERLAY_UV_64.headOverlay
  );
  if (headOverlayFaces) {
    for (const [faceName, grid] of Object.entries(headOverlayFaces)) {
      writeFaceToCanvas(
        canvas,
        MINECRAFT_SKIN_OVERLAY_UV_64.headOverlay[faceName],
        grid,
        colorInfo,
        true
      );
    }
  }

  return sharp(canvas, {
    raw: {
      width: SKIN_SIZE,
      height: SKIN_SIZE,
      channels: 4,
    },
  })
    .png()
    .toBuffer();
}

async function generateSkinBlueprint(inputImageBuffer, config, fetchImpl = globalThis.fetch) {
  const baseUrl = String(config.IMAGE_SKIN_PROXY_BASE_URL || "").trim().replace(/\/+$/, "");
  const apiKey = String(config.IMAGE_SKIN_PROXY_API_KEY || "").trim();
  const modelName = String(config.IMAGE_SKIN_MODEL || "").trim();

  if (!baseUrl) {
    throw new Error("Base URL proxy image-to-skin belum diatur.");
  }
  if (!apiKey) {
    throw new Error("API key proxy image-to-skin belum diatur.");
  }
  if (!modelName) {
    throw new Error("Model image-to-skin belum dikonfigurasi.");
  }

  const prepared = await prepareProxyInputImage(inputImageBuffer);
  const timeoutMs = Math.max(1000, Number(config.IMAGE_SKIN_TIMEOUT_MS) || 180_000);
  const imageDataUrl = `data:${prepared.mimetype};base64,${prepared.buffer.toString("base64")}`;

  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model: modelName,
      messages: [
        { role: "system", content: SKIN_BLUEPRINT_SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Analyze this character carefully and output ONLY the plain-text [palette] and [part.face] pixel sections for a 64x64 Minecraft skin.",
            },
            {
              type: "image_url",
              image_url: { url: imageDataUrl },
            },
          ],
        },
      ],
      temperature: 0.2,
      max_tokens: 16384,
    }),
  });

  const responseBuffer = Buffer.from(await response.arrayBuffer());
  if (!response.ok) {
    const message = parseProxyErrorMessage(responseBuffer);
    throw new Error(
      `Model ${modelName} HTTP ${response.status}${message ? `: ${sanitizeErrorMessage(message, apiKey)}` : ""}`
    );
  }

  let payload;
  try {
    payload = JSON.parse(responseBuffer.toString("utf8"));
  } catch {
    throw new Error(`Model ${modelName} mengembalikan respons JSON HTTP yang tidak valid.`);
  }

  let content = payload?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) {
    content = content.map((part) => part?.text || "").join("");
  }

  try {
    return parseSkinBlueprint(content);
  } catch (error) {
    console.warn(
      `[IMAGE TO SKIN] Gagal parse blueprint (${modelName}); cuplikan: ${sanitizeErrorMessage(stripReasoningTags(content), apiKey)}`
    );
    throw error;
  }
}

async function convertImageMessageToMinecraftSkin(message, config, deps = {}) {
  const source = getImageToSkinSource(message);
  if (!source) {
    throw new Error("Kirim gambar dengan caption .imagetoskin, atau balas gambar dengan pesan .imagetoskin.");
  }
  const inputBuffer = await downloadInputImage(source, deps.downloadMediaMessage);
  const blueprint = await generateSkinBlueprint(inputBuffer, config, deps.fetchImpl);
  return renderSkinBlueprintToPng64(blueprint);
}

module.exports = {
  MINECRAFT_SKIN_OVERLAY_UV_64,
  MINECRAFT_SKIN_UV_64,
  SKIN_BLUEPRINT_SYSTEM_PROMPT,
  SKIN_SIZE,
  convertImageMessageToMinecraftSkin,
  downloadInputImage,
  generateSkinBlueprint,
  getImageToSkinSource,
  parseSectionBlueprint,
  parseSkinBlueprint,
  parseSkinBlueprintJson,
  prepareProxyInputImage,
  renderSkinBlueprintToPng64,
  sanitizeErrorMessage,
};
