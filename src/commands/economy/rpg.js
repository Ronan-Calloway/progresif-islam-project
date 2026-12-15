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
const store = require("../../core/store.js");
const { numberFromJid, parseModerationTarget } = require("../../core/whatsapp.js");

const ECONOMY_COMMANDS = new Set([
  "daily",
  "weekly",
  "kerja",
  "mancing",
  "nambang",
  "berburu",
  "saldo",
  "transfer",
  "nabung",
  "tarik",
  "shop",
  "beli",
  "tas",
  "slot",
  "gacha",
  "topkaya",
]);

const SHOP_ITEMS = {
  pancingan: { name: "Pancingan Bambu", price: 350, desc: "Bonus hasil .mancing" },
  beliung: { name: "Beliung Besi", price: 500, desc: "Bonus hasil .nambang" },
  busur: { name: "Busur Pemburu", price: 650, desc: "Bonus hasil .berburu" },
  kopi: { name: "Kopi Tubruk", price: 120, desc: "Item koleksi penambah semangat" },
  jimat: { name: "Jimat Keberuntungan", price: 900, desc: "Peluang tambahan saat .gacha" },
};

const WORK_JOBS = [
  "merakit server Linux",
  "menulis dokumentasi open-source",
  "memperbaiki bug bot",
  "mengirim paket kopi",
  "mengajar kelas malam",
  "mendesain poster komunitas",
];

function formatCoins(amount) {
  return `${Number(amount || 0).toLocaleString("id-ID")} koin`;
}

function checkCooldown(profile, key, durationMs) {
  const until = Number(profile.cooldowns?.[key] || 0);
  const left = until - Date.now();
  return left > 0 ? left : 0;
}

function setCooldown(profile, key, durationMs) {
  if (!profile.cooldowns) profile.cooldowns = {};
  profile.cooldowns[key] = Date.now() + durationMs;
}

function formatLeftMs(ms) {
  if (ms >= 3_600_000) return `${Math.ceil(ms / 3_600_000)} jam`;
  if (ms >= 60_000) return `${Math.ceil(ms / 60_000)} menit`;
  return `${Math.ceil(ms / 1000)} detik`;
}

