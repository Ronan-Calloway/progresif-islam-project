/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const { getQuotedText } = require("../../core/whatsapp.js");

const TEXT_CIPHER_COMMANDS = new Set([
  "rot13",
  "caesar",
  "atbash",
  "hexenc",
  "hexdec",
  "binenc",
  "bindec",
  "urlenc",
  "urldec",
  "upper",
  "lower",
  "titlecase",
  "sponge",
  "vaporwave",
  "upsidedown",
  "slug",
]);

const UPSIDE_DOWN_MAP = {
  a: "ɐ", b: "q", c: "ɔ", d: "p", e: "ǝ", f: "ɟ", g: "ƃ", h: "ɥ", i: "ᴉ",
  j: "ɾ", k: "ʞ", l: "l", m: "ɯ", n: "u", o: "o", p: "d", q: "b", r: "ɹ",
  s: "s", t: "ʇ", u: "n", v: "ʌ", w: "ʍ", x: "x", y: "ʎ", z: "z",
  A: "∀", B: "𐐒", C: "Ɔ", D: "ᗡ", E: "Ǝ", F: "Ⅎ", G: "פ", H: "H", I: "I",
  J: "ſ", K: "ʞ", L: "˥", M: "W", N: "N", O: "O", P: "Ԁ", Q: "Q", R: "ᴚ",
  S: "S", T: "⊥", U: "∩", V: "Λ", W: "M", X: "X", Y: "⅄", Z: "Z",
  0: "0", 1: "Ɩ", 2: "ᄅ", 3: "Ɛ", 4: "ㄣ", 5: "ϛ", 6: "9", 7: "ㄥ", 8: "8", 9: "6",
  "?": "¿", "!": "¡", ".": "˙", ",": "'",
};

function caesarShift(text, shift) {
  const s = ((shift % 26) + 26) % 26;
  return String(text || "").replace(/[a-z]/gi, (ch) => {
    const base = ch <= "Z" ? 65 : 97;
    return String.fromCharCode(((ch.charCodeAt(0) - base + s) % 26) + base);
  });
}

function atbashTransform(text) {
  return String(text || "").replace(/[a-z]/gi, (ch) => {
    const base = ch <= "Z" ? 65 : 97;
    return String.fromCharCode(base + (25 - (ch.charCodeAt(0) - base)));
  });
}

function toFullwidth(text) {
  return [...String(text || "")]
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (ch === " ") return "　";
      if (code >= 33 && code <= 126) return String.fromCharCode(code + 0xfee0);
      return ch;
    })
    .join("");
}

function toUpsideDown(text) {
  return [...String(text || "")]
    .map((ch) => UPSIDE_DOWN_MAP[ch] || ch)
    .reverse()
    .join("");
}

function toTitleCase(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

function toSpongeBobCase(text) {
  let idx = 0;
  return [...String(text || "")]
    .map((ch) => {
      if (!/[a-z]/i.test(ch)) return ch;
      const out = idx % 2 === 0 ? ch.toLowerCase() : ch.toUpperCase();
      idx += 1;
      return out;
    })
    .join("");
}

function toSlug(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function handleTextCipherCommand(sock, chatJid, text, message) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!TEXT_CIPHER_COMMANDS.has(cmd)) return false;

  const input = arg || getQuotedText(message) || "";
  if (!input && cmd !== "caesar") {
    await sock.sendMessage(chatJid, { text: `Format: .${cmd} <teks> (atau balas pesan teks)` });
    return true;
  }

  let output = "";
  if (cmd === "rot13") {
    output = caesarShift(input, 13);
  } else if (cmd === "caesar") {
    const cm = arg.match(/^(-?\d+)\s+([\s\S]+)$/);
    const shift = cm ? Number(cm[1]) : NaN;
    const payload = cm ? cm[2] : "";
    if (!Number.isInteger(shift) || !payload) {
      await sock.sendMessage(chatJid, { text: "Format: .caesar <geser> <teks> (contoh: .caesar 3 halo)" });
      return true;
    }
    output = caesarShift(payload, shift);
  } else if (cmd === "atbash") {
    output = atbashTransform(input);
  } else if (cmd === "hexenc") {
    output = Buffer.from(input, "utf8").toString("hex");
  } else if (cmd === "hexdec") {
    const hex = input.replace(/\s+/g, "");
    if (!/^[0-9a-f]*$/i.test(hex) || hex.length % 2 !== 0) {
      await sock.sendMessage(chatJid, { text: "Input hex tidak valid (panjang harus genap dan karakter 0-9 / a-f)." });
      return true;
    }
    output = Buffer.from(hex, "hex").toString("utf8");
  } else if (cmd === "binenc") {
    output = Array.from(Buffer.from(input, "utf8"))
      .map((byte) => byte.toString(2).padStart(8, "0"))
      .join(" ");
  } else if (cmd === "bindec") {
    const tokens = input.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0 || tokens.some((b) => !/^[01]{1,8}$/.test(b))) {
      await sock.sendMessage(chatJid, { text: "Format: .bindec 01001000 01101001" });
      return true;
    }
    output = Buffer.from(tokens.map((b) => parseInt(b, 2))).toString("utf8");
  } else if (cmd === "urlenc") {
    output = encodeURIComponent(input);
  } else if (cmd === "urldec") {
    try {
      output = decodeURIComponent(input);
    } catch {
      await sock.sendMessage(chatJid, { text: "String URL-encoded tidak valid." });
      return true;
    }
  } else if (cmd === "upper") {
    output = input.toUpperCase();
  } else if (cmd === "lower") {
    output = input.toLowerCase();
  } else if (cmd === "titlecase") {
    output = toTitleCase(input);
  } else if (cmd === "sponge") {
    output = toSpongeBobCase(input);
  } else if (cmd === "vaporwave") {
    output = toFullwidth(input);
  } else if (cmd === "upsidedown") {
    output = toUpsideDown(input);
  } else if (cmd === "slug") {
    output = toSlug(input) || "-";
  }

  await sock.sendMessage(chatJid, { text: output });
  return true;
}

module.exports = {
  TEXT_CIPHER_COMMANDS,
  atbashTransform,
  caesarShift,
  handleTextCipherCommand,
  toFullwidth,
  toSlug,
  toSpongeBobCase,
  toTitleCase,
  toUpsideDown,
};
