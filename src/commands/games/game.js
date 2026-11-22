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
const store = require("../../core/store.js");
const { normalizeKeywordText, pickRandom } = require("../../core/text.js");
const { numberFromJid } = require("../../core/whatsapp.js");

function createGroupGame(command) {
  const expiresAt = Date.now() + 2 * 60 * 1000;
  if (command === ".tebakangka") {
    return {
      type: "number",
      answer: Math.floor(Math.random() * 50) + 1,
      attemptsRemaining: 6,
      expiresAt,
    };
  }
  return {
    type: "word",
    ...pickRandom(cfg.WORD_GAME_BANK),
    attempts: 0,
    maxAttempts: 20,
    expiresAt,
  };
}

function formatGameName(type) {
  return ({ number: "Tebak angka", word: "Tebak kata" })[type] || "Permainan";
}

function formatNewGameMessage(game) {
  if (game.type === "number") {
    return `🔢 Tebak angka 1-50 dimulai! Kamu punya 2 menit dan 6 kesempatan. Jawab dengan *.tebak <angka>*. Bot memberi petunjuk besar/kecil tanpa membocorkan angka rahasia.`;
  }
  return `🔤 Tebak kata dimulai!\nPetunjuk: ${game.hint}\n\nJawab dengan *.jawabkata <kata>*. Ronde berlaku 2 menit.`;
}

async function handleDisabledQuizNotice(sock, groupJid) {
  await sock.sendMessage(groupJid, {
    text: "Fitur kuis, diskusi, dan fakta sedang dinonaktifkan sementara.",
  });
}

async function handleStartGameCommand(sock, groupJid, command) {
  let currentGame = store.getGroupGame(groupJid);
  if (currentGame?.type === "quiz" || currentGame?.correctLetter) {
    store.deleteGroupGame(groupJid);
    currentGame = null;
  }
  if (currentGame && currentGame.expiresAt > Date.now()) {
    await sock.sendMessage(groupJid, {
      text: `${formatGameName(currentGame.type)} masih berlangsung dan berakhir otomatis setelah 2 menit.`,
    });
    return;
  }
  if (currentGame) store.deleteGroupGame(groupJid);

  const cooldownLeft =
    cfg.GROUP_GAME_COOLDOWN_MS -
    (Date.now() - store.getGroupQuizLastStartedAt(groupJid));
  if (cooldownLeft > 0) {
    await sock.sendMessage(groupJid, {
      text: `Permainan grup sedang cooldown. Coba lagi sekitar ${Math.ceil(cooldownLeft / 60_000)} menit lagi.`,
    });
    return;
  }

  const game = createGroupGame(command);
  store.setGroupGame(groupJid, game);
  store.markGroupQuizStarted(groupJid, Date.now());
  await sock.sendMessage(groupJid, {
    text: formatNewGameMessage(game),
  });
}

async function handleGameAnswer(sock, group, senderJid, command, game) {
  if (!senderJid) return;
  const groupJid = group.jid;
  const number = numberFromJid(senderJid);
  let won = false;
  let answerText = "";

  if (game.type === "number") {
    const match = command.match(/^\.tebak\s+(\d{1,2})$/);
    if (!match) return;
    const guess = Number(match[1]);
    if (guess < 1 || guess > 50) return;
    if (guess === game.answer) {
      won = true;
      answerText = `Angka rahasianya *${game.answer}*!`;
    } else {
      game.attemptsRemaining -= 1;
      if (game.attemptsRemaining <= 0) {
        store.deleteGroupGame(groupJid);
        await sock.sendMessage(groupJid, { text: `Ronde selesai. Angka rahasianya *${game.answer}*.` });
        return;
      }
      await sock.sendMessage(groupJid, {
        text: `Tebakan itu ${guess < game.answer ? "terlalu kecil" : "terlalu besar"}. Kesempatan tersisa: ${game.attemptsRemaining}.`,
      });
      store.setGroupGame(groupJid, game);
      return;
    }
  } else if (game.type === "word") {
    const match = command.match(/^\.jawabkata\s+(.+)$/);
    if (!match) return;
    if (normalizeKeywordText(match[1]) === normalizeKeywordText(game.word)) {
      won = true;
      answerText = `Kata yang dicari adalah *${game.word}*!`;
    } else {
      game.attempts += 1;
      if (game.attempts >= game.maxAttempts) {
        store.deleteGroupGame(groupJid);
        await sock.sendMessage(groupJid, { text: `Ronde selesai. Kata yang dicari: *${game.word}*.` });
        return;
      }
      store.setGroupGame(groupJid, game);
      return;
    }
  }

  if (!won) return;
  store.deleteGroupGame(groupJid);
  const score = store.addGroupScore(groupJid, number);
  await sock.sendMessage(groupJid, {
    text: `🎉 Benar, @${number}! ${answerText} (+1 poin; total ${score}).`,
    mentions: [senderJid],
  });
}

async function handleActiveGameMessage(sock, group, senderJid, command) {
  const game = store.getGroupGame(group.jid);
  if (!game || game.expiresAt <= Date.now()) {
    if (game) store.deleteGroupGame(group.jid);
    return;
  }
  await handleGameAnswer(sock, group, senderJid, command, game);
}

module.exports = {
  createGroupGame,
  formatGameName,
  formatNewGameMessage,
  handleActiveGameMessage,
  handleDisabledQuizNotice,
  handleGameAnswer,
  handleStartGameCommand,
};

