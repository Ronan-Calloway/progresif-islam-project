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
const { jidFromNumber, numberFromJid } = require("../../core/whatsapp.js");

const MENFESS_COMMANDS = new Set(["menfess", "confess", "balasmenfess"]);
const activeMenfessSessions = new Map(); // recipientNum -> senderJid

function normalizePhoneRecipient(rawToken) {
  let digits = String(rawToken || "").replace(/[^\d]/g, "");
  if (digits.startsWith("08")) digits = `62${digits.slice(1)}`;
  if (digits.length < 8 || digits.length > 16) return null;
  return digits;
}

async function handleMenfessCommand(sock, chatJid, senderJid, text) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!MENFESS_COMMANDS.has(cmd)) return false;

  const senderNum = numberFromJid(senderJid || chatJid);

  if (cmd === "balasmenfess") {
    const partnerJid = activeMenfessSessions.get(senderNum);
    if (!partnerJid) {
      await sock.sendMessage(chatJid, { text: "Belum ada pengirim menfess terbaru yang bisa dibalas." });
      return true;
    }
    if (!arg) {
      await sock.sendMessage(chatJid, { text: "Format: .balasmenfess <pesan balasan>" });
      return true;
    }
    if (cfg.DRY_RUN) return true;
    activeMenfessSessions.set(numberFromJid(partnerJid), senderJid || jidFromNumber(senderNum));
    await sock.sendMessage(partnerJid, {
      text: `💌 *Balasan Menfess Masuk:*\n"${arg.slice(0, 1000)}"\n\n_Ketik .balasmenfess <pesan> untuk membalas kembali._`,
    });
    await sock.sendMessage(chatJid, { text: "✅ Balasan menfess terkirim secara anonim." });
    return true;
  }

  const sepIdx = arg.indexOf("|");
  const rawNum = sepIdx >= 0 ? arg.slice(0, sepIdx) : arg.split(/\s+/)[0];
  const body = (sepIdx >= 0 ? arg.slice(sepIdx + 1) : arg.slice(rawNum.length)).trim();
  const targetNum = normalizePhoneRecipient(rawNum);
  if (!targetNum || !body) {
    await sock.sendMessage(chatJid, {
      text: "Format: .menfess <nomor WA> | <pesan rahasia>\nContoh (di DM bot): .menfess 08123456789 | Semangat ya hari ini!",
    });
    return true;
  }
  if (targetNum === senderNum) {
    await sock.sendMessage(chatJid, { text: "Tidak bisa mengirim menfess ke nomor sendiri." });
    return true;
  }
  if (cfg.DRY_RUN) return true;

  const targetJid = jidFromNumber(targetNum);
  activeMenfessSessions.set(targetNum, senderJid || jidFromNumber(senderNum));
  await sock.sendMessage(targetJid, {
    text:
      `💌 *Kamu mendapat pesan rahasia (Menfess)!*\n\n` +
      `"${body.slice(0, 1200)}"\n\n` +
      `_Pengirim dirahasiakan. Balas secara anonim dengan mengetik: .balasmenfess <pesan>_`,
  });
  await sock.sendMessage(chatJid, { text: `✅ Menfess anonim berhasil dikirim ke ${targetNum}.` });
  return true;
}

module.exports = {
  MENFESS_COMMANDS,
  activeMenfessSessions,
  handleMenfessCommand,
  normalizePhoneRecipient,
};
