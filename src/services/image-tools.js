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
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const ffmpegPath = require("ffmpeg-static");
const QRCode = require("qrcode");
const jsQR = require("jsqr");
const sharp = require("sharp");
const { unwrapMessageContent } = require("../core/whatsapp.js");

const MAX_MEDIA_BYTES = 20 * 1024 * 1024;
const FFMPEG_TIMEOUT_MS = 45_000;

function getImageCandidate(message) {
  const content = unwrapMessageContent(message?.message);
  if (!content) return null;

  const inspect = (wrapper, msgContent) => {
    if (!msgContent) return null;
    if (msgContent.imageMessage) return { message: wrapper, media: msgContent.imageMessage, kind: "image" };
    const mime = String(msgContent.documentMessage?.mimetype || "").toLowerCase();
    if (mime.startsWith("image/") && mime !== "image/gif") {
      return { message: wrapper, media: msgContent.documentMessage, kind: "image" };
    }
    return null;
  };

  const direct = inspect(message, content);
  if (direct) return direct;
  const quoted = unwrapMessageContent(content.extendedTextMessage?.contextInfo?.quotedMessage);
  return inspect({ ...message, message: quoted }, quoted);
}

function getImageOrVideoCandidate(message) {
  const img = getImageCandidate(message);
  if (img) return img;

  const content = unwrapMessageContent(message?.message);
  if (!content) return null;
  const inspectVideo = (wrapper, msgContent) => {
    if (!msgContent) return null;
    if (msgContent.videoMessage && !msgContent.videoMessage.gifPlayback) {
      return { message: wrapper, media: msgContent.videoMessage, kind: "video" };
    }
    const mime = String(msgContent.documentMessage?.mimetype || "").toLowerCase();
    if (mime.startsWith("video/")) {
      return { message: wrapper, media: msgContent.documentMessage, kind: "video" };
    }
    return null;
  };

  const direct = inspectVideo(message, content);
  if (direct) return direct;
  const quoted = unwrapMessageContent(content.extendedTextMessage?.contextInfo?.quotedMessage);
  return inspectVideo({ ...message, message: quoted }, quoted);
}

async function downloadBufferFromSource(source, maxBytes = MAX_MEDIA_BYTES, downloadImpl = downloadMediaMessage) {
  const declared = Number(source?.media?.fileLength || 0);
  if (declared > maxBytes) {
    throw new Error(`Ukuran media maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`);
  }
  const stream = await downloadImpl(source.message, "stream", {});
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > maxBytes) {
      stream.destroy();
      throw new Error(`Ukuran media maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`);
    }
    chunks.push(chunk);
  }
  if (size === 0) throw new Error("Media kosong atau gagal diunduh.");
  return Buffer.concat(chunks, size);
}

async function compressImageBuffer(inputBuffer) {
  const meta = await sharp(inputBuffer).metadata();
  const pipeline = sharp(inputBuffer).rotate();
  const maxDim = Math.max(meta.width || 0, meta.height || 0);
  if (maxDim > 1600) {
    pipeline.resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true });
  }
  const output = await pipeline
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .jpeg({ quality: 68, mozjpeg: true })
    .toBuffer();
  return {
    buffer: output,
    mimetype: "image/jpeg",
    beforeBytes: inputBuffer.length,
    afterBytes: output.length,
  };
}

function runFfmpegVideoCompress(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      ffmpegPath,
      [
        "-y",
        "-i",
        inputPath,
        "-vf",
        "scale='min(1280,iw)':-2",
        "-c:v",
        "libx264",
        "-crf",
        "28",
        "-preset",
        "veryfast",
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        "-movflags",
        "+faststart",
        outputPath,
      ],
      { stdio: ["ignore", "ignore", "pipe"] }
    );
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill("SIGKILL");
    }, FFMPEG_TIMEOUT_MS);
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-2000);
    });
    proc.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.once("close", (code) => {
      clearTimeout(timer);
      if (timedOut) return reject(new Error("Kompresi video melewati batas waktu."));
      if (code === 0) return resolve();
      reject(new Error(`Kompresi video gagal${stderr ? `: ${stderr.trim().split("\n").at(-1)}` : ""}`));
    });
  });
}

async function compressVideoBuffer(inputBuffer) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "wa-compress-"));
  const inputPath = path.join(workDir, "input.mp4");
  const outputPath = path.join(workDir, "output.mp4");
  try {
    await fs.writeFile(inputPath, inputBuffer);
    await runFfmpegVideoCompress(inputPath, outputPath);
    const output = await fs.readFile(outputPath);
    return {
      buffer: output,
      mimetype: "video/mp4",
      beforeBytes: inputBuffer.length,
      afterBytes: output.length,
    };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
}

async function resizeImageBuffer(inputBuffer, width, height) {
  const w = Number(width);
  const h = height ? Number(height) : null;
  if (!Number.isInteger(w) || w < 16 || w > 4096) {
    throw new Error("Lebar harus angka antara 16 dan 4096 piksel.");
  }
  if (h !== null && (!Number.isInteger(h) || h < 16 || h > 4096)) {
    throw new Error("Tinggi harus angka antara 16 dan 4096 piksel.");
  }
  const { data, info } = await sharp(inputBuffer)
    .rotate()
    .resize(w, h, { fit: h ? "fill" : "inside" })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { buffer: data, width: info.width, height: info.height };
}

