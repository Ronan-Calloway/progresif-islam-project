/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const cfg = require("../../config.js");
const store = require("../core/store.js");
const {
  extractText,
  isBotSelfChat,
  jidFromNumber,
  privateSenderNumber,
  shouldIgnorePrivateMessage,
} = require("../core/whatsapp.js");
const { handleAboutCommand } = require("../commands/info/about.js");
const { sendMenu } = require("../commands/info/menu.js");
const { handleServerInfoCommand } = require("../commands/info/serverinfo.js");
const { handleImageCommand } = require("../commands/ai/image.js");
const { handleImageToSkinCommand } = require("../commands/ai/image-to-skin.js");
const { handleDeprecatedAiCommand, handleMathAiChat } = require("../commands/ai/mathai.js");
const { handleProviderAiChat } = require("../commands/ai/providers.js");
const { handleMp3Command } = require("../commands/utilities/mp3.js");
const { handleStickerCommand } = require("../commands/utilities/sticker.js");
const { handleTranslateCommand } = require("../commands/utilities/translate.js");
const { handleVerificationStatus } = require("../commands/verification/status.js");
const { handleUserMessage } = require("../commands/verification/session.js");
const { handleOwnerCommand } = require("../commands/owner/index.js");

async function handlePrivateMessage(sock, msg) {
  const remoteJid = msg.key.remoteJid;
  if (shouldIgnorePrivateMessage(sock, remoteJid, msg.key.fromMe)) return;

  const senderNumber = await privateSenderNumber(sock, remoteJid, msg.key.remoteJidAlt);
  const text = extractText(msg);
  if (!text) return;

  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  const isOwner =
    senderNumber === cfg.OWNER_NUMBER || isBotSelfChat(sock, remoteJid, msg.key.fromMe);

  // Simpan JID persis (nomor biasa ATAU LID) yang dipakai owner, supaya semua
  // balasan/notifikasi proaktif ke owner nanti dikirim ke alamat yang benar,
  // apa pun format identifier yang dipakai WhatsApp untuk akun ini.
  if (senderNumber === cfg.OWNER_NUMBER) store.setOwnerJid(remoteJid);

  if (lower === "!about") {
    await handleAboutCommand(sock, remoteJid);
    return;
  }

  if (lower === ".menu") {
    await sendMenu(sock, remoteJid);
    return;
  }

  if (lower === ".serverinfo") {
    await handleServerInfoCommand(sock, remoteJid);
    return;
  }

  if (/^\.mp3(?:\s|$)/i.test(trimmed)) {
    await handleMp3Command(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.sticker(?:\s|$)/i.test(trimmed)) {
    await handleStickerCommand(sock, remoteJid, msg);
    return;
  }

  if (/^\.translate(?:\s|$)/i.test(trimmed)) {
    await handleTranslateCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.image(?:\s|$)/i.test(trimmed)) {
    await handleImageCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.imagetoskin(?:\s|$)/i.test(trimmed)) {
    await handleImageToSkinCommand(sock, remoteJid, jidFromNumber(senderNumber), msg, { isOwner });
    return;
  }

  if (/^\.verifstatus(?:\s|$)/i.test(trimmed)) {
    await handleVerificationStatus(sock, remoteJid, senderNumber);
    return;
  }

  if (/^\.ai(?:\s|$)/i.test(trimmed)) {
    await handleDeprecatedAiCommand(sock, remoteJid);
    return;
  }

  if (/^\.(groq|gemini|openrouter|soshumai|cerebras)(?:\s|$)/i.test(trimmed)) {
    await handleProviderAiChat(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.mathai(?:\s|$)/i.test(trimmed)) {
    await handleMathAiChat(sock, remoteJid, jidFromNumber(senderNumber), trimmed, { isOwner });
    return;
  }

  if (isOwner && trimmed.startsWith(".")) {
    const handled = await handleOwnerCommand(sock, trimmed);
    if (handled) return;
  }

  await handleUserMessage(sock, senderNumber, trimmed);
}

module.exports = {
  handlePrivateMessage,
};

