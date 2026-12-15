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

const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const FFMPEG_TIMEOUT_MS = 45_000;

const AUDIO_EFFECT_FILTERS = {
  bass: "bass=g=15:f=110:w=0.6",
  nightcore: "asetrate=44100*1.25,aresample=44100,atempo=1.0",
  slow: "atempo=0.78,asetrate=44100*0.92,aresample=44100",
  fast: "atempo=1.25,asetrate=44100*1.2,aresample=44100",
  chipmunk: "atempo=1.1,asetrate=44100*1.45,aresample=44100",
  deep: "asetrate=44100*0.75,aresample=44100,atempo=1.15",
  robot: "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75",
  echo: "aecho=0.8:0.88:60:0.4",
  reverseaudio: "areverse",
  earrape: "acrusher=level_in=8:level_out=16:bits=8:mode=log:aa=1,volume=10dB",
};

function getAudioOrVideoSource(message) {
  const content = unwrapMessageContent(message?.message);
  if (!content) return null;

  const inspect = (wrapper, msgContent) => {
    if (!msgContent) return null;
    if (msgContent.audioMessage) {
      return { message: wrapper, media: msgContent.audioMessage, kind: "audio" };
    }
    if (msgContent.videoMessage) {
      return { message: wrapper, media: msgContent.videoMessage, kind: "video" };
    }
    const mime = String(msgContent.documentMessage?.mimetype || "").toLowerCase();
    if (mime.startsWith("audio/") || mime.startsWith("video/")) {
      return {
        message: wrapper,
        media: msgContent.documentMessage,
        kind: mime.startsWith("audio/") ? "audio" : "video",
      };
    }
    return null;
  };

  const direct = inspect(message, content);
  if (direct) return direct;
  const quoted = unwrapMessageContent(content.extendedTextMessage?.contextInfo?.quotedMessage);
  return inspect({ ...message, message: quoted }, quoted);
}

async function downloadAudioSourceBuffer(source, maxBytes = MAX_AUDIO_BYTES, downloadImpl = downloadMediaMessage) {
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

function runFfmpegArgs(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error("Proses audio melebihi batas waktu."));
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

async function transformAudioBuffer(inputBuffer, mode, inputExt = "bin") {
  const normalized = String(mode || "").toLowerCase();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot-audiofx-"));
  const safeExt = String(inputExt || "bin").replace(/[^a-z0-9]/gi, "") || "bin";
  const inPath = path.join(tempDir, `input.${safeExt}`);
  const isVn = normalized === "tovn";
  const outPath = path.join(tempDir, isVn ? "output.ogg" : "output.mp3");

  try {
    await fs.writeFile(inPath, inputBuffer);
    const args = ["-y", "-i", inPath, "-vn"];

    if (isVn) {
      args.push("-c:a", "libopus", "-b:a", "64k", "-ac", "1", "-ar", "48000", outPath);
    } else if (normalized === "toaudio") {
      args.push("-c:a", "libmp3lame", "-b:a", "192k", "-ar", "44100", outPath);
    } else {
      const filter = AUDIO_EFFECT_FILTERS[normalized];
      if (!filter) {
        throw new Error(`Efek audio "${mode}" tidak dikenal.`);
      }
      args.push("-af", filter, "-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100", outPath);
    }

    await runFfmpegArgs(args);
    const output = await fs.readFile(outPath);
    if (!output.length) throw new Error("Hasil audio kosong.");
    return {
      buffer: output,
      mimetype: isVn ? "audio/ogg; codecs=opus" : "audio/mpeg",
      ptt: isVn,
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

module.exports = {
  AUDIO_EFFECT_FILTERS,
  downloadAudioSourceBuffer,
  getAudioOrVideoSource,
  transformAudioBuffer,
};
