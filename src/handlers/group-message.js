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
const { handleAboutCommand } = require("../commands/info/about.js");
const { sendMenu } = require("../commands/info/menu.js");
const { handleServerInfoCommand } = require("../commands/info/serverinfo.js");
const { handleImageCommand } = require("../commands/ai/image.js");
const { handleImageToSkinCommand } = require("../commands/ai/image-to-skin.js");
const { handleDeprecatedAiCommand, handleMathAiChat } = require("../commands/ai/mathai.js");
const { handleProviderAiChat, handleResetAiCommand } = require("../commands/ai/providers.js");
const { handleTldrCommand, recordGroupMessageForSummary } = require("../commands/ai/tldr.js");
const { handleJournalSearch } = require("../commands/utilities/journal.js");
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
const { handleInteractiveGroupGame } = require("../commands/games/interactive-games.js");
const { handleTextCipherCommand } = require("../commands/utilities/text-ciphers.js");
const { handleScienceMathCommand } = require("../commands/utilities/science-math.js");
const { handleFunRefCommand } = require("../commands/utilities/fun-refs.js");
const { handleSysadminCommand } = require("../commands/utilities/sysadmin-tools.js");
const { handleWaProtocolCommand } = require("../commands/utilities/wa-protocol.js");
const { handleNetInspectCommand } = require("../commands/utilities/net-inspect.js");
const { handleGhostCommand } = require("../commands/moderation/ghost.js");
const { handleXpCommand, recordChatXpActivity } = require("../commands/community/xp.js");
const { handleMenfessCommand } = require("../commands/community/menfess.js");
const { handleTicTacToeCommand } = require("../commands/games/tictactoe.js");
const {
  handleActiveGameMessage,
  handleDisabledQuizNotice,
  handleStartGameCommand,
} = require("../commands/games/game.js");
const {
  handleLeaderboardCommand,
  handleProfileCommand,
  handleScoreCommand,
} = require("../commands/games/leaderboard.js");
const {
  castGroupPollVote,
  closeGroupPoll,
  handlePollResults,
  startGroupPoll,
} = require("../commands/polls/poll.js");
const { handlePrivateGroupFeedback } = require("../commands/community/feedback.js");
const { handleAfkCommand, processGroupAfkActivity } = require("../commands/community/afk.js");
const { handleGroupNoteCommand } = require("../commands/community/notes.js");
const { handleGroupModerationCommand } = require("../commands/moderation/actions.js");
const { getModerationReason, moderateMatchedMessage } = require("../commands/moderation/auto-moderation.js");

const DRY_RUN_MEMBER_COMMANDS = [
  ".tebakangka", ".tebakkata", ".tebak", ".jawabkata", ".jawab",
  ".susunkata", ".caklontong", ".tebakemoji", ".tebakbendera", ".mathrace", ".ttt", ".tictactoe", ".move",
  ".tebaklagu", ".tebakkimia", ".tebakibukota", ".tebaksejarah", ".siapakahaku", ".asahotak", ".tekateki",
  ".family100", ".hangman", ".huruf", ".wordle", ".bom",
  ".daily", ".weekly", ".kerja", ".mancing", ".nambang", ".berburu", ".saldo", ".transfer", ".nabung", ".tarik", ".shop", ".beli", ".tas", ".slot", ".gacha", ".topkaya",
  ".skor", ".topskor", ".profil", ".poll", ".vote",
  ".hasilpoll", ".tutupoll", ".note", ".listnote", ".addnote", ".delnote",
  ".jurnal", ".mp3", ".mp4", ".dl", ".tiktok", ".tt", ".ig", ".instagram", ".fb", ".facebook", ".x", ".twitter", ".yt", ".ytmp3", ".ytmp4",
];