async function handleEconomyCommand(sock, chatJid, senderJid, text, message) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!ECONOMY_COMMANDS.has(cmd)) return false;

  const num = numberFromJid(senderJid || chatJid);
  if (!num) return true;

  if (cmd === "shop") {
    const lines = Object.entries(SHOP_ITEMS).map(
      ([id, item]) => `• *.beli ${id}* (${item.name}) — *${formatCoins(item.price)}*\n   _${item.desc}_`
    );
    await sock.sendMessage(chatJid, { text: `🏪 *Toko RPG Komunitas*\n\n${lines.join("\n")}` });
    return true;
  }

  if (cmd === "topkaya") {
    const top = store.listTopEconomy(10);
    if (top.length === 0) {
      await sock.sendMessage(chatJid, { text: "Belum ada data kekayaan anggota." });
      return true;
    }
    const lines = top.map((row, idx) => `${idx + 1}. @${row.number} — *${formatCoins(row.total)}*`);
    await sock.sendMessage(chatJid, {
      text: `🏆 *Peringkat Sultan Komunitas*\n\n${lines.join("\n")}`,
      mentions: top.map((r) => `${r.number}@s.whatsapp.net`),
    });
    return true;
  }

  const profile = store.getEconomyProfile(num);

  if (cmd === "saldo") {
    await sock.sendMessage(chatJid, {
      text:
        `💳 *Dompet @${num}*\n` +
        `• Tunai: *${formatCoins(profile.wallet)}*\n` +
        `• Bank: *${formatCoins(profile.bank)}*\n` +
        `• Total: *${formatCoins(profile.wallet + profile.bank)}*`,
      mentions: senderJid ? [senderJid] : [],
    });
    return true;
  }

  if (cmd === "tas") {
    const owned = Object.entries(profile.items || {}).filter(([, qty]) => qty > 0);
    if (owned.length === 0) {
      await sock.sendMessage(chatJid, { text: "🎒 Tas kamu masih kosong. Cek barang di *.shop*." });
      return true;
    }
    const lines = owned.map(([id, qty]) => `• ${SHOP_ITEMS[id]?.name || id} ×${qty}`);
    await sock.sendMessage(chatJid, { text: `🎒 *Isi Tas @${num}*\n${lines.join("\n")}`, mentions: senderJid ? [senderJid] : [] });
    return true;
  }

  if (cmd === "daily" || cmd === "weekly") {
    const duration = cmd === "daily" ? 24 * 3_600_000 : 7 * 24 * 3_600_000;
    const left = checkCooldown(profile, cmd, duration);
    if (left > 0) {
      await sock.sendMessage(chatJid, { text: `⏳ Klaim .${cmd} tersedia lagi dalam *${formatLeftMs(left)}*.` });
      return true;
    }
    const reward = cmd === "daily" ? 500 : 2500;
    profile.wallet += reward;
    setCooldown(profile, cmd, duration);
    store.saveEconomyProfile(num, profile);
    await sock.sendMessage(chatJid, {
      text: `🎁 Klaim *.${cmd}* berhasil! Kamu mendapat *${formatCoins(reward)}*. Saldo tunai: *${formatCoins(profile.wallet)}*.`,
    });
    return true;
  }

  if (cmd === "kerja") {
    const left = checkCooldown(profile, "kerja", 120_000);
    if (left > 0) {
      await sock.sendMessage(chatJid, { text: `⏳ Istirahat dulu! Bisa .kerja lagi dalam *${formatLeftMs(left)}*.` });
      return true;
    }
    const earned = crypto.randomInt(120, 320);
    const job = WORK_JOBS[crypto.randomInt(0, WORK_JOBS.length)];
    profile.wallet += earned;
    setCooldown(profile, "kerja", 120_000);
    store.saveEconomyProfile(num, profile);
    await sock.sendMessage(chatJid, { text: `💼 Kamu selesai ${job} dan mendapat *${formatCoins(earned)}*!` });
    return true;
  }

  if (cmd === "mancing" || cmd === "nambang" || cmd === "berburu") {
    const left = checkCooldown(profile, cmd, 60_000);
    if (left > 0) {
      await sock.sendMessage(chatJid, { text: `⏳ Tunggu *${formatLeftMs(left)}* sebelum .${cmd} lagi.` });
      return true;
    }
    const bonusItem = cmd === "mancing" ? "pancingan" : cmd === "nambang" ? "beliung" : "busur";
    const hasTool = (profile.items?.[bonusItem] || 0) > 0;
    const base = cmd === "mancing" ? crypto.randomInt(80, 240) : cmd === "nambang" ? crypto.randomInt(100, 290) : crypto.randomInt(110, 340);
    const earned = hasTool ? Math.round(base * 1.4) : base;
    profile.wallet += earned;
    setCooldown(profile, cmd, 60_000);
    store.saveEconomyProfile(num, profile);
    const label = cmd === "mancing" ? "🎣 Hasil memancing" : cmd === "nambang" ? "⛏️ Hasil menambang" : "🏹 Hasil berburu";
    await sock.sendMessage(chatJid, {
      text: `${label}: *${formatCoins(earned)}*${hasTool ? ` (bonus ${SHOP_ITEMS[bonusItem].name}!)` : ""}`,
    });
    return true;
  }

  if (cmd === "nabung" || cmd === "tarik") {
    const amount = /^all|semua$/i.test(arg)
      ? (cmd === "nabung" ? profile.wallet : profile.bank)
      : Math.floor(Number(arg));
    if (!Number.isFinite(amount) || amount <= 0) {
      await sock.sendMessage(chatJid, { text: `Format: .${cmd} <jumlah|semua>` });
      return true;
    }
    if (cmd === "nabung") {
      if (profile.wallet < amount) {
        await sock.sendMessage(chatJid, { text: "Saldo tunai tidak cukup." });
        return true;
      }
      profile.wallet -= amount;
      profile.bank += amount;
      store.saveEconomyProfile(num, profile);
      await sock.sendMessage(chatJid, { text: `🏦 Berhasil menabung *${formatCoins(amount)}*. Saldo bank: *${formatCoins(profile.bank)}*.` });
      return true;
    }
    if (profile.bank < amount) {
      await sock.sendMessage(chatJid, { text: "Saldo bank tidak cukup." });
      return true;
    }
    profile.bank -= amount;
    profile.wallet += amount;
    store.saveEconomyProfile(num, profile);
    await sock.sendMessage(chatJid, { text: `💵 Berhasil menarik *${formatCoins(amount)}*. Tunai sekarang: *${formatCoins(profile.wallet)}*.` });
    return true;
  }

  if (cmd === "transfer") {
    const targetJid = parseModerationTarget(arg, message);
    const nums = arg.replace(/@\d{5,20}/g, "").match(/\b\d+\b/);
    const amount = nums ? Math.floor(Number(nums[0])) : 0;
    const targetNum = numberFromJid(targetJid);
    if (!targetJid || !targetNum || amount <= 0) {
      await sock.sendMessage(chatJid, { text: "Format: .transfer @target <jumlah>" });
      return true;
    }
    if (targetNum === num) {
      await sock.sendMessage(chatJid, { text: "Tidak bisa transfer ke diri sendiri." });
      return true;
    }
    if (profile.wallet < amount) {
      await sock.sendMessage(chatJid, { text: "Saldo tunai tidak cukup." });
      return true;
    }
    const targetProfile = store.getEconomyProfile(targetNum);
    profile.wallet -= amount;
    targetProfile.wallet += amount;
    store.saveEconomyProfile(num, profile);
    store.saveEconomyProfile(targetNum, targetProfile);
    await sock.sendMessage(chatJid, {
      text: `💸 Transfer *${formatCoins(amount)}* ke @${targetNum} berhasil!`,
      mentions: [targetJid],
    });
    return true;
  }

  if (cmd === "beli") {
    const itemId = arg.toLowerCase();
    const item = SHOP_ITEMS[itemId];
    if (!item) {
      await sock.sendMessage(chatJid, { text: "Barang tidak ditemukan. Lihat daftar di *.shop*." });
      return true;
    }
    if (profile.wallet < item.price) {
      await sock.sendMessage(chatJid, { text: `Saldo tunai kurang! Harga ${item.name} adalah *${formatCoins(item.price)}*.` });
      return true;
    }
    profile.wallet -= item.price;
    if (!profile.items) profile.items = {};
    profile.items[itemId] = (profile.items[itemId] || 0) + 1;
    store.saveEconomyProfile(num, profile);
    await sock.sendMessage(chatJid, { text: `✅ Berhasil membeli *${item.name}* seharga *${formatCoins(item.price)}*.` });
    return true;
  }

  if (cmd === "slot" || cmd === "gacha") {
    const bet = Math.floor(Number(arg || 100));
    if (!Number.isFinite(bet) || bet < 20 || bet > 10_000) {
      await sock.sendMessage(chatJid, { text: `Format: .${cmd} <taruhan 20-10000>` });
      return true;
    }
    if (profile.wallet < bet) {
      await sock.sendMessage(chatJid, { text: "Saldo tunai tidak cukup untuk taruhan ini." });
      return true;
    }
    const symbols = ["🍒", "🍋", "🔔", "💎", "7️⃣"];
    const spin = () => symbols[crypto.randomInt(0, symbols.length)];
    const a = spin();
    let b = spin();
    const c = spin();
    if (cmd === "gacha" && (profile.items?.jimat || 0) > 0 && a !== b && crypto.randomInt(0, 4) === 0) {
      b = a;
    }

    profile.wallet -= bet;
    let multiplier = 0;
    if (a === b && b === c) multiplier = a === "7️⃣" ? 8 : 4;
    else if (a === b || b === c || a === c) multiplier = 1.8;

    const payout = Math.round(bet * multiplier);
    profile.wallet += payout;
    store.saveEconomyProfile(num, profile);

    await sock.sendMessage(chatJid, {
      text:
        `🎰 *[ ${a} | ${b} | ${c} ]*\n` +
        (payout > 0
          ? `🎉 Menang! Kamu dapat *${formatCoins(payout)}*. Saldo: *${formatCoins(profile.wallet)}*.`
          : `💨 Zonk! Taruhan *${formatCoins(bet)}* hangus. Saldo: *${formatCoins(profile.wallet)}*.`),
    });
    return true;
  }

  return false;
}

module.exports = {
  ECONOMY_COMMANDS,
  SHOP_ITEMS,
  handleEconomyCommand,
};
