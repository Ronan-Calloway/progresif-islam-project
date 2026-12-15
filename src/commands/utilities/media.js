/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const cfg = require("../../../config.js");
const store = require("../../core/store.js");
const state = require("../../core/state.js");
const { numberFromJid } = require("../../core/whatsapp.js");
const { downloadSocialMedia } = require("../../services/media-downloader.js");
const { searchYouTube } = require("../../services/yt-search.js");
const { withPresence } = require("../../services/wa-presence.js");
const { removeDownloadedFile } = require("../../services/youtube.js");

const COMMAND_PLATFORM_MAP = {
  mp3: { platform: null, defaultFormat: "mp3" },
  ytmp3: { platform: "youtube", defaultFormat: "mp3" },
  mp4: { platform: null, defaultFormat: "mp4" },
  yt: { platform: "youtube", defaultFormat: "mp4" },
  ytmp4: { platform: "youtube", defaultFormat: "mp4" },
  tiktok: { platform: "tiktok", defaultFormat: "mp4" },
  tt: { platform: "tiktok", defaultFormat: "mp4" },
  ig: { platform: "instagram", defaultFormat: "mp4" },
  instagram: { platform: "instagram", defaultFormat: "mp4" },
  fb: { platform: "facebook", defaultFormat: "mp4" },
  facebook: { platform: "facebook", defaultFormat: "mp4" },
  x: { platform: "twitter", defaultFormat: "mp4" },
  twitter: { platform: "twitter", defaultFormat: "mp4" },
  dl: { platform: null, defaultFormat: "mp4" },
  download: { platform: null, defaultFormat: "mp4" },
};

function parseMediaCommandArgs(commandName, rawArgs) {
  const tokens = String(rawArgs || "").trim().split(/\s+/).filter(Boolean);
  const spec = COMMAND_PLATFORM_MAP[commandName] || { platform: null, defaultFormat: "mp4" };
  let format = spec.defaultFormat;
  let url = null;

  for (const token of tokens) {
    if (/^(?:-+)?mp3$|^audio$/i.test(token)) {
      format = "mp3";
    } else if (/^(?:-+)?mp4$|^video$/i.test(token)) {
      format = "mp4";
    } else if (!url) {
      url = token;
    }
  }

  return {
    platform: spec.platform,
    format,
    url,
  };
}

