/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const sharp = require("sharp");
const { getQuotedText } = require("../../core/whatsapp.js");

const SYSADMIN_COMMANDS = new Set([
  "jsonformat",
  "jsonminify",
  "jwtdecode",
  "regex",
  "color",
  "lorem",
  "crontab",
  "httpstatus",
  "chmod",
  "cidr",
]);

const HTTP_STATUS_MAP = {
  200: "OK — Permintaan berhasil.",
  201: "Created — Sumber daya baru berhasil dibuat.",
  204: "No Content — Berhasil, tanpa isi respon.",
  301: "Moved Permanently — Dialihkan secara permanen.",
  302: "Found — Dialihkan sementara.",
  304: "Not Modified — Cache masih berlaku.",
  400: "Bad Request — Permintaan tidak valid / sintaks salah.",
  401: "Unauthorized — Perlu autentikasi / token.",
  403: "Forbidden — Akses ditolak.",
  404: "Not Found — Sumber daya tidak ditemukan.",
  408: "Request Timeout — Klien terlalu lama mengirim permintaan.",
  413: "Payload Too Large — Ukuran data terlalu besar.",
  429: "Too Many Requests — Terlalu banyak permintaan (rate limit).",
  500: "Internal Server Error — Kesalahan internal server.",
  502: "Bad Gateway — Gateway menerima respon tidak valid dari upstream.",
  503: "Service Unavailable — Layanan sedang penuh atau maintenance.",
  504: "Gateway Timeout — Upstream gagal merespon tepat waktu.",
};

function rgbToHsl(r, g, b) {
  const r1 = r / 255;
  const g1 = g / 255;
  const b1 = b / 255;
  const max = Math.max(r1, g1, b1);
  const min = Math.min(r1, g1, b1);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r1) h = (g1 - b1) / d + (g1 < b1 ? 6 : 0);
    else if (max === g1) h = (b1 - r1) / d + 2;
    else h = (r1 - g1) / d + 4;
    h /= 6;
  }
  return `${Math.round(h * 360)}°, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%`;
}

function decodeChmodOctal(octalStr) {
  const clean = String(octalStr || "").trim().slice(-3);
  if (!/^[0-7]{3}$/.test(clean)) throw new Error("Format chmod harus 3 digit oktal (contoh: 755 atau 644).");
  const perm = (digit) => {
    const n = Number(digit);
    return `${n & 4 ? "r" : "-"}${n & 2 ? "w" : "-"}${n & 1 ? "x" : "-"}`;
  };
  return {
    octal: clean,
    symbolic: `${perm(clean[0])}${perm(clean[1])}${perm(clean[2])}`,
    owner: perm(clean[0]),
    group: perm(clean[1]),
    others: perm(clean[2]),
  };
}

