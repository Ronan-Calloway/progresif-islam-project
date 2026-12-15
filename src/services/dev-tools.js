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
const dns = require("dns");
const net = require("net");
const { isPrivateOrLocalHostname } = require("./info-tools.js");

const MORSE_MAP = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.",
  H: "....", I: "..", J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.",
  O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-",
  V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..",
  0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-",
  5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.",
};
const MORSE_REVERSE = Object.fromEntries(Object.entries(MORSE_MAP).map(([k, v]) => [v, k]));

const LENGTH_TO_M = {
  mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, inch: 0.0254, ft: 0.3048, mi: 1609.344,
};
const WEIGHT_TO_G = {
  mg: 0.001, g: 1, gram: 1, kg: 1000, ton: 1_000_000, oz: 28.349523125, lb: 453.59237, lbs: 453.59237,
};
const DATA_TO_B = {
  b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4,
};
const TIME_TO_S = {
  s: 1, sec: 1, detik: 1, m: 60, min: 60, menit: 60, h: 3600, j: 3600, jam: 3600, d: 86400, hari: 86400,
};

function evaluateMathExpression(rawExpr) {
  const input = String(rawExpr || "")
    .replaceAll("×", "*")
    .replaceAll("÷", "/")
    .replaceAll(",", ".")
    .trim();
  if (!input || input.length > 200) {
    throw new Error("Ekspresi kosong atau terlalu panjang.");
  }

  let pos = 0;
  const skipWs = () => {
    while (pos < input.length && /\s/.test(input[pos])) pos += 1;
  };

  function parsePrimary() {
    skipWs();
    if (input[pos] === "(") {
      pos += 1;
      const val = parseAddSub();
      skipWs();
      if (input[pos] !== ")") throw new Error("Tanda kurung tidak seimbang.");
      pos += 1;
      return val;
    }

    const fnMatch = input.slice(pos).match(/^(sqrt|sin|cos|tan|log|ln|abs|floor|ceil|round)\s*\(/i);
    if (fnMatch) {
      const fn = fnMatch[1].toLowerCase();
      pos += fnMatch[0].length;
      const arg = parseAddSub();
      skipWs();
      if (input[pos] !== ")") throw new Error(`Kurung tutup hilang pada ${fn}().`);
      pos += 1;
      if (fn === "sqrt") return Math.sqrt(arg);
      if (fn === "sin") return Math.sin(arg);
      if (fn === "cos") return Math.cos(arg);
      if (fn === "tan") return Math.tan(arg);
      if (fn === "log") return Math.log10(arg);
      if (fn === "ln") return Math.log(arg);
      if (fn === "abs") return Math.abs(arg);
      if (fn === "floor") return Math.floor(arg);
      if (fn === "ceil") return Math.ceil(arg);
      return Math.round(arg);
    }

    const constMatch = input.slice(pos).match(/^(pi|e)\b/i);
    if (constMatch) {
      pos += constMatch[0].length;
      return constMatch[1].toLowerCase() === "pi" ? Math.PI : Math.E;
    }

    const numMatch = input.slice(pos).match(/^\d+(?:\.\d+)?/);
    if (!numMatch) throw new Error("Ekspresi matematika tidak valid.");
    pos += numMatch[0].length;
    return Number(numMatch[0]);
  }

  function parseUnary() {
    skipWs();
    if (input[pos] === "-") {
      pos += 1;
      return -parseUnary();
    }
    if (input[pos] === "+") {
      pos += 1;
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePower() {
    const base = parseUnary();
    skipWs();
    if (input[pos] === "^") {
      pos += 1;
      return base ** parsePower();
    }
    return base;
  }

  function parseMulDiv() {
    let left = parsePower();
    while (true) {
      skipWs();
      const op = input[pos];
      if (op !== "*" && op !== "/" && op !== "%") break;
      pos += 1;
      const right = parsePower();
      if ((op === "/" || op === "%") && right === 0) throw new Error("Pembagian dengan nol tidak diizinkan.");
      left = op === "*" ? left * right : op === "/" ? left / right : left % right;
    }
    return left;
  }

  function parseAddSub() {
    let left = parseMulDiv();
    while (true) {
      skipWs();
      const op = input[pos];
      if (op !== "+" && op !== "-") break;
      pos += 1;
      const right = parseMulDiv();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  const result = parseAddSub();
  skipWs();
  if (pos < input.length) throw new Error(`Karakter tidak dikenal di dekat "${input.slice(pos)}".`);
  if (!Number.isFinite(result)) throw new Error("Hasil tidak terdefinisi.");
  return Number(result.toPrecision(12));
}

function convertUnit(value, rawFrom, rawTo) {
  const num = Number(String(value).replace(",", "."));
  if (!Number.isFinite(num)) throw new Error("Nilai harus berupa angka.");
  const from = String(rawFrom || "").toLowerCase();
  const to = String(rawTo || "").toLowerCase();

  const tempMap = { c: "c", celcius: "c", celsius: "c", f: "f", fahrenheit: "f", k: "k", kelvin: "k" };
  if (tempMap[from] && tempMap[to]) {
    const fKey = tempMap[from];
    const tKey = tempMap[to];
    const celsius = fKey === "c" ? num : fKey === "f" ? ((num - 32) * 5) / 9 : num - 273.15;
    const out = tKey === "c" ? celsius : tKey === "f" ? (celsius * 9) / 5 + 32 : celsius + 273.15;
    return Number(out.toFixed(4));
  }

  for (const table of [LENGTH_TO_M, WEIGHT_TO_G, DATA_TO_B, TIME_TO_S]) {
    if (table[from] && table[to]) {
      return Number(((num * table[from]) / table[to]).toPrecision(8));
    }
  }

  throw new Error(`Konversi ${rawFrom} → ${rawTo} tidak didukung.`);
}

function transformAlphabet(text, targetAlpha) {
  const normal = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  return [...String(text || "")]
    .map((ch) => {
      const idx = normal.indexOf(ch);
      return idx >= 0 ? Array.from(targetAlpha)[idx] : ch;
    })
    .join("");
}

function toFancyVariants(text) {
  const bold = "𝗔𝗕𝗖𝗗𝗘𝗙𝗚𝗛𝗜𝗝𝗞𝗟𝗠𝗡𝗢𝗣𝗤𝗥𝗦𝗧𝗨𝗩𝗪𝗫𝗬𝗭𝗮𝗯𝗰𝗱𝗲𝗳𝗴𝗵𝗶𝗷𝗸𝗹𝗺𝗻𝗼𝗽𝗾𝗿𝘀𝘁𝘂𝘃𝘄𝘅𝘆𝘇";
  const italic = "𝐴𝐵𝐶𝐷𝐸𝐹𝐺𝐻𝐼𝐽𝐾𝐿𝑀𝑁𝑂𝑃𝑄𝑅𝑆𝑇𝑈𝑉𝑊𝑋𝑌𝑍𝑎𝑏𝑐𝑑𝑒𝑓𝑔ℎ𝑖𝑗𝑘𝑙𝑚𝑛𝑜𝑝𝑞𝑟𝑠𝑡𝑢𝑣𝑤𝑥𝑦𝑧";
  const mono = "𝙰𝙱𝙲𝙳𝙴𝙵𝙶𝙷𝙸𝙹𝙺𝙻𝙼𝙽𝙾𝙿𝚀𝚁𝚂𝚃𝚄𝚅𝚆𝚇𝚈𝚉𝚊𝚋𝚌𝚍𝚎𝚏𝚐𝚑𝚒𝚓𝚔𝚕𝚖𝚗𝚘𝚙𝚚𝚛𝚜𝚝𝚞𝚟𝚠𝚡𝚢𝚣";
  const script = "𝓐𝓑𝓒𝓓𝓔𝓕𝓖𝓗𝓘𝓙𝓚𝓛𝓜𝓝𝓞𝓟𝓠𝓡𝓢𝓣𝓤𝓥𝓦𝓧𝓨𝓩𝓪𝓫𝓬𝓭𝓮𝓯𝓰𝓱𝓲𝓳𝓴𝓵𝓶𝓷𝓸𝓹𝓺𝓻𝓼𝓽𝓾𝓿𝔀𝔁𝔂𝔃";
  return [
    `• *Bold:* ${transformAlphabet(text, bold)}`,
    `• *Italic:* ${transformAlphabet(text, italic)}`,
    `• *Mono:* ${transformAlphabet(text, mono)}`,
    `• *Script:* ${transformAlphabet(text, script)}`,
  ].join("\n");
}

function toAlayText(text) {
  const leet = { a: "4", e: "3", i: "1", o: "0", s: "5", g: "9" };
  let toggle = true;
  return [...String(text || "")]
    .map((ch) => {
      const lower = ch.toLowerCase();
      if (leet[lower] && toggle) {
        toggle = !toggle;
        return leet[lower];
      }
      if (/[a-z]/i.test(ch)) {
        const out = toggle ? lower.toUpperCase() : lower;
        toggle = !toggle;
        return out;
      }
      return ch;
    })
    .join("");
}

function convertMorseAuto(input) {
  const trimmed = String(input || "").trim();
  const looksLikeMorse = /^[.\-\s/]+$/.test(trimmed) && /[.\-]/.test(trimmed);
  if (looksLikeMorse) {
    const decoded = trimmed
      .split(/\s*\/\s*|\s{3,}/)
      .map((word) =>
        word
          .trim()
          .split(/\s+/)
          .map((code) => MORSE_REVERSE[code] || "?")
          .join("")
      )
      .join(" ");
    return { mode: "decode", output: decoded };
  }

  const encoded = trimmed
    .toUpperCase()
    .split(/\s+/)
    .map((word) =>
      [...word]
        .map((ch) => MORSE_MAP[ch])
        .filter(Boolean)
        .join(" ")
    )
    .filter(Boolean)
    .join(" / ");
  return { mode: "encode", output: encoded };
}

function countTextStats(text) {
  const raw = String(text || "");
  const charsWithSpaces = raw.length;
  const charsWithoutSpaces = raw.replace(/\s/g, "").length;
  const words = raw.trim() ? raw.trim().split(/\s+/).length : 0;
  const lines = raw ? raw.split(/\r?\n/).length : 0;
  return { charsWithSpaces, charsWithoutSpaces, words, lines };
}

function generatePassword(lengthArg) {
  const parsed = Number(lengthArg || 14);
  const length = Number.isInteger(parsed) ? Math.min(64, Math.max(6, parsed)) : 14;
  const charset = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*-_";
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += charset[crypto.randomInt(0, charset.length)];
  }
  return out;
}

function computeHashes(algoArg, payload) {
  const supported = ["md5", "sha1", "sha256", "sha512"];
  const algo = String(algoArg || "").toLowerCase();
  if (supported.includes(algo)) {
    return [{ algo: algo.toUpperCase(), digest: crypto.createHash(algo).update(payload).digest("hex") }];
  }
  return [
    { algo: "MD5", digest: crypto.createHash("md5").update(payload).digest("hex") },
    { algo: "SHA256", digest: crypto.createHash("sha256").update(payload).digest("hex") },
  ];
}

async function shortenUrl(rawUrl, fetchImpl = globalThis.fetch) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    throw new Error("URL tidak valid. Sertakan http:// atau https://");
  }
  if (!["http:", "https:"].includes(parsed.protocol) || isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error("URL lokal atau protokol tidak didukung.");
  }
  const apiUrl = `https://tinyurl.com/api-create.php?url=${encodeURIComponent(parsed.href)}`;
  const res = await fetchImpl(apiUrl, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`TinyURL HTTP ${res.status}`);
  const shortLink = (await res.text()).trim();
  if (!shortLink.startsWith("http")) throw new Error("Gagal membuat shortlink.");
  return shortLink;
}

async function lookupDnsRecords(rawDomain, resolver = dns.promises) {
  const domain = String(rawDomain || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .split("/")[0]
    .toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) || isPrivateOrLocalHostname(domain)) {
    throw new Error("Nama domain tidak valid.");
  }
  const [a, aaaa, mx, txt, ns] = await Promise.allSettled([
    resolver.resolve4(domain),
    resolver.resolve6(domain),
    resolver.resolveMx(domain),
    resolver.resolveTxt(domain),
    resolver.resolveNs(domain),
  ]);
  return {
    domain,
    a: a.status === "fulfilled" ? a.value : [],
    aaaa: aaaa.status === "fulfilled" ? aaaa.value : [],
    mx: mx.status === "fulfilled" ? mx.value.map((m) => `${m.priority} ${m.exchange}`) : [],
    txt: txt.status === "fulfilled" ? txt.value.map((t) => t.join("")).slice(0, 3) : [],
    ns: ns.status === "fulfilled" ? ns.value : [],
  };
}

async function lookupIpOrHostInfo(rawTarget, fetchImpl = globalThis.fetch, dnsLookup = dns.promises.lookup) {
  const clean = String(rawTarget || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .split("/")[0];
  if (!clean) throw new Error("Masukkan IP atau domain.");
  if (isPrivateOrLocalHostname(clean)) throw new Error("Alamat IP/host privat atau lokal diblokir.");

  let ip = clean;
  if (net.isIP(clean) === 0) {
    const resolved = await dnsLookup(clean);
    ip = resolved.address;
    if (isPrivateOrLocalHostname(ip)) throw new Error("Domain mengarah ke alamat lokal.");
  }

  const res = await fetchImpl(`https://ipwho.is/${encodeURIComponent(ip)}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`IP lookup HTTP ${res.status}`);
  const data = await res.json();
  if (data.success === false) throw new Error(data.message || "IP tidak ditemukan.");
  return data;
}

module.exports = {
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
};
