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
  isBotAdminJid,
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
const { handleProviderAiChat, handleResetAiCommand } = require("../commands/ai/providers.js");
const { handleTldrCommand } = require("../commands/ai/tldr.js");
const {
  handleCompressCommand,
  handleCropCommand,
  handleImg2PdfCommand,
  handleQrCommand,
  handleReadQrCommand,
  handleResizeCommand,
} = require("../commands/utilities/image-tools.js");
const {
  handleCurrencyCommand,
  handleExpandUrlCommand,
  handleWeatherCommand,
} = require("../commands/utilities/info-tools.js");
const { handleSocialMediaDownloadCommand, handlePlayOrYtSearchCommand } = require("../commands/utilities/media.js");
const { handleOcrCommand } = require("../commands/utilities/ocr.js");
const { handleKbbiCommand, handleWikiCommand } = require("../commands/utilities/reference.js");
const { handleQuranCommand, handleSholatCommand } = require("../commands/utilities/islamic.js");
const {
  handleAudioStickerCommand,
  handleStickerCommand,
  handleStickerWatermarkCommand,
  handleToImgCommand,
  handleToMp4Command,
} = require("../commands/utilities/sticker.js");
const { handleTranscribeCommand } = require("../commands/utilities/transcribe.js");
const { handleTranslateCommand } = require("../commands/utilities/translate.js");
const { handleTtsCommand } = require("../commands/utilities/tts.js");
const { handleAudioEffectCommand } = require("../commands/utilities/audio-effects.js");
const { handleImageFilterAndViralStickerCommand } = require("../commands/utilities/image-effects.js");
const { handleDevToolCommand } = require("../commands/utilities/dev-tools.js");
const { handlePublicInfoCommand } = require("../commands/utilities/public-info.js");
const { handleQuickUtilityCommand } = require("../commands/utilities/quick-tools.js");
const { handleFunCommand } = require("../commands/community/fun.js");
const { handleEconomyCommand } = require("../commands/economy/rpg.js");
const { handlePhotoMemeCommand } = require("../commands/utilities/photo-memes.js");
const { handleVideoEffectCommand } = require("../commands/utilities/video-effects.js");
const { handleTextCipherCommand } = require("../commands/utilities/text-ciphers.js");
const { handleScienceMathCommand } = require("../commands/utilities/science-math.js");
const { handleFunRefCommand } = require("../commands/utilities/fun-refs.js");
const { handleSysadminCommand } = require("../commands/utilities/sysadmin-tools.js");
const { handleWaProtocolCommand } = require("../commands/utilities/wa-protocol.js");
const { handleNetInspectCommand } = require("../commands/utilities/net-inspect.js");
const { handleGhostCommand } = require("../commands/moderation/ghost.js");
const { handleXpCommand } = require("../commands/community/xp.js");
const { handleMenfessCommand } = require("../commands/community/menfess.js");
const { handleVerificationStatus } = require("../commands/verification/status.js");
const { handleUserMessage } = require("../commands/verification/session.js");
const { handleAdminRegistration } = require("../commands/owner/bot-admins.js");
const { handleBotAdminCommand, handleOwnerCommand } = require("../commands/owner/index.js");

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

  const menuMatch = trimmed.match(/^\.menu(?:\s+(\S+))?$/i);
  if (menuMatch) {
    await sendMenu(sock, remoteJid, menuMatch[1] || "");
    return;
  }

  if (lower === ".serverinfo") {
    await handleServerInfoCommand(sock, remoteJid);
    return;
  }

  if (/^\.(mp3|mp4|dl|download|tiktok|tt|ig|instagram|fb|facebook|x|twitter|yt|ytmp3|ytmp4)(?:\s|$)/i.test(trimmed)) {
    await handleSocialMediaDownloadCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.(stickeraudio|saudio|stikeraudio)(?:\s|$)/i.test(trimmed)) {
    await handleAudioStickerCommand(sock, remoteJid, jidFromNumber(senderNumber), msg);
    return;
  }

  if (/^\.(sticker|s)(?:\s|$)/i.test(trimmed)) {
    await handleStickerCommand(sock, remoteJid, msg);
    return;
  }

  if (/^\.toimg(?:\s|$)/i.test(trimmed)) {
    await handleToImgCommand(sock, remoteJid, msg);
    return;
  }

  if (/^\.tomp4(?:\s|$)/i.test(trimmed)) {
    await handleToMp4Command(sock, remoteJid, msg);
    return;
  }

  if (/^\.(wm|take)(?:\s|$)/i.test(trimmed)) {
    await handleStickerWatermarkCommand(sock, remoteJid, trimmed, msg);
    return;
  }

  if (await handleGhostCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg)) return;
  if (await handleWaProtocolCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg)) return;
  if (await handlePlayOrYtSearchCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed)) return;
  if (await handleNetInspectCommand(sock, remoteJid, trimmed)) return;
  if (await handleXpCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg)) return;
  if (await handleMenfessCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed)) return;
  if (await handleQuickUtilityCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg)) return;
  if (await handleAudioEffectCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg)) return;
  if (await handleImageFilterAndViralStickerCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg)) return;
  if (await handlePhotoMemeCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg)) return;
  if (await handleVideoEffectCommand(sock, remoteJid, trimmed, msg)) return;
  if (await handleFunCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg)) return;
  if (await handleEconomyCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg)) return;
  if (await handleDevToolCommand(sock, remoteJid, trimmed, msg)) return;
  if (await handleTextCipherCommand(sock, remoteJid, trimmed, msg)) return;
  if (await handleScienceMathCommand(sock, remoteJid, trimmed)) return;
  if (await handlePublicInfoCommand(sock, remoteJid, trimmed)) return;
  if (await handleFunRefCommand(sock, remoteJid, trimmed)) return;
  if (await handleSysadminCommand(sock, remoteJid, trimmed, msg)) return;

  if (/^\.compress(?:\s|$)/i.test(trimmed)) {
    await handleCompressCommand(sock, remoteJid, jidFromNumber(senderNumber), msg);
    return;
  }

  if (/^\.resize(?:\s|$)/i.test(trimmed)) {
    await handleResizeCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg);
    return;
  }

  if (/^\.crop(?:\s|$)/i.test(trimmed)) {
    await handleCropCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg);
    return;
  }

  if (/^\.img2pdf(?:\s|$)/i.test(trimmed)) {
    await handleImg2PdfCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg);
    return;
  }

  if (/^\.qr(?:\s|$)/i.test(trimmed)) {
    await handleQrCommand(sock, remoteJid, trimmed);
    return;
  }

  if (/^\.readqr(?:\s|$)/i.test(trimmed)) {
    await handleReadQrCommand(sock, remoteJid, msg);
    return;
  }

  if (/^\.tts(?:\s|$)/i.test(trimmed)) {
    await handleTtsCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.cuaca(?:\s|$)/i.test(trimmed)) {
    await handleWeatherCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.kurs(?:\s|$)/i.test(trimmed)) {
    await handleCurrencyCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.(expand|ceklink)(?:\s|$)/i.test(trimmed)) {
    await handleExpandUrlCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.(tldr|ringkas)(?:\s|$)/i.test(trimmed)) {
    await handleTldrCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg);
    return;
  }

  if (/^\.(stt|transcribe)(?:\s|$)/i.test(trimmed)) {
    await handleTranscribeCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg);
    return;
  }

  if (/^\.ocr(?:\s|$)/i.test(trimmed)) {
    await handleOcrCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed, msg);
    return;
  }

  if (/^\.wiki(?:\s|$)/i.test(trimmed)) {
    await handleWikiCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.kbbi(?:\s|$)/i.test(trimmed)) {
    await handleKbbiCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.quran(?:\s|$)/i.test(trimmed)) {
    await handleQuranCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.sholat(?:\s|$)/i.test(trimmed)) {
    await handleSholatCommand(sock, remoteJid, jidFromNumber(senderNumber), trimmed);
    return;
  }

  if (/^\.(translate|tr)(?:\s|$)/i.test(trimmed)) {
    const normalizedText = trimmed.replace(/^\.tr(?=\s|$)/i, ".translate");
    await handleTranslateCommand(sock, remoteJid, jidFromNumber(senderNumber), normalizedText);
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

  if (/^\.resetai(?:\s|$)/i.test(trimmed)) {
    await handleResetAiCommand(sock, remoteJid);
    return;
  }

  if (/^\.(groq|gemini|openrouter|soshumai|cerebras)(?:\s|$)/i.test(trimmed)) {
    await handleProviderAiChat(sock, remoteJid, jidFromNumber(senderNumber), trimmed, { message: msg });
    return;
  }

  if (/^\.mathai(?:\s|$)/i.test(trimmed)) {
    await handleMathAiChat(sock, remoteJid, jidFromNumber(senderNumber), trimmed, { isOwner, message: msg });
    return;
  }

  if (/^\.(daftaradmin|registeradmin)(?:\s|$)/i.test(trimmed)) {
    await handleAdminRegistration(sock, remoteJid, senderNumber, trimmed);
    return;
  }

  if (isOwner && trimmed.startsWith(".")) {
    const handled = await handleOwnerCommand(sock, trimmed, remoteJid);
    if (handled) return;
  }

  const isBotAdmin = !isOwner && (
    store.isBotAdmin(senderNumber) ||
    await isBotAdminJid(sock, remoteJid, msg.key.remoteJidAlt)
  );
  if (isBotAdmin && trimmed.startsWith(".")) {
    const handled = await handleBotAdminCommand(sock, trimmed, remoteJid);
    if (handled) return;
  }

  await handleUserMessage(sock, senderNumber, trimmed);
}

module.exports = {
  handlePrivateMessage,
};
