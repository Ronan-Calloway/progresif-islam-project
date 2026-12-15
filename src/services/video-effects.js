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
const { unwrapMessageContent } = require("../core/whatsapp.js");

const MAX_VIDEO_BYTES = 35 * 1024 * 1024;
const FFMPEG_TIMEOUT_MS = 60_000;

function getVideoCandidate(message) {
  const content = unwrapMessageContent(message?.message);
  if (!content) return null;

  const inspect = (wrapper, msgContent) => {
    if (!msgContent) return null;
    if (msgContent.videoMessage) return { message: wrapper, media: msgContent.videoMessage };
    const mime = String(msgContent.documentMessage?.mimetype || "").toLowerCase();
    if (mime.startsWith("video/")) return { message: wrapper, media: msgContent.documentMessage };
    return null;
  };

  const direct = inspect(message, content);
  if (direct) return direct;
  const quoted = unwrapMessageContent(content.extendedTextMessage?.contextInfo?.quotedMessage);
  return inspect({ ...message, message: quoted }, quoted);
}

async function downloadVideoBuffer(source, maxBytes = MAX_VIDEO_BYTES, downloadImpl = downloadMediaMessage) {
  const declared = Number(source?.media?.fileLength || 0);
  if (declared > maxBytes) {
    throw new Error(`Ukuran video maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`);
  }
  const stream = await downloadImpl(source.message, "stream", {});
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > maxBytes) {
      stream.destroy();
      throw new Error(`Ukuran video maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`);
    }
    chunks.push(chunk);
  }
  if (size === 0) throw new Error("Video kosong atau gagal diunduh.");
  return Buffer.concat(chunks, size);
}

function runFfmpegVideo(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error("Proses video melebihi batas waktu."));
    }, FFMPEG_TIMEOUT_MS);

    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `ffmpeg keluar dengan kode ${code}`));
    });
  });
}

async function transformVideoBuffer(videoBuffer, mode, rawArg = "") {
  const cmd = String(mode || "").toLowerCase();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot-videofx-"));
  const inPath = path.join(tempDir, "input.mp4");
  const isImageOut = cmd === "ssvid";
  const outPath = path.join(tempDir, isImageOut ? "frame.png" : "output.mp4");

  try {
    await fs.writeFile(inPath, videoBuffer);
    const args = ["-y"];

    if (cmd === "ssvid") {
      const parsedSec = rawArg !== "" && rawArg != null ? Number(rawArg) : 1;
      const sec = Number.isFinite(parsedSec) && parsedSec >= 0 ? parsedSec : 1;
      await runFfmpegVideo(["-y", "-ss", String(sec), "-i", inPath, "-frames:v", "1", outPath]);
      try {
        await fs.access(outPath);
      } catch {
        // Jika detik melebihi durasi video, ambil frame pertama.
        await runFfmpegVideo(["-y", "-ss", "0", "-i", inPath, "-frames:v", "1", outPath]);
      }
      const buffer = await fs.readFile(outPath);
      if (!buffer.length) throw new Error("Frame video kosong.");
      return { buffer, isImage: true, gifPlayback: false };
    } else if (cmd === "trimvid") {
      const parts = String(rawArg || "").trim().split(/\s+/).filter(Boolean);
      const start = parts[0] || "0";
      const dur = parts[1] || "10";
      if (!/^\d+(?::\d{1,2}){0,2}$/.test(start) || !/^\d+$/.test(dur)) {
        throw new Error("Format: .trimvid <detik_awal> <durasi_detik> (contoh: .trimvid 5 10)");
      }
      args.push("-ss", start, "-t", dur, "-i", inPath, "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", outPath);
    } else if (cmd === "togif" || cmd === "mutevid") {
      args.push("-i", inPath, "-an", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", outPath);
    } else if (cmd === "reversevid") {
      args.push("-i", inPath, "-vf", "reverse", "-af", "areverse", "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", outPath);
    } else if (cmd === "slowvid") {
      args.push("-i", inPath, "-vf", "setpts=1.6*PTS", "-af", "atempo=0.625", "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", outPath);
    } else if (cmd === "fastvid") {
      args.push("-i", inPath, "-vf", "setpts=0.5*PTS", "-af", "atempo=2.0", "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", outPath);
    } else if (cmd === "rotatevid") {
      const deg = String(rawArg || "90").trim();
      const transpose = deg === "180" ? "transpose=1,transpose=1" : deg === "270" ? "transpose=2" : "transpose=1";
      args.push("-i", inPath, "-vf", transpose, "-c:v", "libx264", "-preset", "veryfast", "-c:a", "copy", outPath);
    } else if (cmd === "squarevid") {
      args.push("-i", inPath, "-vf", "crop='min(iw,ih)':'min(iw,ih)'", "-c:v", "libx264", "-preset", "veryfast", "-c:a", "copy", outPath);
    } else {
      throw new Error(`Efek video "${mode}" tidak dikenal.`);
    }

    await runFfmpegVideo(args);
    const buffer = await fs.readFile(outPath);
    if (!buffer.length) throw new Error("Hasil proses video kosong.");
    return {
      buffer,
      isImage: isImageOut,
      gifPlayback: cmd === "togif",
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

module.exports = {
  downloadVideoBuffer,
  getVideoCandidate,
  transformVideoBuffer,
};