async function handleSocialMediaDownloadCommand(sock, chatJid, senderJid, text, deps = {}) {
  const match = text.trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;

  const commandName = match[1].toLowerCase();
  if (!COMMAND_PLATFORM_MAP[commandName]) return false;

  if (!cfg.MP3_DOWNLOADER_ENABLED) {
    await sock.sendMessage(chatJid, { text: "Downloader media sedang dinonaktifkan." });
    return true;
  }

  const { platform, format, url } = parseMediaCommandArgs(commandName, match[2]);
  if (!url) {
    await sock.sendMessage(chatJid, {
      text: `Format: .${commandName} ${platform ? `<link ${platform}>` : "<link YouTube/TikTok/IG/FB/X>"} [mp3|mp4]`,
    });
    return true;
  }
  if (!senderJid) return true;

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "mp3");
  const cooldownLeft = cfg.MP3_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Downloader media bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }
  if (state.mp3DownloadInFlight) {
    await sock.sendMessage(chatJid, { text: "Masih ada proses download media lain. Coba lagi sebentar." });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Command .${commandName} (${format}) dari ${number}; tidak mengunduh atau mengirim file.`);
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "mp3", Date.now());
  state.mp3DownloadInFlight = true;
  let downloaded = null;
  try {
    await sock.sendMessage(chatJid, {
      text: `Sedang mengunduh ${format.toUpperCase()}${platform ? ` (${platform})` : ""}. Mohon tunggu...`,
    });
    await withPresence(sock, chatJid, format === "mp3" ? "recording" : "composing", async () => {
      downloaded = await downloadSocialMedia(
        url,
        { format, platform, config: cfg },
        deps.ytDlpImpl
      );
      await sendDownloadedMediaFile(sock, chatJid, downloaded);
    });
  } catch (error) {
    console.error(`[MEDIA] Gagal memproses .${commandName} dari ${number}:`, error?.message || error);
    await sock.sendMessage(chatJid, {
      text: `Download ${format.toUpperCase()} gagal: ${error?.message || "terjadi kesalahan saat memproses media."}`,
    });
  } finally {
    await removeDownloadedFile(downloaded?.filePath);
    state.mp3DownloadInFlight = false;
  }
  return true;
}

async function sendDownloadedMediaFile(sock, chatJid, downloaded) {
  if (downloaded.format === "mp3") {
    await sock.sendMessage(chatJid, {
      audio: { url: downloaded.filePath },
      mimetype: "audio/mpeg",
      fileName: `${downloaded.title}.mp3`,
      ptt: false,
    });
    return;
  }
  if (downloaded.sendAsDocument) {
    const sizeMb = (downloaded.size / (1024 * 1024)).toFixed(1);
    await sock.sendMessage(chatJid, {
      document: { url: downloaded.filePath },
      mimetype: "video/mp4",
      fileName: `${downloaded.title}.mp4`,
      caption: `🎬 ${downloaded.title} (${sizeMb} MB — dikirim sebagai dokumen agar lolos batas ukuran WhatsApp)`,
    });
    return;
  }
  try {
    await sock.sendMessage(chatJid, {
      video: { url: downloaded.filePath },
      mimetype: "video/mp4",
      caption: `🎬 ${downloaded.title}`,
    });
  } catch {
    const sizeMb = ((downloaded.size || 0) / (1024 * 1024)).toFixed(1);
    await sock.sendMessage(chatJid, {
      document: { url: downloaded.filePath },
      mimetype: "video/mp4",
      fileName: `${downloaded.title}.mp4`,
      caption: `🎬 ${downloaded.title} (${sizeMb} MB — dikirim sebagai dokumen)`,
    });
  }
}

async function handlePlayOrYtSearchCommand(sock, chatJid, senderJid, text, deps = {}) {
  const match = String(text || "").trim().match(/^\.(play|ytsearch|yts)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();

  if (!arg) {
    await sock.sendMessage(chatJid, {
      text:
        cmd === "play"
          ? "Format: .play <judul lagu / artis> (tambahkan `mp4` di depan untuk video, mis. .play mp4 laskar pelangi)"
          : `Format: .${cmd} <kata kunci pencarian YouTube>`,
    });
    return true;
  }

  if (cfg.DRY_RUN) return true;

  if (cmd === "ytsearch" || cmd === "yts") {
    try {
      const results = await withPresence(sock, chatJid, "composing", () =>
        searchYouTube(arg, 5, 25_000, deps.ytDlpImpl)
      );
      if (results.length === 0) {
        await sock.sendMessage(chatJid, { text: `Tidak ditemukan hasil YouTube untuk "${arg}".` });
        return true;
      }
      const lines = results.map(
        (item, idx) =>
          `${idx + 1}. *${item.title}*\n   Durasi: ${item.durationLabel} · ${item.channel}\n   ${item.url}`
      );
      await sock.sendMessage(chatJid, { text: `🔎 *Hasil YouTube: ${arg}*\n\n${lines.join("\n\n")}` });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: `Pencarian YouTube gagal: ${err?.message || "error"}` });
    }
    return true;
  }

  if (!cfg.MP3_DOWNLOADER_ENABLED) {
    await sock.sendMessage(chatJid, { text: "Downloader media sedang dinonaktifkan." });
    return true;
  }

  let format = "mp3";
  let query = arg;
  if (/^mp4\s+/i.test(arg)) {
    format = "mp4";
    query = arg.replace(/^mp4\s+/i, "").trim();
  } else if (/^mp3\s+/i.test(arg)) {
    query = arg.replace(/^mp3\s+/i, "").trim();
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "mp3");
  const cooldownLeft = cfg.MP3_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Downloader media bisa digunakan lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }
  if (state.mp3DownloadInFlight) {
    await sock.sendMessage(chatJid, { text: "Masih ada proses download media lain. Coba lagi sebentar." });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "mp3", Date.now());
  state.mp3DownloadInFlight = true;
  let downloaded = null;
  try {
    const progressMsg = await sock.sendMessage(chatJid, { text: `🔎 Mencari *${query}* di YouTube...` });
    const results = await withPresence(sock, chatJid, format === "mp3" ? "recording" : "composing", async () => {
      const hits = await searchYouTube(query, 1, 25_000, deps.ytDlpImpl);
      if (!hits.length) throw new Error(`Lagu/video "${query}" tidak ditemukan.`);
      const first = hits[0];
      if (progressMsg?.key) {
        await sock.sendMessage(chatJid, {
          text: `⬇️ Mengunduh ${format.toUpperCase()}: *${first.title}* (${first.durationLabel})...`,
          edit: progressMsg.key,
        }).catch(() => {});
      }
      downloaded = await downloadSocialMedia(first.url, { format, platform: "youtube", config: cfg }, deps.ytDlpImpl);
      return first;
    });
    if (progressMsg?.key) {
      await sock.sendMessage(chatJid, {
        text: `✅ Selesai: *${results.title}*`,
        edit: progressMsg.key,
      }).catch(() => {});
    }
    await sendDownloadedMediaFile(sock, chatJid, downloaded);
  } catch (err) {
    await sock.sendMessage(chatJid, { text: `Gagal memutar/mengunduh: ${err?.message || "error"}` });
  } finally {
    await removeDownloadedFile(downloaded?.filePath);
    state.mp3DownloadInFlight = false;
  }
  return true;
}

module.exports = {
  COMMAND_PLATFORM_MAP,
  handlePlayOrYtSearchCommand,
  handleSocialMediaDownloadCommand,
  parseMediaCommandArgs,
};
