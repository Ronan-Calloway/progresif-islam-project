/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const SCIENCE_MATH_COMMANDS = new Set([
  "romawi",
  "prima",
  "faktorial",
  "fpb",
  "kpk",
  "statistik",
  "bmi",
  "umur",
  "countdown",
  "zodiak",
  "weton",
  "timezone",
]);

function intToRoman(num) {
  if (!Number.isInteger(num) || num < 1 || num > 3999) {
    throw new Error("Angka Romawi mendukung bilangan bulat 1 sampai 3999.");
  }
  const table = [
    [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"],
    [100, "C"], [90, "XC"], [50, "L"], [40, "XL"],
    [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let rem = num;
  let out = "";
  for (const [val, sym] of table) {
    while (rem >= val) {
      out += sym;
      rem -= val;
    }
  }
  return out;
}

function romanToInt(str) {
  const clean = String(str || "").trim().toUpperCase();
  const map = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  if (!/^[IVXLCDM]+$/.test(clean)) throw new Error("Format huruf Romawi tidak valid.");
  let total = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const cur = map[clean[i]];
    const next = map[clean[i + 1]] || 0;
    total += cur < next ? -cur : cur;
  }
  if (intToRoman(total) !== clean) throw new Error("Urutan huruf Romawi tidak baku.");
  return total;
}

function isPrime(n) {
  if (!Number.isInteger(n) || n < 2) return false;
  if (n === 2 || n === 3) return true;
  if (n % 2 === 0 || n % 3 === 0) return false;
  for (let i = 5; i * i <= n; i += 6) {
    if (n % i === 0 || n % (i + 2) === 0) return false;
  }
  return true;
}

function gcd(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    [x, y] = [y, x % y];
  }
  return x;
}

function computeStats(nums) {
  const sorted = [...nums].sort((a, b) => a - b);
  const sum = nums.reduce((acc, v) => acc + v, 0);
  const mean = sum / nums.length;
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const counts = new Map();
  let maxFreq = 0;
  for (const n of nums) {
    const f = (counts.get(n) || 0) + 1;
    counts.set(n, f);
    if (f > maxFreq) maxFreq = f;
  }
  const modes = maxFreq > 1 ? [...counts.entries()].filter(([, f]) => f === maxFreq).map(([v]) => v) : [];
  return { count: nums.length, sum, mean, median, modes, min: sorted[0], max: sorted.at(-1) };
}

function getZodiac(day, month) {
  const ranges = [
    [1, 19, "Capricorn ♑"], [2, 18, "Aquarius ♒"], [3, 20, "Pisces ♓"],
    [4, 19, "Aries ♈"], [5, 20, "Taurus ♉"], [6, 20, "Gemini ♊"],
    [7, 22, "Cancer ♋"], [8, 22, "Leo ♌"], [9, 22, "Virgo ♍"],
    [10, 22, "Libra ♎"], [11, 21, "Scorpio ♏"], [12, 21, "Sagitarius ♐"],
    [12, 31, "Capricorn ♑"],
  ];
  for (const [m, d, name] of ranges) {
    if (month === m && day <= d) return name;
    if (month === m && day > d) {
      const idx = ranges.findIndex(([rm]) => rm === m);
      return ranges[idx + 1]?.[2] || "Capricorn ♑";
    }
  }
  return null;
}

function computeWeton(isoDate) {
  const parts = String(isoDate || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!parts) throw new Error("Format tanggal: YYYY-MM-DD (contoh: .weton 1999-08-17)");
  const utc = Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  const dt = new Date(utc);
  if (Number.isNaN(dt.getTime())) throw new Error("Tanggal tidak valid.");
  // Referensi 1970-01-01 adalah Kamis Wage
  const daysSinceEpoch = Math.floor(utc / 86_400_000);
  const days = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const dayNeptu = [5, 4, 3, 7, 8, 6, 9];
  const pasaran = ["Legi", "Pahing", "Pon", "Wage", "Kliwon"];
  const pasaranNeptu = [5, 9, 7, 4, 8];
  const dayIdx = dt.getUTCDay();
  const pasIdx = (((daysSinceEpoch + 3) % 5) + 5) % 5; // 1970-01-01 -> idx 3 (Wage)
  return {
    day: days[dayIdx],
    pasaran: pasaran[pasIdx],
    neptu: dayNeptu[dayIdx] + pasaranNeptu[pasIdx],
  };
}

async function handleScienceMathCommand(sock, chatJid, text) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!SCIENCE_MATH_COMMANDS.has(cmd)) return false;

  if (cmd === "romawi") {
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Contoh: .romawi 2026 atau .romawi MMXXVI" });
      return true;
    }
    try {
      const res = /^\d+$/.test(arg) ? intToRoman(Number(arg)) : romanToInt(arg);
      await sock.sendMessage(chatJid, { text: `🏛️ *${arg.toUpperCase()}* = *${res}*` });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: err.message });
    }
    return true;
  }

  if (cmd === "prima") {
    const n = Number(arg);
    if (!Number.isInteger(n) || n < 0 || n > 1e12) {
      await sock.sendMessage(chatJid, { text: "Format: .prima <bilangan bulat positif>" });
      return true;
    }
    await sock.sendMessage(chatJid, {
      text: isPrime(n) ? `✅ *${n}* adalah bilangan prima.` : `❌ *${n}* bukan bilangan prima.`,
    });
    return true;
  }

  if (cmd === "faktorial") {
    const n = Number(arg);
    if (!Number.isInteger(n) || n < 0 || n > 100) {
      await sock.sendMessage(chatJid, { text: "Format: .faktorial <bilangan bulat 0-100>" });
      return true;
    }
    let res = 1n;
    for (let i = 2n; i <= BigInt(n); i += 1n) res *= i;
    await sock.sendMessage(chatJid, { text: `🧮 *${n}!* = ${res.toString()}` });
    return true;
  }

  if (cmd === "fpb" || cmd === "kpk") {
    const nums = arg.split(/\s+/).map(Number).filter((v) => Number.isInteger(v) && v > 0);
    if (nums.length < 2) {
      await sock.sendMessage(chatJid, { text: `Format: .${cmd} <angka1> <angka2>` });
      return true;
    }
    const fpb = nums.reduce((acc, v) => gcd(acc, v));
    const kpk = nums.reduce((acc, v) => (acc * v) / gcd(acc, v));
    await sock.sendMessage(chatJid, {
      text: `📐 Dari (${nums.join(", ")}):\n• FPB = *${fpb}*\n• KPK = *${kpk}*`,
    });
    return true;
  }

  if (cmd === "statistik") {
    const nums = arg.split(/[\s,]+/).filter(Boolean).map(Number);
    if (nums.length === 0 || nums.some((v) => !Number.isFinite(v))) {
      await sock.sendMessage(chatJid, { text: "Format: .statistik <daftar angka> (contoh: .statistik 10 20 20 30)" });
      return true;
    }
    const st = computeStats(nums);
    await sock.sendMessage(chatJid, {
      text:
        `📊 *Statistik (${st.count} data)*\n` +
        `• Jumlah: *${st.sum}*\n` +
        `• Rata-rata (Mean): *${Number(st.mean.toFixed(4))}*\n` +
        `• Median: *${st.median}*\n` +
        `• Modus: *${st.modes.length ? st.modes.join(", ") : "Tidak ada"}*\n` +
        `• Min / Maks: *${st.min}* / *${st.max}*`,
    });
    return true;
  }

  if (cmd === "bmi") {
    const parts = arg.split(/\s+/).map(Number);
    const weight = parts[0];
    const heightCm = parts[1];
    if (!Number.isFinite(weight) || !Number.isFinite(heightCm) || weight <= 0 || heightCm <= 30) {
      await sock.sendMessage(chatJid, { text: "Format: .bmi <berat_kg> <tinggi_cm> (contoh: .bmi 65 170)" });
      return true;
    }
    const bmi = weight / ((heightCm / 100) ** 2);
    const cat = bmi < 18.5 ? "Kurus" : bmi < 25 ? "Ideal / Normal" : bmi < 30 ? "Berat Berlebih" : "Obesitas";
    await sock.sendMessage(chatJid, {
      text: `⚖️ *Indeks Massa Tubuh (BMI)*\n• Berat: ${weight} kg | Tinggi: ${heightCm} cm\n• BMI: *${bmi.toFixed(1)}* (${cat})`,
    });
    return true;
  }

  if (cmd === "umur") {
    const birth = new Date(arg);
    if (!arg || Number.isNaN(birth.getTime())) {
      await sock.sendMessage(chatJid, { text: "Format: .umur <YYYY-MM-DD> (contoh: .umur 2002-05-14)" });
      return true;
    }
    const now = new Date();
    if (birth > now) {
      await sock.sendMessage(chatJid, { text: "Tanggal lahir tidak boleh di masa depan." });
      return true;
    }
    let years = now.getFullYear() - birth.getFullYear();
    let months = now.getMonth() - birth.getMonth();
    let days = now.getDate() - birth.getDate();
    if (days < 0) {
      months -= 1;
      days += new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    }
    if (months < 0) {
      years -= 1;
      months += 12;
    }
    await sock.sendMessage(chatJid, { text: `🎂 Umur kamu: *${years} tahun, ${months} bulan, ${days} hari*.` });
    return true;
  }

  if (cmd === "countdown") {
    const [dateToken, ...labelParts] = arg.split(/\s+/).filter(Boolean);
    const target = new Date(dateToken || "");
    if (!dateToken || Number.isNaN(target.getTime())) {
      await sock.sendMessage(chatJid, { text: "Format: .countdown <YYYY-MM-DD> [nama acara]" });
      return true;
    }
    const diffDays = Math.ceil((target.getTime() - Date.now()) / 86_400_000);
    const title = labelParts.join(" ") || dateToken;
    const status =
      diffDays > 0
        ? `⏳ *${diffDays} hari* lagi menuju *${title}*.`
        : diffDays === 0
        ? `🎉 Hari ini adalah *${title}*!`
        : `📅 *${title}* sudah berlalu *${Math.abs(diffDays)} hari* yang lalu.`;
    await sock.sendMessage(chatJid, { text: status });
    return true;
  }

  if (cmd === "zodiak") {
    const parts = arg.split(/[\s/-]+/).map(Number);
    const day = parts[0];
    const month = parts[1];
    if (!Number.isInteger(day) || !Number.isInteger(month) || day < 1 || day > 31 || month < 1 || month > 12) {
      await sock.sendMessage(chatJid, { text: "Format: .zodiak <tanggal> <bulan> (contoh: .zodiak 17 8)" });
      return true;
    }
    const z = getZodiac(day, month);
    await sock.sendMessage(chatJid, { text: z ? `✨ Zodiak (${day}/${month}): *${z}*` : "Tanggal tidak valid." });
    return true;
  }

  if (cmd === "weton") {
    try {
      const w = computeWeton(arg);
      await sock.sendMessage(chatJid, {
        text: `📅 *Weton Jawa (${arg})*\n• Hari & Pasaran: *${w.day} ${w.pasaran}*\n• Neptu: *${w.neptu}*`,
      });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: err.message });
    }
    return true;
  }

  if (cmd === "timezone") {
    const zone = arg || "Asia/Jakarta";
    try {
      const formatted = new Intl.DateTimeFormat("id-ID", {
        timeZone: zone,
        dateStyle: "full",
        timeStyle: "long",
      }).format(new Date());
      await sock.sendMessage(chatJid, { text: `🕒 *Waktu di ${zone}:*\n${formatted}` });
    } catch {
      await sock.sendMessage(chatJid, {
        text: "Zona waktu IANA tidak dikenal. Contoh: `Asia/Jakarta`, `Asia/Makassar`, `Asia/Tokyo`, `Europe/London`, `UTC`.",
      });
    }
    return true;
  }

  return false;
}

module.exports = {
  SCIENCE_MATH_COMMANDS,
  computeStats,
  computeWeton,
  getZodiac,
  handleScienceMathCommand,
  intToRoman,
  isPrime,
  romanToInt,
};
