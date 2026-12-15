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
const { pickRandom } = require("../../core/text.js");
const { JOKES_BANK, PERIODIC_ELEMENTS } = require("../../services/elements-data.js");

const FUN_REF_COMMANDS = new Set([
  "unsur",
  "jokes",
  "receh",
  "kamus",
  "negara",
  "buku",
  "resep",
  "kucing",
  "anjing",
  "rubah",
  "meme",
]);

async function fetchJsonSafe(url, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(url, {
    headers: { Accept: "application/json", "User-Agent": "epistemeus-wa-verifikator" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchImageBufferSafe(url, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function handleFunRefCommand(sock, chatJid, text, deps = {}) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!FUN_REF_COMMANDS.has(cmd)) return false;

  const fetchImpl = deps.fetchImpl || globalThis.fetch;

  if (cmd === "jokes" || cmd === "receh") {
    await sock.sendMessage(chatJid, { text: `🤣 *Jokes Receh:*\n${pickRandom(JOKES_BANK)}` });
    return true;
  }

  if (cmd === "unsur") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .unsur <nama, simbol, atau nomor atom> (contoh: .unsur Au atau .unsur emas)" });
      return true;
    }
    const q = arg.toLowerCase();
    const num = Number(arg);
    const el = PERIODIC_ELEMENTS.find(
      ([z, sym, name]) =>
        (Number.isInteger(num) && z === num) ||
        sym.toLowerCase() === q ||
        name.toLowerCase().includes(q)
    );
    if (!el) {
      await sock.sendMessage(chatJid, { text: `Unsur "${arg}" tidak ditemukan dalam tabel periodik.` });
      return true;
    }
    await sock.sendMessage(chatJid, {
      text: `⚛️ *${el[2]} (${el[1]})*\n• Nomor Atom: *${el[0]}*\n• Massa Atom: *${el[3]} u*\n• Golongan: ${el[4]}`,
    });
    return true;
  }

  if (cfg.DRY_RUN) return true;

  if (cmd === "kamus") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .kamus <kata bahasa Inggris>" });
      return true;
    }
    try {
      const data = await fetchJsonSafe(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(arg)}`, fetchImpl);
      const entry = data?.[0];
      const meaning = entry?.meanings?.[0];
      const def = meaning?.definitions?.[0];
      await sock.sendMessage(chatJid, {
        text:
          `📖 *${entry?.word || arg}* ${entry?.phonetic ? `(${entry.phonetic})` : ""}\n` +
          `_${meaning?.partOfSpeech || "word"}_\n` +
          `• Arti: ${def?.definition || "-"}\n` +
          (def?.example ? `• Contoh: "${def.example}"` : ""),
      });
    } catch {
      await sock.sendMessage(chatJid, { text: `Kata "${arg}" tidak ditemukan di kamus Inggris.` });
    }
    return true;
  }

  if (cmd === "negara") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .negara <nama negara>" });
      return true;
    }
    try {
      const data = await fetchJsonSafe(`https://restcountries.com/v3.1/name/${encodeURIComponent(arg)}`, fetchImpl);
      const c = data?.[0];
      const currencies = Object.values(c?.currencies || {}).map((x) => x.name).join(", ");
      const langs = Object.values(c?.languages || {}).join(", ");
      await sock.sendMessage(chatJid, {
        text:
          `🌍 *${c?.name?.common || arg}* ${c?.flag || ""}\n` +
          `• Ibu Kota: ${c?.capital?.[0] || "-"}\n` +
          `• Kawasan: ${c?.region || "-"} (${c?.subregion || "-"})\n` +
          `• Populasi: ${Number(c?.population || 0).toLocaleString("id-ID")}\n` +
          `• Mata Uang: ${currencies || "-"}\n` +
          `• Bahasa: ${langs || "-"}`,
      });
    } catch {
      await sock.sendMessage(chatJid, { text: `Negara "${arg}" tidak ditemukan.` });
    }
    return true;
  }

  if (cmd === "buku") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .buku <judul buku>" });
      return true;
    }
    try {
      const data = await fetchJsonSafe(`https://openlibrary.org/search.json?q=${encodeURIComponent(arg)}&limit=3`, fetchImpl);
      const docs = data?.docs || [];
      if (!docs.length) {
        await sock.sendMessage(chatJid, { text: `Buku "${arg}" tidak ditemukan.` });
        return true;
      }
      const lines = docs.slice(0, 3).map(
        (b, i) =>
          `${i + 1}. *${b.title}*\n   Penulis: ${(b.author_name || ["-"]).join(", ")} (${b.first_publish_year || "-"})`
      );
      await sock.sendMessage(chatJid, { text: `📚 *Hasil Pencarian Buku:*\n\n${lines.join("\n\n")}` });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: `Gagal mencari buku: ${err.message}` });
    }
    return true;
  }

  if (cmd === "resep") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .resep <nama masakan (English)>" });
      return true;
    }
    try {
      const data = await fetchJsonSafe(`https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(arg)}`, fetchImpl);
      const meal = data?.meals?.[0];
      if (!meal) {
        await sock.sendMessage(chatJid, { text: `Resep "${arg}" tidak ditemukan.` });
        return true;
      }
      const steps = String(meal.strInstructions || "").slice(0, 1100);
      await sock.sendMessage(chatJid, {
        text: `🍳 *${meal.strMeal}* (${meal.strCategory || "-"} · ${meal.strArea || "-"})\n\n${steps}`,
      });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: `Gagal mengambil resep: ${err.message}` });
    }
    return true;
  }

  if (cmd === "kucing" || cmd === "anjing" || cmd === "rubah" || cmd === "meme") {
    try {
      let imageUrl = "";
      let caption = "";
      if (cmd === "kucing") {
        const res = await fetchJsonSafe("https://api.thecatapi.com/v1/images/search", fetchImpl);
        imageUrl = res?.[0]?.url;
        caption = "🐱 Meow!";
      } else if (cmd === "anjing") {
        const res = await fetchJsonSafe("https://dog.ceo/api/breeds/image/random", fetchImpl);
        imageUrl = res?.message;
        caption = "🐶 Woof!";
      } else if (cmd === "rubah") {
        const res = await fetchJsonSafe("https://randomfox.ca/floof/", fetchImpl);
        imageUrl = res?.image;
        caption = "🦊 Floof!";
      } else {
        const res = await fetchJsonSafe("https://meme-api.com/gimme", fetchImpl);
        imageUrl = res?.url;
        caption = `😂 ${res?.title || "Meme acak"}`;
      }
      if (!imageUrl) throw new Error("Gambar tidak tersedia.");
      const imgBuf = await fetchImageBufferSafe(imageUrl, fetchImpl);
      await sock.sendMessage(chatJid, { image: imgBuf, caption });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: `Gagal mengambil gambar .${cmd}: ${err.message}` });
    }
    return true;
  }

  return false;
}

module.exports = {
  FUN_REF_COMMANDS,
  handleFunRefCommand,
};
