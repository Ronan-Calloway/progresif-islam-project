/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const crypto = require("crypto");
const cfg = require("../../../config.js");
const { getQuotedText } = require("../../core/whatsapp.js");
const {
  computeHashes,
  convertMorseAuto,
  convertUnit,
  countTextStats,
  evaluateMathExpression,
  generatePassword,
  lookupDnsRecords,
  lookupIpOrHostInfo,
  shortenUrl,
  toAlayText,
  toFancyVariants,
} = require("../../services/dev-tools.js");

const DEV_TOOL_COMMANDS = new Set([
  "calc",
  "konversi",
  "fancy",
  "alay",
  "balikkata",
  "hitungkata",
  "morse",
  "base64enc",
  "base64dec",
  "hash",
  "uuid",
  "passgen",
  "shorturl",
  "dns",
  "ip",
]);

function resolveArgOrQuoted(arg, message) {
  return arg || getQuotedText(message) || "";
}

async function handleDevToolCommand(sock, chatJid, text, message, deps = {}) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!DEV_TOOL_COMMANDS.has(cmd)) return false;

  if (cmd === "calc") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Contoh: .calc (15 + 5) * 3 - sqrt(16)" });
      return true;
    }
    try {
      const value = evaluateMathExpression(arg);
      await sock.sendMessage(chatJid, { text: `🧮 *Hasil:* \`${arg}\` = *${value}*` });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `Gagal menghitung: ${error.message}` });
    }
    return true;
  }

  if (cmd === "konversi") {
    const parts = arg.split(/\s+/).filter(Boolean);
    if (parts.length < 3) {
      await sock.sendMessage(chatJid, {
        text: "Format: .konversi <angka> <dari> <ke>\nContoh: .konversi 10 km mi | .konversi 37 c f | .konversi 2 gb mb",
      });
      return true;
    }
    try {
      const out = convertUnit(parts[0], parts[1], parts[2]);
      await sock.sendMessage(chatJid, { text: `📐 *${parts[0]} ${parts[1]}* = *${out} ${parts[2]}*` });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: error.message });
    }
    return true;
  }

  if (cmd === "fancy") {
    const input = resolveArgOrQuoted(arg, message);
    if (!input) {
      await sock.sendMessage(chatJid, { text: "Format: .fancy <teks>" });
      return true;
    }
    await sock.sendMessage(chatJid, { text: `✨ *Gaya Teks:*\n${toFancyVariants(input)}` });
    return true;
  }

  if (cmd === "alay") {
    const input = resolveArgOrQuoted(arg, message);
    if (!input) {
      await sock.sendMessage(chatJid, { text: "Format: .alay <teks>" });
      return true;
    }
    await sock.sendMessage(chatJid, { text: toAlayText(input) });
    return true;
  }

  if (cmd === "balikkata") {
    const input = resolveArgOrQuoted(arg, message);
    if (!input) {
      await sock.sendMessage(chatJid, { text: "Format: .balikkata <teks>" });
      return true;
    }
    await sock.sendMessage(chatJid, { text: Array.from(input).reverse().join("") });
    return true;
  }

  if (cmd === "hitungkata") {
    const input = resolveArgOrQuoted(arg, message);
    if (!input) {
      await sock.sendMessage(chatJid, { text: "Format: .hitungkata <teks> (atau balas pesan)" });
      return true;
    }
    const stats = countTextStats(input);
    await sock.sendMessage(chatJid, {
      text:
        `📝 *Statistik Teks*\n` +
        `• Kata: *${stats.words}*\n` +
        `• Karakter (dengan spasi): *${stats.charsWithSpaces}*\n` +
        `• Karakter (tanpa spasi): *${stats.charsWithoutSpaces}*\n` +
        `• Baris: *${stats.lines}*`,
    });
    return true;
  }

  if (cmd === "morse") {
    const input = resolveArgOrQuoted(arg, message);
    if (!input) {
      await sock.sendMessage(chatJid, { text: "Format: .morse <teks atau kode morse>" });
      return true;
    }
    const res = convertMorseAuto(input);
    await sock.sendMessage(chatJid, {
      text: `📡 *Morse (${res.mode === "decode" ? "Terjemahan" : "Sandi"}):*\n${res.output || "(kosong)"}`,
    });
    return true;
  }

  if (cmd === "base64enc") {
    const input = resolveArgOrQuoted(arg, message);
    if (!input) {
      await sock.sendMessage(chatJid, { text: "Format: .base64enc <teks>" });
      return true;
    }
    await sock.sendMessage(chatJid, { text: Buffer.from(input, "utf8").toString("base64") });
    return true;
  }

  if (cmd === "base64dec") {
    const input = resolveArgOrQuoted(arg, message);
    if (!input) {
      await sock.sendMessage(chatJid, { text: "Format: .base64dec <kode base64>" });
      return true;
    }
    await sock.sendMessage(chatJid, { text: Buffer.from(input, "base64").toString("utf8") });
    return true;
  }

  if (cmd === "hash") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .hash [md5|sha1|sha256|sha512] <teks>" });
      return true;
    }
    const firstWord = arg.split(/\s+/)[0].toLowerCase();
    const isAlgo = ["md5", "sha1", "sha256", "sha512"].includes(firstWord);
    const payload = isAlgo ? arg.slice(firstWord.length).trim() : arg;
    if (!payload) {
      await sock.sendMessage(chatJid, { text: "Masukkan teks yang ingin di-hash." });
      return true;
    }
    const hashes = computeHashes(isAlgo ? firstWord : "", payload);
    await sock.sendMessage(chatJid, {
      text: hashes.map((h) => `*${h.algo}:*\n\`${h.digest}\``).join("\n\n"),
    });
    return true;
  }

  if (cmd === "uuid") {
    const count = Math.min(10, Math.max(1, Number(arg || 1) || 1));
    const uuids = Array.from({ length: count }, () => crypto.randomUUID());
    await sock.sendMessage(chatJid, { text: uuids.join("\n") });
    return true;
  }

  if (cmd === "passgen") {
    const pw = generatePassword(arg);
    await sock.sendMessage(chatJid, { text: `🔑 *Kata Sandi (${pw.length} karakter):*\n\`${pw}\`` });
    return true;
  }

  if (cmd === "shorturl") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .shorturl <url>" });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    try {
      const shortLink = await shortenUrl(arg, deps.fetchImpl);
      await sock.sendMessage(chatJid, { text: `🔗 *Short URL:* ${shortLink}` });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `Gagal memperpendek URL: ${error.message}` });
    }
    return true;
  }

  if (cmd === "dns") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .dns <domain>" });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    try {
      const rec = await lookupDnsRecords(arg, deps.dnsResolver);
      await sock.sendMessage(chatJid, {
        text:
          `🌐 *DNS: ${rec.domain}*\n` +
          `• A: ${rec.a.join(", ") || "-"}\n` +
          `• AAAA: ${rec.aaaa.join(", ") || "-"}\n` +
          `• MX: ${rec.mx.join(", ") || "-"}\n` +
          `• NS: ${rec.ns.join(", ") || "-"}\n` +
          `• TXT: ${rec.txt.join(" | ") || "-"}`,
      });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `DNS lookup gagal: ${error.message}` });
    }
    return true;
  }

  if (cmd === "ip") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .ip <ip atau domain>" });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    try {
      const info = await lookupIpOrHostInfo(arg, deps.fetchImpl, deps.dnsLookup);
      await sock.sendMessage(chatJid, {
        text:
          `📡 *Info IP: ${info.ip}*\n` +
          `• Negara: ${info.country || "-"} (${info.country_code || "-"})\n` +
          `• Kota/Wilayah: ${info.city || "-"}, ${info.region || "-"}\n` +
          `• ISP/Org: ${info.connection?.isp || info.connection?.org || "-"}\n` +
          `• Zona Waktu: ${info.timezone?.id || "-"}`,
      });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `Cek IP gagal: ${error.message}` });
    }
    return true;
  }

  return false;
}

module.exports = {
  DEV_TOOL_COMMANDS,
  handleDevToolCommand,
};