async function cropImageBuffer(inputBuffer, spec) {
  const raw = String(spec || "1:1").trim().toLowerCase();
  const base = sharp(inputBuffer).rotate();
  const meta = await base.metadata();
  const srcW = meta.width || 1;
  const srcH = meta.height || 1;

  let targetW;
  let targetH;
  const ratioMatch = raw.match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
  const dimMatch = raw.match(/^(\d{2,4})\s*x\s*(\d{2,4})$/);

  if (ratioMatch) {
    const rw = Number(ratioMatch[1]);
    const rh = Number(ratioMatch[2]);
    if (rw <= 0 || rh <= 0) throw new Error("Rasio crop tidak valid.");
    const desiredRatio = rw / rh;
    const currentRatio = srcW / srcH;
    if (currentRatio > desiredRatio) {
      targetH = srcH;
      targetW = Math.max(1, Math.round(srcH * desiredRatio));
    } else {
      targetW = srcW;
      targetH = Math.max(1, Math.round(srcW / desiredRatio));
    }
  } else if (dimMatch) {
    targetW = Math.min(srcW, Math.max(16, Number(dimMatch[1])));
    targetH = Math.min(srcH, Math.max(16, Number(dimMatch[2])));
  } else {
    throw new Error("Format crop tidak valid. Gunakan rasio (mis. 1:1, 16:9, 4:5) atau ukuran (mis. 500x500).");
  }

  const left = Math.max(0, Math.floor((srcW - targetW) / 2));
  const top = Math.max(0, Math.floor((srcH - targetH) / 2));
  const { data, info } = await base
    .extract({ left, top, width: targetW, height: targetH })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { buffer: data, width: info.width, height: info.height };
}

async function buildPdfFromImages(imageBuffers) {
  if (!Array.isArray(imageBuffers) || imageBuffers.length === 0) {
    throw new Error("Minimal dibutuhkan 1 gambar untuk membuat PDF.");
  }

  const encodedImages = [];
  for (const buf of imageBuffers) {
    const { data, info } = await sharp(buf)
      .rotate()
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality: 88 })
      .toBuffer({ resolveWithObject: true });
    encodedImages.push({ jpeg: data, width: info.width, height: info.height });
  }

  // Objek PDF: 1=Catalog, 2=Pages, lalu per halaman 3 objek: Page, Content, Image XObject
  const objects = [];
  const pageObjectIds = [];
  let nextObjId = 3;

  for (let idx = 0; idx < encodedImages.length; idx += 1) {
    const img = encodedImages[idx];
    const pageId = nextObjId++;
    const contentId = nextObjId++;
    const imageId = nextObjId++;
    pageObjectIds.push(pageId);

    // Skala titik PDF (72 dpi, maks sisi 595x842 A4 atau sesuai proporsi)
    const maxPt = 842;
    const scale = Math.min(1, maxPt / Math.max(img.width, img.height));
    const pageW = Math.max(1, Math.round(img.width * scale));
    const pageH = Math.max(1, Math.round(img.height * scale));
    const drawStream = Buffer.from(`q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im${idx} Do\nQ\n`, "ascii");

    objects.push({
      id: pageId,
      body: Buffer.from(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
          `/Resources << /XObject << /Im${idx} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
        "ascii"
      ),
    });
    objects.push({
      id: contentId,
      body: Buffer.concat([
        Buffer.from(`<< /Length ${drawStream.length} >>\nstream\n`, "ascii"),
        drawStream,
        Buffer.from("endstream", "ascii"),
      ]),
    });
    objects.push({
      id: imageId,
      body: Buffer.concat([
        Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} ` +
            `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.jpeg.length} >>\nstream\n`,
          "ascii"
        ),
        img.jpeg,
        Buffer.from("\nendstream", "ascii"),
      ]),
    });
  }

  const allObjects = [
    { id: 1, body: Buffer.from("<< /Type /Catalog /Pages 2 0 R >>", "ascii") },
    {
      id: 2,
      body: Buffer.from(
        `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageObjectIds.length} >>`,
        "ascii"
      ),
    },
    ...objects,
  ].sort((a, b) => a.id - b.id);

  const parts = [Buffer.from("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n", "binary")];
  const offsets = [0];
  let byteLength = parts[0].length;

  for (const obj of allObjects) {
    offsets[obj.id] = byteLength;
    const chunk = Buffer.concat([
      Buffer.from(`${obj.id} 0 obj\n`, "ascii"),
      obj.body,
      Buffer.from("\nendobj\n", "ascii"),
    ]);
    parts.push(chunk);
    byteLength += chunk.length;
  }

  const xrefStart = byteLength;
  const xrefLines = [`xref\n0 ${allObjects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= allObjects.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  const trailer =
    `trailer\n<< /Size ${allObjects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  parts.push(Buffer.from(xrefLines.join("") + trailer, "ascii"));

  return Buffer.concat(parts);
}

async function generateQrPng(text) {
  const value = String(text || "").trim();
  if (!value) throw new Error("Teks atau URL untuk QR code tidak boleh kosong.");
  if (value.length > 2000) throw new Error("Teks QR maksimal 2.000 karakter.");
  return QRCode.toBuffer(value, {
    type: "png",
    width: 512,
    margin: 2,
    errorCorrectionLevel: "M",
  });
}

async function readQrFromImageBuffer(imageBuffer) {
  const { data, info } = await sharp(imageBuffer)
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  if (!decoded || !decoded.data) {
    throw new Error("QR code tidak terdeteksi pada gambar tersebut.");
  }
  return decoded.data;
}

module.exports = {
  buildPdfFromImages,
  compressImageBuffer,
  compressVideoBuffer,
  cropImageBuffer,
  downloadBufferFromSource,
  generateQrPng,
  getImageCandidate,
  getImageOrVideoCandidate,
  readQrFromImageBuffer,
  resizeImageBuffer,
};
