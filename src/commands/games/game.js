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
const cfg = require("../../../config.js");
const store = require("../../core/store.js");
const { normalizeKeywordText, pickRandom } = require("../../core/text.js");
const { numberFromJid } = require("../../core/whatsapp.js");
const {
  CAK_LONTONG_BANK,
  SUSUN_KATA_BANK,
  TEBAK_BENDERA_BANK,
  TEBAK_EMOJI_BANK,
} = require("./banks.js");
const {
  ASAH_OTAK_BANK,
  SIAPAKAH_AKU_BANK,
  TEKA_TEKI_BANK,
  TEBAK_IBUKOTA_BANK,
  TEBAK_KIMIA_BANK,
  TEBAK_LAGU_BANK,
  TEBAK_SEJARAH_BANK,
} = require("./banks-wave2.js");

function scrambleWord(word) {
  const letters = String(word || "").toUpperCase().split("");
  if (letters.length <= 1) return letters.join("");
  for (let i = letters.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [letters[i], letters[j]] = [letters[j], letters[i]];
  }
  const result = letters.join("");
  return result === word.toUpperCase() ? letters.reverse().join("") : result;
}

function generateMathRaceChallenge() {
  const op = crypto.randomInt(0, 3);
  if (op === 0) {
    const a = crypto.randomInt(12, 95);
    const b = crypto.randomInt(12, 95);
    const c = crypto.randomInt(2, 9);
    return { expression: `${a} + ${b} × ${c}`, answer: String(a + b * c) };
  }
  if (op === 1) {
    const a = crypto.randomInt(40, 150);
    const b = crypto.randomInt(10, 39);
    const c = crypto.randomInt(15, 70);
    return { expression: `${a} - ${b} + ${c}`, answer: String(a - b + c) };
  }
  const x = crypto.randomInt(6, 18);
  const y = crypto.randomInt(4, 15);
  const z = crypto.randomInt(5, 30);
  return { expression: `(${x} × ${y}) - ${z}`, answer: String(x * y - z) };
}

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
  if (command === ".susunkata") {
    const item = pickRandom(SUSUN_KATA_BANK);
    return {
      type: "susunkata",
      word: item.word,
      hint: item.hint,
      scrambled: scrambleWord(item.word),
      attempts: 0,
      maxAttempts: 20,
      expiresAt,
    };
  }
  if (command === ".caklontong") {
    const item = pickRandom(CAK_LONTONG_BANK);
    return {
      type: "caklontong",
      question: item.question,
      word: item.answer,
      desc: item.desc,
      attempts: 0,
      maxAttempts: 20,
      expiresAt,
    };
  }
  if (command === ".tebakemoji") {
    const item = pickRandom(TEBAK_EMOJI_BANK);
    return {
      type: "tebakemoji",
      clue: item.clue,
      word: item.answer,
      aliases: item.aliases,
      hint: item.hint,
      attempts: 0,
      maxAttempts: 20,
      expiresAt,
    };
  }
  if (command === ".tebakbendera") {
    const item = pickRandom(TEBAK_BENDERA_BANK);
    return {
      type: "tebakbendera",
      flag: item.flag,
      word: item.answer,
      aliases: item.aliases,
      attempts: 0,
      maxAttempts: 20,
      expiresAt,
    };
  }
  if (command === ".mathrace") {
    const item = generateMathRaceChallenge();
    return {
      type: "mathrace",
      expression: item.expression,
      word: item.answer,
      attempts: 0,
      maxAttempts: 20,
      expiresAt,
    };
  }
  if (command === ".tebaklagu") {
    const item = pickRandom(TEBAK_LAGU_BANK);
    return { type: "tebaklagu", clue: item.lyric, word: item.answer, aliases: item.aliases, attempts: 0, maxAttempts: 20, expiresAt };
  }
  if (command === ".tebakkimia") {
    const item = pickRandom(TEBAK_KIMIA_BANK);
    return { type: "tebakkimia", clue: item.clue, word: item.answer, aliases: item.aliases, attempts: 0, maxAttempts: 20, expiresAt };
  }
  if (command === ".tebakibukota") {
    const item = pickRandom(TEBAK_IBUKOTA_BANK);
    return { type: "tebakibukota", clue: item.country, word: item.answer, aliases: item.aliases, attempts: 0, maxAttempts: 20, expiresAt };
  }
  if (command === ".tebaksejarah") {
    const item = pickRandom(TEBAK_SEJARAH_BANK);
    return { type: "tebaksejarah", clue: item.clue, word: item.answer, aliases: item.aliases, attempts: 0, maxAttempts: 20, expiresAt };
  }
  if (command === ".siapakahaku") {
    const item = pickRandom(SIAPAKAH_AKU_BANK);
    return { type: "siapakahaku", clue: item.clue, word: item.answer, aliases: item.aliases, attempts: 0, maxAttempts: 20, expiresAt };
  }
  if (command === ".asahotak") {
    const item = pickRandom(ASAH_OTAK_BANK);
    return { type: "asahotak", clue: item.question, word: item.answer, aliases: item.aliases, attempts: 0, maxAttempts: 20, expiresAt };
  }
  if (command === ".tekateki") {
    const item = pickRandom(TEKA_TEKI_BANK);
    return { type: "tekateki", clue: item.question, word: item.answer, aliases: item.aliases, attempts: 0, maxAttempts: 20, expiresAt };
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
  return ({
    number: "Tebak angka",
    word: "Tebak kata",
    susunkata: "Susun kata",
    caklontong: "Cak Lontong",
    tebakemoji: "Tebak emoji",
    tebakbendera: "Tebak bendera",
    mathrace: "Cepat hitung",
    tebaklagu: "Tebak lagu",
    tebakkimia: "Tebak unsur kimia",
    tebakibukota: "Tebak ibu kota",
    tebaksejarah: "Tebak sejarah",
    siapakahaku: "Siapakah aku",
    asahotak: "Asah otak",
    tekateki: "Teka-teki",
  })[type] || "Permainan";
}

