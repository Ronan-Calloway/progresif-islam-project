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
const { handleJournalSearch } = require("../commands/utilities/journal.js");
const { handleMp3Command } = require("../commands/utilities/mp3.js");
const { handleOcrCommand } = require("../commands/utilities/ocr.js");
const { handleKbbiCommand, handleWikiCommand } = require("../commands/utilities/reference.js");
const { handleQuranCommand, handleSholatCommand } = require("../commands/utilities/islamic.js");
const { handleAudioStickerCommand, handleStickerCommand } = require("../commands/utilities/sticker.js");
const { handleTranscribeCommand } = require("../commands/utilities/transcribe.js");
const { handleTranslateCommand } = require("../commands/utilities/translate.js");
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
const { handleGroupNoteCommand } = require("../commands/community/notes.js");
const { handleGroupModerationCommand } = require("../commands/moderation/actions.js");
const { getModerationReason, moderateMatchedMessage } = require("../commands/moderation/auto-moderation.js");

const DRY_RUN_MEMBER_COMMANDS = [
  ".tebakangka", ".tebakkata", ".tebak", ".jawabkata",
  ".skor", ".topskor", ".profil", ".poll", ".vote",
  ".hasilpoll", ".tutupoll", ".note", ".listnote", ".addnote", ".delnote",
  ".jurnal", ".mp3",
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

  if (/^\.(daftaradmin|registeradmin)(?:\s|$)/i.test(trimmed)) {
    await sock.sendMessage(groupJid, {
      text: "Pendaftaran Admin Bot dilakukan melalui pesan pribadi (DM) bot: ketik *.daftaradmin [alasan]*.",
    });
    return;
  }

  if (/^\.(kuis|kuisstatus|kuisstop|diskusi|fakta)\b/i.test(text)) {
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

  if (/^\.mp3(?:\s|$)/i.test(trimmed)) {
    await handleMp3Command(sock, groupJid, senderJid, trimmed);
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

  if ([".tebakangka", ".tebakkata"].includes(command)) {
    await handleStartGameCommand(sock, groupJid, command);
    return;
  }

  await handleActiveGameMessage(sock, group, senderJid, command);
}

module.exports = {
  handleGroupMessage,
};