function calculateCidr(input) {
  const match = String(input || "").trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/);
  if (!match) throw new Error("Format CIDR: <ip>/<prefix> (contoh: .cidr 192.168.1.10/24)");
  const octets = match.slice(1, 5).map(Number);
  const prefix = Number(match[5]);
  if (octets.some((o) => o < 0 || o > 255) || prefix < 0 || prefix > 32) {
    throw new Error("Alamat IP atau prefix (0-32) tidak valid.");
  }
  const ipNum = (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (ipNum & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const toIp = (n) => `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
  const totalHosts = prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(0, 2 ** (32 - prefix) - 2);
  return {
    network: toIp(network),
    broadcast: toIp(broadcast),
    netmask: toIp(mask),
    firstHost: prefix >= 31 ? toIp(network) : toIp(network + 1),
    lastHost: prefix >= 31 ? toIp(broadcast) : toIp(broadcast - 1),
    usableHosts: totalHosts,
  };
}

function describeCronField(val, label) {
  if (val === "*") return `setiap ${label}`;
  if (val.startsWith("*/")) return `setiap ${val.slice(2)} ${label}`;
  return `${label} = ${val}`;
}

async function handleSysadminCommand(sock, chatJid, text, message) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!SYSADMIN_COMMANDS.has(cmd)) return false;

  const input = arg || getQuotedText(message) || "";

  if (cmd === "jsonformat" || cmd === "jsonminify") {
    if (!input) {
      await sock.sendMessage(chatJid, { text: `Format: .${cmd} <json> (atau balas pesan JSON)` });
      return true;
    }
    try {
      const parsed = JSON.parse(input);
      const out = cmd === "jsonformat" ? JSON.stringify(parsed, null, 2) : JSON.stringify(parsed);
      await sock.sendMessage(chatJid, { text: `\`\`\`json\n${out.slice(0, 3500)}\n\`\`\`` });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: `JSON tidak valid: ${err.message}` });
    }
    return true;
  }

  if (cmd === "jwtdecode") {
    const parts = input.split(".");
    if (parts.length < 2) {
      await sock.sendMessage(chatJid, { text: "Format JWT tidak valid (harus terdiri dari header.payload.signature)." });
      return true;
    }
    try {
      const decodeSeg = (seg) => JSON.parse(Buffer.from(seg, "base64url").toString("utf8"));
      const header = decodeSeg(parts[0]);
      const payload = decodeSeg(parts[1]);
      await sock.sendMessage(chatJid, {
        text: `🔐 *JWT Decoded*\n\n*Header:*\n${JSON.stringify(header, null, 2)}\n\n*Payload:*\n${JSON.stringify(payload, null, 2)}`,
      });
    } catch {
      await sock.sendMessage(chatJid, { text: "Gagal mendekode JWT." });
    }
    return true;
  }

  if (cmd === "regex") {
    const sepIdx = arg.indexOf("|");
    if (sepIdx < 1) {
      await sock.sendMessage(chatJid, { text: "Format: .regex <pola> | <teks uji>" });
      return true;
    }
    const pattern = arg.slice(0, sepIdx).trim();
    const subject = arg.slice(sepIdx + 1).trim();
    if (pattern.length > 80 || subject.length > 1000) {
      await sock.sendMessage(chatJid, { text: "Pola atau teks uji terlalu panjang." });
      return true;
    }
    try {
      const re = new RegExp(pattern, "g");
      const matches = [...subject.matchAll(re)].slice(0, 15).map((m) => `"${m[0]}"`);
      await sock.sendMessage(chatJid, {
        text: matches.length
          ? `🔎 *Ditemukan ${matches.length} cocok:*\n${matches.join(", ")}`
          : "🔎 Tidak ada bagian teks yang cocok dengan pola tersebut.",
      });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: `Regex tidak valid: ${err.message}` });
    }
    return true;
  }

  if (cmd === "color") {
    const hexMatch = arg.replace(/^#/, "").match(/^[0-9a-f]{6}$/i);
    if (!hexMatch) {
      await sock.sendMessage(chatJid, { text: "Format: .color <#RRGGBB> (contoh: .color #38bdf8)" });
      return true;
    }
    const hex = hexMatch[0].toUpperCase();
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const png = await sharp({ create: { width: 256, height: 256, channels: 3, background: { r, g, b } } })
      .png()
      .toBuffer();
    await sock.sendMessage(chatJid, {
      image: png,
      mimetype: "image/png",
      caption: `🎨 *#${hex}*\n• RGB: rgb(${r}, ${g}, ${b})\n• HSL: hsl(${rgbToHsl(r, g, b)})`,
    });
    return true;
  }

  if (cmd === "lorem") {
    const count = Math.min(5, Math.max(1, Number(arg || 1) || 1));
    const para =
      "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.";
    await sock.sendMessage(chatJid, { text: Array(count).fill(para).join("\n\n") });
    return true;
  }

  if (cmd === "crontab") {
    const fields = arg.split(/\s+/).filter(Boolean);
    if (fields.length !== 5) {
      await sock.sendMessage(chatJid, { text: "Format: .crontab <menit> <jam> <tgl> <bulan> <hari> (contoh: .crontab */5 * * * *)" });
      return true;
    }
    const labels = ["menit", "jam", "tanggal", "bulan", "hari"];
    const desc = fields.map((f, i) => `• ${describeCronField(f, labels[i])}`).join("\n");
    await sock.sendMessage(chatJid, { text: `⏱️ *Penjelasan Cron (${arg}):*\n${desc}` });
    return true;
  }

  if (cmd === "httpstatus") {
    const code = Number(arg);
    const msg = HTTP_STATUS_MAP[code];
    await sock.sendMessage(chatJid, {
      text: msg ? `🌐 *HTTP ${code}:* ${msg}` : "Masukkan kode HTTP umum seperti 200, 301, 400, 401, 403, 404, 429, 500, 502, 503.",
    });
    return true;
  }

  if (cmd === "chmod") {
    try {
      const res = decodeChmodOctal(arg);
      await sock.sendMessage(chatJid, {
        text:
          `🔐 *chmod ${res.octal}* → \`${res.symbolic}\`\n` +
          `• Owner: \`${res.owner}\` | Group: \`${res.group}\` | Others: \`${res.others}\``,
      });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: err.message });
    }
    return true;
  }

  if (cmd === "cidr") {
    try {
      const res = calculateCidr(arg);
      await sock.sendMessage(chatJid, {
        text:
          `🌐 *Kalkulator Subnet (${arg})*\n` +
          `• Network: \`${res.network}\`\n` +
          `• Broadcast: \`${res.broadcast}\`\n` +
          `• Netmask: \`${res.netmask}\`\n` +
          `• Rentang Host: \`${res.firstHost}\` – \`${res.lastHost}\`\n` +
          `• Total Host Aktif: *${res.usableHosts}*`,
      });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: err.message });
    }
    return true;
  }

  return false;
}

module.exports = {
  SYSADMIN_COMMANDS,
  calculateCidr,
  decodeChmodOctal,
  handleSysadminCommand,
};