async function handleGroupMessage(sock, groupJid, senderJid, text, message, senderIsOwner) {
  const group = store.getGroup(groupJid);
  if (!group) return;

  const command = text.toLowerCase();
  const trimmed = text.trim();
  if (command.trim() === "!about") {
    await handleAboutCommand(sock, groupJid);
    return;
  }

  const menuMatch = trimmed.match(/^\.menu(?:\s+(\S+))?$/i);
  if (menuMatch) {
    await sendMenu(sock, groupJid, menuMatch[1] || "");
    return;
  }

  if (command.trim() === ".serverinfo") {
    await handleServerInfoCommand(sock, groupJid);
    return;
  }

  if (/^\.(stickeraudio|saudio|stikeraudio)(?:\s|$)/i.test(trimmed)) {
    await handleAudioStickerCommand(sock, groupJid, senderJid, message);
    return;
  }

  if (/^\.(sticker|s)(?:\s|$)/i.test(trimmed)) {
    await handleStickerCommand(sock, groupJid, message);
    return;
  }

  if (/^\.toimg(?:\s|$)/i.test(trimmed)) {
    await handleToImgCommand(sock, groupJid, message);
    return;
  }

  if (/^\.tomp4(?:\s|$)/i.test(trimmed)) {
    await handleToMp4Command(sock, groupJid, message);
    return;
  }

  if (/^\.(wm|take)(?:\s|$)/i.test(trimmed)) {
    await handleStickerWatermarkCommand(sock, groupJid, trimmed, message);
    return;
  }

  if (/^\.(daftaradmin|registeradmin)(?:\s|$)/i.test(trimmed)) {
    await sock.sendMessage(groupJid, {
      text: "Pendaftaran Admin Bot dilakukan melalui pesan pribadi (DM) bot: ketik *.daftaradmin [alasan]*.",
    });
    return;
  }

  if (/^\.(kuis|kuisstatus|kuisstop|diskusi)\b/i.test(text)) {
    await handleDisabledQuizNotice(sock, groupJid);
    return;
  }

  if (/^\.ai(?:\s|$)/i.test(trimmed)) {
    await handleDeprecatedAiCommand(sock, groupJid);
    return;
  }

  if (await handleGroupModerationCommand(sock, group, senderJid, text, message, senderIsOwner)) return;

  const ownerExempt = senderIsOwner && cfg.MODERATION_OWNER_EXEMPT === true;
  const shouldCheckModeration =
    cfg.AUTO_MODERATION_ENABLED &&
    !ownerExempt &&
    senderJid &&
    !/^\.(saran|lapor)\b/i.test(text);
  const moderationReason = shouldCheckModeration ? await getModerationReason(text) : null;
  if (moderationReason) {
    await moderateMatchedMessage(sock, group, senderJid, message, text, moderationReason);
    return;
  }

  await processGroupAfkActivity(sock, group, senderJid, trimmed, message);
  recordGroupMessageForSummary(groupJid, senderJid, trimmed);
  recordChatXpActivity(groupJid, senderJid);

  if (/^\.afk(?:\s|$)/i.test(trimmed)) {
    await handleAfkCommand(sock, group, senderJid, trimmed);
    return;
  }

  if (await handleGhostCommand(sock, groupJid, senderJid, trimmed, message)) return;
  if (await handleWaProtocolCommand(sock, groupJid, senderJid, trimmed, message)) return;
  if (await handlePlayOrYtSearchCommand(sock, groupJid, senderJid, trimmed)) return;
  if (await handleNetInspectCommand(sock, groupJid, trimmed)) return;
  if (await handleXpCommand(sock, groupJid, senderJid, trimmed, message)) return;
  if (await handleMenfessCommand(sock, groupJid, senderJid, trimmed)) return;
  if (await handleQuickUtilityCommand(sock, groupJid, senderJid, trimmed, message)) return;
  if (await handleAudioEffectCommand(sock, groupJid, senderJid, trimmed, message)) return;
  if (await handleImageFilterAndViralStickerCommand(sock, groupJid, senderJid, trimmed, message)) return;
  if (await handlePhotoMemeCommand(sock, groupJid, senderJid, trimmed, message)) return;
  if (await handleVideoEffectCommand(sock, groupJid, trimmed, message)) return;
  if (await handleFunCommand(sock, groupJid, senderJid, trimmed, message)) return;
  if (await handleEconomyCommand(sock, groupJid, senderJid, trimmed, message)) return;
  if (await handleDevToolCommand(sock, groupJid, trimmed, message)) return;
  if (await handleTextCipherCommand(sock, groupJid, trimmed, message)) return;
  if (await handleScienceMathCommand(sock, groupJid, trimmed)) return;
  if (await handlePublicInfoCommand(sock, groupJid, trimmed)) return;
  if (await handleFunRefCommand(sock, groupJid, trimmed)) return;
  if (await handleSysadminCommand(sock, groupJid, trimmed, message)) return;
  if (await handleTicTacToeCommand(sock, groupJid, senderJid, trimmed, message)) return;
  if (await handleInteractiveGroupGame(sock, groupJid, senderJid, trimmed)) return;

  if (/^\.compress(?:\s|$)/i.test(trimmed)) {
    await handleCompressCommand(sock, groupJid, senderJid, message);
    return;
  }

  if (/^\.resize(?:\s|$)/i.test(trimmed)) {
    await handleResizeCommand(sock, groupJid, senderJid, trimmed, message);
    return;
  }

  if (/^\.crop(?:\s|$)/i.test(trimmed)) {
    await handleCropCommand(sock, groupJid, senderJid, trimmed, message);
    return;
  }

  if (/^\.img2pdf(?:\s|$)/i.test(trimmed)) {
    await handleImg2PdfCommand(sock, groupJid, senderJid, trimmed, message);
    return;
  }

  if (/^\.qr(?:\s|$)/i.test(trimmed)) {
    await handleQrCommand(sock, groupJid, trimmed);
    return;
  }

  if (/^\.readqr(?:\s|$)/i.test(trimmed)) {
    await handleReadQrCommand(sock, groupJid, message);
    return;
  }

  if (/^\.tts(?:\s|$)/i.test(trimmed)) {
    await handleTtsCommand(sock, groupJid, senderJid, trimmed);
    return;
  }

  if (/^\.cuaca(?:\s|$)/i.test(trimmed)) {
    await handleWeatherCommand(sock, groupJid, senderJid, trimmed);
    return;
  }

  if (/^\.kurs(?:\s|$)/i.test(trimmed)) {
    await handleCurrencyCommand(sock, groupJid, senderJid, trimmed);
    return;
  }

  if (/^\.(expand|ceklink)(?:\s|$)/i.test(trimmed)) {
    await handleExpandUrlCommand(sock, groupJid, senderJid, trimmed);
    return;
  }

  if (/^\.(tldr|ringkas)(?:\s|$)/i.test(trimmed)) {
    await handleTldrCommand(sock, groupJid, senderJid, trimmed, message);
    return;
  }

  if (/^\.(mp3|mp4|dl|download|tiktok|tt|ig|instagram|fb|facebook|x|twitter|yt|ytmp3|ytmp4)(?:\s|$)/i.test(trimmed)) {
    await handleSocialMediaDownloadCommand(sock, groupJid, senderJid, trimmed);
    return;
  }

  if (/^\.(stt|transcribe)(?:\s|$)/i.test(trimmed)) {
    await handleTranscribeCommand(sock, groupJid, senderJid, trimmed, message);
    return;
  }

  if (/^\.ocr(?:\s|$)/i.test(trimmed)) {
    await handleOcrCommand(sock, groupJid, senderJid, trimmed, message);
    return;
  }

  if (/^\.wiki(?:\s|$)/i.test(trimmed)) {
    await handleWikiCommand(sock, groupJid, senderJid, trimmed);
    return;
  }

  if (/^\.kbbi(?:\s|$)/i.test(trimmed)) {
    await handleKbbiCommand(sock, groupJid, senderJid, trimmed);
    return;
  }

  if (/^\.quran(?:\s|$)/i.test(trimmed)) {
    await handleQuranCommand(sock, groupJid, senderJid, trimmed);
    return;
  }

  if (/^\.sholat(?:\s|$)/i.test(trimmed)) {
    await handleSholatCommand(sock, groupJid, senderJid, trimmed);
    return;
  }

  if (/^\.image(?:\s|$)/i.test(trimmed)) {
    await handleImageCommand(sock, groupJid, senderJid, trimmed);
    return;
  }

  if (/^\.imagetoskin(?:\s|$)/i.test(trimmed)) {
    await handleImageToSkinCommand(sock, groupJid, senderJid, message, { isOwner: senderIsOwner });
    return;
  }

  if (/^\.mathai(?:\s|$)/i.test(trimmed)) {
    await handleMathAiChat(sock, groupJid, senderJid, trimmed, { isOwner: senderIsOwner, message });
    return;
  }

  if (/^\.resetai(?:\s|$)/i.test(trimmed)) {
    await handleResetAiCommand(sock, groupJid);
    return;
  }

  if (/^\.(groq|gemini|openrouter|soshumai|cerebras)(?:\s|$)/i.test(trimmed)) {
    await handleProviderAiChat(sock, groupJid, senderJid, trimmed, { message });
    return;
  }

  if (/^\.(translate|tr)(?:\s|$)/i.test(trimmed)) {
    const normalizedText = trimmed.replace(/^\.tr(?=\s|$)/i, ".translate");
    await handleTranslateCommand(sock, groupJid, senderJid, normalizedText);
    return;
  }

  if (cfg.DRY_RUN && /^\.(saran|lapor)\b/i.test(text)) {
    console.log(`[SIMULASI] Command ${command.split(/\s+/)[0]} grup="${group.name}"; tidak mengirim laporan/saran atau menyimpan cooldown.`);
    return;
  }

  if (cfg.DRY_RUN && DRY_RUN_MEMBER_COMMANDS.some((name) => command === name || command.startsWith(`${name} `))) {
    console.log(`[SIMULASI] Command grup="${group.name}": ${command.split(/\s+/)[0]}`);
    return;
  }

  if (await handleGroupNoteCommand(sock, group, senderJid, trimmed, message)) {
    return;
  }

  if (/^\.saran\b/i.test(text) || /^\.lapor\b/i.test(text)) {
    await handlePrivateGroupFeedback(sock, group, senderJid, text, message);
    return;
  }

  if (command === ".skor") {
    await handleScoreCommand(sock, groupJid, senderJid);
    return;
  }

  if (command === ".topskor") {
    await handleLeaderboardCommand(sock, groupJid);
    return;
  }

  if (command === ".profil") {
    await handleProfileCommand(sock, groupJid, senderJid);
    return;
  }

  if (command === ".jurnal" || command.startsWith(".jurnal ")) {
    await handleJournalSearch(sock, group, senderJid, text);
    return;
  }

  if (command === ".poll" || command.startsWith(".poll ")) {
    await startGroupPoll(sock, group, senderJid, text);
    return;
  }

  if (command === ".vote" || command.startsWith(".vote ")) {
    await castGroupPollVote(sock, groupJid, senderJid, text);
    return;
  }

  if (command === ".hasilpoll") {
    await handlePollResults(sock, groupJid);
    return;
  }

  if (command === ".tutupoll") {
    await closeGroupPoll(sock, group, senderJid, senderIsOwner);
    return;
  }

  if ([
    ".tebakangka", ".tebakkata", ".susunkata", ".caklontong", ".tebakemoji", ".tebakbendera", ".mathrace",
    ".tebaklagu", ".tebakkimia", ".tebakibukota", ".tebaksejarah", ".siapakahaku", ".asahotak", ".tekateki",
  ].includes(command)) {
    await handleStartGameCommand(sock, groupJid, command);
    return;
  }

  await handleActiveGameMessage(sock, group, senderJid, command);
}

module.exports = {
  handleGroupMessage,
};
