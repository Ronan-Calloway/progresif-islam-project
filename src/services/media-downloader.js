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
const ytDlp = require("yt-dlp-exec");
const ffmpegPath = require("ffmpeg-static");
const { canonicalYouTubeUrl, parseYouTubeUrl, removeDownloadedFile } = require("./youtube.js");

const PLATFORM_DOMAINS = {
  youtube: ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"],
  tiktok: ["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"],
  instagram: ["instagram.com", "www.instagram.com", "instagr.am"],
  facebook: ["facebook.com", "www.facebook.com", "m.facebook.com", "fb.watch", "fb.com"],
  twitter: ["twitter.com", "www.twitter.com", "mobile.twitter.com", "x.com", "www.x.com", "t.co"],
};

const SUPPORTED_GENERAL_HOSTS = new Set([
  ...Object.values(PLATFORM_DOMAINS).flat(),
  "threads.net",
  "www.threads.net",
  "reddit.com",
  "www.reddit.com",
  "redd.it",
  "pinterest.com",
  "www.pinterest.com",
  "pin.it",
  "soundcloud.com",
  "www.soundcloud.com",
  "m.soundcloud.com",
  "vimeo.com",
  "www.vimeo.com",
  "dailymotion.com",
  "www.dailymotion.com",
]);

function isPrivateOrLocalHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local")) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|::1$|fc00:|fe80:)/i.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  return false;
}

function validateMediaUrl(rawUrl, platform = null) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(parsed.protocol)) return null;
  const host = parsed.hostname.toLowerCase();
  if (isPrivateOrLocalHost(host)) return null;

  if (platform) {
    const allowed = PLATFORM_DOMAINS[platform];
    if (!allowed || !allowed.includes(host)) return null;
  } else if (!SUPPORTED_GENERAL_HOSTS.has(host)) {
    return null;
  }

  // Normalisasi link YouTube agar parameter playlist/radio tidak ikut diproses.
  if (PLATFORM_DOMAINS.youtube.includes(host)) {
    const videoId = parseYouTubeUrl(parsed.toString());
    if (!videoId) return null;
    return canonicalYouTubeUrl(videoId);
  }

  return parsed.toString();
}

function normalizeMediaError(error) {
  const details = [error?.shortMessage, error?.stderr, error?.message]
    .filter(Boolean)
    .join("\n");
  if (/sign in to confirm|confirm you(?:'|’)re not a bot|not a bot|login required|cookies/i.test(details)) {
    return new Error("Platform meminta login atau verifikasi akses untuk konten ini.");
  }
  if (/timed out|timeout|operation was aborted/i.test(details)) {
    return new Error("Platform tidak merespons sebelum batas waktu download.");
  }
  if (/video unavailable|private video|this video is unavailable|not available/i.test(details)) {
    return new Error("Konten tidak tersedia atau bersifat privat.");
  }

  const conciseDetails = details
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("ERROR:"))
    .at(-1)
    ?.replace(/^ERROR:\s*/, "");
  return new Error(conciseDetails || "Gagal mengunduh media dari URL tersebut.");
}

function safeFilename(title, fallback = "media") {
  return String(title || fallback)
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100) || fallback;
}

async function downloadSocialMedia(inputUrl, { format = "mp4", platform = null, config }, ytDlpImpl = ytDlp) {
  const normalizedUrl = validateMediaUrl(inputUrl, platform);
  if (!normalizedUrl) {
    throw new Error(
      platform
        ? `URL ${platform} tidak valid atau tidak didukung.`
        : "URL media sosial tidak valid atau platform belum didukung."
    );
  }

  const isAudio = format === "mp3";
  const outputDir = path.resolve(isAudio ? config.MP3_OUTPUT_DIR : (config.MEDIA_OUTPUT_DIR || "./tmp/media"));
  await fs.mkdir(outputDir, { recursive: true });
  const timeout = isAudio
    ? Math.max(10_000, Number(config.MP3_DOWNLOAD_TIMEOUT_MS) || 120_000)
    : Math.max(10_000, Number(config.MP4_DOWNLOAD_TIMEOUT_MS) || 300_000);

  let metadata;
  try {
    metadata = await ytDlpImpl(normalizedUrl, {
      dumpSingleJson: true,
      skipDownload: true,
      noPlaylist: true,
      noWarnings: true,
      socketTimeout: Math.ceil(timeout / 1000),
    }, { timeout });
  } catch (error) {
    throw normalizeMediaError(error);
  }

  const duration = Number(metadata?.duration || 0);
  const maxDuration = isAudio
    ? Number(config.MP3_MAX_DURATION_SECONDS)
    : Number(config.MP4_MAX_DURATION_SECONDS || 600);
  if (duration > maxDuration) {
    throw new Error(`Durasi media maksimal ${Math.floor(maxDuration / 60)} menit.`);
  }

  const outputBase = `${Date.now()}-${String(metadata?.id || "item").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "item"}`;
  const outputTemplate = path.join(outputDir, `${outputBase}.%(ext)s`);
  const expectedFilePath = path.join(outputDir, `${outputBase}.${isAudio ? "mp3" : "mp4"}`);

  try {
    if (isAudio) {
      await ytDlpImpl(normalizedUrl, {
        extractAudio: true,
        audioFormat: "mp3",
        audioQuality: "128K",
        ffmpegLocation: ffmpegPath,
        output: outputTemplate,
        noPlaylist: true,
        noWarnings: true,
        socketTimeout: Math.ceil(timeout / 1000),
      }, { timeout });
    } else {
      await ytDlpImpl(normalizedUrl, {
        format: "bv*[height<=720][ext=mp4][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=720]+ba/b[height<=720]/bv*+ba/b",
        mergeOutputFormat: "mp4",
        ffmpegLocation: ffmpegPath,
        output: outputTemplate,
        noPlaylist: true,
        noWarnings: true,
        socketTimeout: Math.ceil(timeout / 1000),
      }, { timeout });
    }
  } catch (error) {
    await removeDownloadedFile(expectedFilePath);
    throw normalizeMediaError(error);
  }

  try {
    await fs.access(expectedFilePath);
  } catch {
    throw new Error(`File ${format.toUpperCase()} tidak berhasil dibuat.`);
  }

  const stat = await fs.stat(expectedFilePath);
  const maxSize = isAudio
    ? Number(config.MP3_MAX_FILE_SIZE_BYTES)
    : Number(config.MP4_MAX_FILE_SIZE_BYTES || 1536 * 1024 * 1024);
  if (stat.size > maxSize) {
    await removeDownloadedFile(expectedFilePath);
    throw new Error(`Ukuran file ${format.toUpperCase()} melebihi batas maksimal server (${Math.round(maxSize / (1024 * 1024))} MB).`);
  }

  const inlineLimit = Number(config.MP4_VIDEO_INLINE_MAX_BYTES || 50 * 1024 * 1024);
  return {
    filePath: expectedFilePath,
    format,
    title: safeFilename(metadata?.title, isAudio ? "audio" : "video"),
    duration,
    size: stat.size,
    sendAsDocument: !isAudio && stat.size > inlineLimit,
  };
}

module.exports = {
  PLATFORM_DOMAINS,
  SUPPORTED_GENERAL_HOSTS,
  downloadSocialMedia,
  normalizeMediaError,
  validateMediaUrl,
};