function formatNewGameMessage(game) {
  if (game.type === "number") {
    return `🔢 Tebak angka 1-50 dimulai! Kamu punya 2 menit dan 6 kesempatan. Jawab dengan *.tebak <angka>*. Bot memberi petunjuk besar/kecil tanpa membocorkan angka rahasia.`;
  }
  if (game.type === "susunkata") {
    return `🔀 *Susun Kata*\nAcakan: *${game.scrambled}*\nPetunjuk: ${game.hint}\n\nJawab dengan *.jawab <kata>* (berlaku 2 menit).`;
  }
  if (game.type === "caklontong") {
    return `🤡 *Kuis Cak Lontong*\n${game.question}\n\nJawab dengan *.jawab <jawaban>* (berlaku 2 menit).`;
  }
  if (game.type === "tebakemoji") {
    return `🧩 *Tebak Emoji*\n${game.clue}\nPetunjuk: ${game.hint}\n\nJawab dengan *.jawab <jawaban>* (berlaku 2 menit).`;
  }
  if (game.type === "tebakbendera") {
    return `🏳️ *Tebak Bendera*\nNegara apakah ini: ${game.flag}\n\nJawab dengan *.jawab <nama negara>* (berlaku 2 menit).`;
  }
  if (game.type === "mathrace") {
    return `⚡ *Cepat Hitung (Math Race)*\nHitung cepat: *${game.expression} = ?*\n\nKetik *.jawab <angka>* untuk menjadi yang tercepat!`;
  }
  if (game.type === "tebaklagu") {
    return `🎶 *Tebak Judul Lagu*\n"${game.clue}"\n\nJawab dengan *.jawab <judul>* (berlaku 2 menit).`;
  }
  if (game.type === "tebakkimia") {
    return `⚗️ *Tebak Unsur Kimia*\n${game.clue}\n\nJawab dengan *.jawab <nama unsur>*`;
  }
  if (game.type === "tebakibukota") {
    return `🏛️ *Tebak Ibu Kota*\nApa ibu kota negara *${game.clue}*?\n\nJawab dengan *.jawab <nama kota>*`;
  }
  if (game.type === "tebaksejarah") {
    return `📜 *Tebak Sejarah*\n${game.clue}\n\nJawab dengan *.jawab <jawaban>*`;
  }
  if (game.type === "siapakahaku") {
    return `🕵️ *Siapakah Aku?*\n${game.clue}\n\nJawab dengan *.jawab <jawaban>*`;
  }
  if (game.type === "asahotak") {
    return `🧠 *Asah Otak*\n${game.clue}\n\nJawab dengan *.jawab <jawaban>*`;
  }
  if (game.type === "tekateki") {
    return `❓ *Teka-Teki*\n${game.clue}\n\nJawab dengan *.jawab <jawaban>*`;
  }
  return `🔤 Tebak kata dimulai!\nPetunjuk: ${game.hint}\n\nJawab dengan *.jawabkata <kata>*. Ronde berlaku 2 menit.`;
}

async function handleDisabledQuizNotice(sock, groupJid) {
  await sock.sendMessage(groupJid, {
    text: "Fitur kuis dan diskusi sedang dinonaktifkan sementara.",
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
  } else {
    const match = command.match(/^\.(jawabkata|jawab|tebak)\s+(.+)$/i);
    if (!match) return;
    const userAns = normalizeKeywordText(match[2]);
    const accepted = [game.word, ...(Array.isArray(game.aliases) ? game.aliases : [])]
      .map((item) => normalizeKeywordText(item));

    if (accepted.includes(userAns)) {
      won = true;
      answerText = game.desc
        ? `Jawabannya *${game.word}*! (${game.desc})`
        : `Jawabannya adalah *${game.word}*!`;
    } else {
      game.attempts = (game.attempts || 0) + 1;
      if (game.attempts >= (game.maxAttempts || 20)) {
        store.deleteGroupGame(groupJid);
        await sock.sendMessage(groupJid, { text: `Ronde selesai. Jawaban yang benar: *${game.word}*.` });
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
  generateMathRaceChallenge,
  handleActiveGameMessage,
  handleDisabledQuizNotice,
  handleGameAnswer,
  handleStartGameCommand,
  scrambleWord,
};
