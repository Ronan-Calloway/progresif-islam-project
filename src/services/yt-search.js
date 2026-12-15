/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const ytDlp = require("yt-dlp-exec");
const { normalizeMediaError } = require("./media-downloader.js");

function formatDurationSeconds(sec) {
  const n = Math.floor(Number(sec || 0));
  if (!Number.isFinite(n) || n <= 0) return "-";
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const s = n % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

async function searchYouTube(query, limit = 5, timeoutMs = 25_000, ytDlpImpl = ytDlp) {
  const clean = String(query || "").trim();
  if (!clean) throw new Error("Kata kunci pencarian YouTube tidak boleh kosong.");
  const count = Math.min(10, Math.max(1, Number(limit) || 5));

  let payload;
  try {
    payload = await ytDlpImpl(`ytsearch${count}:${clean}`, {
      dumpSingleJson: true,
      flatPlaylist: true,
      skipDownload: true,
      noWarnings: true,
      socketTimeout: Math.ceil(timeoutMs / 1000),
    }, { timeout: timeoutMs });
  } catch (err) {
    throw normalizeMediaError(err);
  }

  const entries = Array.isArray(payload?.entries) ? payload.entries : (payload?.id ? [payload] : []);
  return entries
    .map((item) => {
      const id = item?.id;
      const url = item?.webpage_url || item?.url || (id ? `https://www.youtube.com/watch?v=${id}` : null);
      if (!url) return null;
      return {
        id: id || "",
        title: item?.title || "Tanpa judul",
        url: url.startsWith("http") ? url : `https://www.youtube.com/watch?v=${url}`,
        durationSeconds: Number(item?.duration || 0),
        durationLabel: formatDurationSeconds(item?.duration),
        channel: item?.uploader || item?.channel || "-",
      };
    })
    .filter(Boolean);
}

module.exports = {
  formatDurationSeconds,
  searchYouTube,
};
