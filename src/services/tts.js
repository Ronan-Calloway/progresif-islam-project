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
const ffmpegPath = require("ffmpeg-static");
const { splitTextIntoChunks } = require("../core/text.js");

function parseTtsArgs(rawArgs) {
  const trimmed = String(rawArgs || "").trim();
  if (!trimmed) return { lang: "id", text: "" };
  const langMatch = trimmed.match(/^([a-z]{2}(?:-[a-z]{2})?)\s+([\s\S]+)$/i);
  if (langMatch) {
    return { lang: langMatch[1].toLowerCase(), text: langMatch[2].trim() };
  }
  return { lang: "id", text: trimmed };
}

function mp3ToOggOpus(mp3Buffers) {
  return new Promise((resolve, reject) => {
    fs.mkdtemp(path.join(os.tmpdir(), "wa-tts-"))
      .then(async (workDir) => {
        try {
          const listPath = path.join(workDir, "list.txt");
          const outPath = path.join(workDir, "voice.ogg");
          const listLines = [];
          for (let i = 0; i < mp3Buffers.length; i += 1) {
            const partPath = path.join(workDir, `part_${i}.mp3`);
            await fs.writeFile(partPath, mp3Buffers[i]);
            listLines.push(`file '${partPath.replace(/'/g, "'\\''")}'`);
          }
          await fs.writeFile(listPath, listLines.join("\n"), "utf8");

          await new Promise((res, rej) => {
            const proc = spawn(
              ffmpegPath,
              ["-y", "-f", "concat", "-safe", "0", "-i", listPath, "-c:a", "libopus", "-b:a", "48k", "-ac", "1", outPath],
              { stdio: ["ignore", "ignore", "pipe"] }
            );
            let stderr = "";
            proc.stderr.setEncoding("utf8");
            proc.stderr.on("data", (d) => { stderr = `${stderr}${d}`.slice(-1500); });
            proc.once("error", rej);
            proc.once("close", (code) => {
              if (code === 0) return res();
              rej(new Error(`Konversi audio TTS gagal${stderr ? `: ${stderr.trim().split("\n").at(-1)}` : ""}`));
            });
          });
          const ogg = await fs.readFile(outPath);
          resolve(ogg);
        } catch (err) {
          reject(err);
        } finally {
          await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
        }
      })
      .catch(reject);
  });
}

async function synthesizeSpeechOgg(text, lang = "id", timeoutMs = 15_000, fetchImpl = globalThis.fetch) {
  const chunks = splitTextIntoChunks(String(text || "").trim(), 180);
  if (!chunks.length) throw new Error("Teks TTS tidak boleh kosong.");

  const mp3Parts = [];
  for (const chunk of chunks) {
    const url = new URL("https://translate.google.com/translate_tts");
    url.searchParams.set("ie", "UTF-8");
    url.searchParams.set("q", chunk);
    url.searchParams.set("tl", lang);
    url.searchParams.set("client", "tw-ob");

    const response = await fetchImpl(url, {
      headers: {
        "User-Agent": "Mozilla/5.0",
        Referer: "https://translate.google.com/",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      throw new Error(`Layanan TTS HTTP ${response.status}`);
    }
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length === 0) throw new Error("Layanan TTS mengembalikan audio kosong.");
    mp3Parts.push(buf);
  }

  return mp3ToOggOpus(mp3Parts);
}

module.exports = {
  parseTtsArgs,
  synthesizeSpeechOgg,
};
