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
const { normalizeKeywordText, pickRandom } = require("../../core/text.js");
const { numberFromJid } = require("../../core/whatsapp.js");
const {
  FAMILY100_BANK,
  HANGMAN_WORDS,
  WORDLE_WORDS,
} = require("./banks-wave2.js");

const interactiveGames = new Map();
const GAME_TTL_MS = 5 * 60 * 1000;

function formatWordleFeedback(guess, target) {
  const g = guess.toLowerCase().split("");
  const t = target.toLowerCase().split("");
  const res = Array(5).fill("⬛");
  const used = Array(5).fill(false);

  for (let i = 0; i < 5; i += 1) {
    if (g[i] === t[i]) {
      res[i] = "🟩";
      used[i] = true;
    }
  }
  for (let i = 0; i < 5; i += 1) {
    if (res[i] === "🟩") continue;
    const matchIdx = t.findIndex((ch, j) => !used[j] && ch === g[i]);
    if (matchIdx >= 0) {
      res[i] = "🟨";
      used[matchIdx] = true;
    }
  }
  return `${res.join("")}  *${guess.toUpperCase()}*`;
}

function formatHangmanMask(word, guessedSet) {
  return word
    .split("")
    .map((ch) => (guessedSet.has(ch) ? ch.toUpperCase() : "_"))
    .join(" ");
}

function formatFamily100Board(game) {
  const lines = game.answers.map((ans, idx) =>
    game.found[idx] ? `${idx + 1}. ✅ *${ans.toUpperCase()}*` : `${idx + 1}. ❓ _______`
  );
  return `🎯 *Family 100*\n${game.question}\n\n${lines.join("\n")}\n\n_Jawab dengan *.jawab <teks>* atau *.family100 stop*._`;
}

async function handleInteractiveGroupGame(sock, groupJid, senderJid, text) {
  const trimmed = String(text || "").trim();
  const match = trimmed.match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  const senderNum = numberFromJid(senderJid);

  const existing = interactiveGames.get(groupJid);
  if (existing && existing.expiresAt <= Date.now()) {
    interactiveGames.delete(groupJid);
  }
  const active = interactiveGames.get(groupJid);

  if (cmd === "family100") {
    if (/^(stop|batal|nyerah)$/i.test(arg)) {
      if (!active || active.type !== "family100") {
        await sock.sendMessage(groupJid, { text: "Tidak ada sesi Family 100 aktif." });
        return true;
      }
      interactiveGames.delete(groupJid);
      const reveal = active.answers.map((a, i) => `${i + 1}. ${a}`).join("\n");
      await sock.sendMessage(groupJid, { text: `🛑 Family 100 dihentikan.\nJawaban lengkap:\n${reveal}` });
      return true;
    }
    if (active) {
      await sock.sendMessage(groupJid, { text: `Game *${active.type}* sedang berlangsung. Selesaikan dulu atau ketik *.${active.type} stop*.` });
      return true;
    }
    const item = pickRandom(FAMILY100_BANK);
    const game = {
      type: "family100",
      question: item.question,
      answers: item.answers,
      found: Array(item.answers.length).fill(false),
      expiresAt: Date.now() + GAME_TTL_MS,
    };
    interactiveGames.set(groupJid, game);
    await sock.sendMessage(groupJid, { text: formatFamily100Board(game) });
    return true;
  }

  if (cmd === "hangman") {
    if (/^(stop|batal|nyerah)$/i.test(arg)) {
      if (!active || active.type !== "hangman") {
        await sock.sendMessage(groupJid, { text: "Tidak ada sesi Hangman aktif." });
        return true;
      }
      interactiveGames.delete(groupJid);
      await sock.sendMessage(groupJid, { text: `🛑 Hangman berakhir. Katanya adalah: *${active.word.toUpperCase()}*.` });
      return true;
    }
    if (active && active.type === "hangman" && /^[a-z]$/i.test(arg)) {
      const ch = arg.toLowerCase();
      if (active.guessed.has(ch)) {
        await sock.sendMessage(groupJid, { text: `Huruf *${ch.toUpperCase()}* sudah pernah ditebak.` });
        return true;
      }
      active.guessed.add(ch);
      active.expiresAt = Date.now() + GAME_TTL_MS;
      if (!active.word.includes(ch)) {
        active.lives -= 1;
        if (active.lives <= 0) {
          interactiveGames.delete(groupJid);
          await sock.sendMessage(groupJid, { text: `💀 Nyawa habis! Kata yang benar: *${active.word.toUpperCase()}*.` });
          return true;
        }
      }
      const mask = formatHangmanMask(active.word, active.guessed);
      if (!mask.includes("_")) {
        interactiveGames.delete(groupJid);
        const score = store.addGroupScore(groupJid, senderNum);
        await sock.sendMessage(groupJid, {
          text: `🎉 @${senderNum} menuntaskan Hangman: *${active.word.toUpperCase()}*! (+1 poin; total ${score})`,
          mentions: [senderJid],
        });
        return true;
      }
      await sock.sendMessage(groupJid, {
        text: `🪢 *Hangman* (Nyawa: ${"❤️".repeat(active.lives)})\nKata: \`${mask}\`\nTebak huruf: *.hangman <a-z>* atau *.huruf <a-z>*`,
      });
      return true;
    }
    if (active) {
      await sock.sendMessage(groupJid, { text: `Game *${active.type}* sedang berlangsung.` });
      return true;
    }
    const item = pickRandom(HANGMAN_WORDS);
    const game = {
      type: "hangman",
      word: item.word,
      hint: item.hint,
      guessed: new Set(),
      lives: 6,
      expiresAt: Date.now() + GAME_TTL_MS,
    };
    interactiveGames.set(groupJid, game);
    await sock.sendMessage(groupJid, {
      text: `🪢 *Hangman Dimulai!* (Nyawa: 6)\nKata: \`${formatHangmanMask(game.word, game.guessed)}\`\nPetunjuk: ${game.hint}\n\nKetik *.huruf <a-z>* atau *.jawab <kata>*`,
    });
    return true;
  }

  if (cmd === "huruf" && active?.type === "hangman") {
    return handleInteractiveGroupGame(sock, groupJid, senderJid, `.hangman ${arg}`);
  }

  if (cmd === "wordle") {
    if (/^(stop|batal|nyerah)$/i.test(arg)) {
      if (!active || active.type !== "wordle") {
        await sock.sendMessage(groupJid, { text: "Tidak ada sesi Wordle aktif." });
        return true;
      }
      interactiveGames.delete(groupJid);
      await sock.sendMessage(groupJid, { text: `🛑 Wordle dihentikan. Kata rahasia: *${active.word.toUpperCase()}*.` });
      return true;
    }
    if (active && active.type === "wordle" && /^[a-z]{5}$/i.test(arg)) {
      const guess = arg.toLowerCase();
      active.history.push(formatWordleFeedback(guess, active.word));
      active.expiresAt = Date.now() + GAME_TTL_MS;
      if (guess === active.word) {
        interactiveGames.delete(groupJid);
        const score = store.addGroupScore(groupJid, senderNum);
        await sock.sendMessage(groupJid, {
          text: `🟩 *WORDLE SELESAI!*\n${active.history.join("\n")}\n\n🎉 @${senderNum} menang! (+1 poin; total ${score})`,
          mentions: [senderJid],
        });
        return true;
      }
      if (active.history.length >= 6) {
        interactiveGames.delete(groupJid);
        await sock.sendMessage(groupJid, {
          text: `💀 Kesempatan habis!\n${active.history.join("\n")}\n\nKata rahasia: *${active.word.toUpperCase()}*.`,
        });
        return true;
      }
      await sock.sendMessage(groupJid, {
        text: `🔤 *Wordle (${active.history.length}/6)*\n${active.history.join("\n")}\n\nKetik *.wordle <kata 5 huruf>*`,
      });
      return true;
    }
    if (active) {
      await sock.sendMessage(groupJid, { text: `Game *${active.type}* sedang berlangsung.` });
      return true;
    }
    const word = pickRandom(WORDLE_WORDS);
    const game = {
      type: "wordle",
      word,
      history: [],
      expiresAt: Date.now() + GAME_TTL_MS,
    };
    interactiveGames.set(groupJid, game);
    await sock.sendMessage(groupJid, {
      text: `🟩🟨⬛ *Wordle Indonesia Dimulai!*\nTebak kata *5 huruf* dalam 6 percobaan.\nKetik *.wordle <kata>* (contoh: .wordle pintu)`,
    });
    return true;
  }

  if (cmd === "bom") {
    if (/^(stop|batal)$/i.test(arg)) {
      if (!active || active.type !== "bom") {
        await sock.sendMessage(groupJid, { text: "Tidak ada sesi Tebak Bom aktif." });
        return true;
      }
      interactiveGames.delete(groupJid);
      await sock.sendMessage(groupJid, { text: `🛑 Sesi Bom dibatalkan. Angka bom tadi *${active.bomb}*.` });
      return true;
    }
    if (active && active.type === "bom" && /^\d{1,3}$/.test(arg)) {
      const guess = Number(arg);
      if (guess <= active.min || guess >= active.max) {
        await sock.sendMessage(groupJid, { text: `Pilih angka di antara *${active.min}* dan *${active.max}*!` });
        return true;
      }
      if (guess === active.bomb) {
        interactiveGames.delete(groupJid);
        await sock.sendMessage(groupJid, {
          text: `💥 *BOOM!* @${senderNum} menginjak angka bom *${active.bomb}*!`,
          mentions: [senderJid],
        });
        return true;
      }
      if (guess < active.bomb) active.min = guess;
      else active.max = guess;
      active.expiresAt = Date.now() + GAME_TTL_MS;
      const score = store.addGroupScore(groupJid, senderNum);
      if (active.max - active.min <= 2) {
        interactiveGames.delete(groupJid);
        await sock.sendMessage(groupJid, {
          text: `🏆 @${senderNum} menyudutkan bom di angka *${active.bomb}* dengan selamat! (+1 poin; total ${score})`,
          mentions: [senderJid],
        });
        return true;
      }
      await sock.sendMessage(groupJid, {
        text: `✅ Aman, @${senderNum}! (+1 poin; total ${score})\nRentang aman sekarang: *${active.min + 1} – ${active.max - 1}* (ketik *.bom <angka>*)`,
        mentions: [senderJid],
      });
      return true;
    }
    if (active) {
      await sock.sendMessage(groupJid, { text: `Game *${active.type}* sedang berlangsung.` });
      return true;
    }
    const bomb = crypto.randomInt(2, 99);
    const game = {
      type: "bom",
      bomb,
      min: 0,
      max: 101,
      expiresAt: Date.now() + GAME_TTL_MS,
    };
    interactiveGames.set(groupJid, game);
    await sock.sendMessage(groupJid, {
      text: `💣 *Game Tebak Bom (1-100) Dimulai!*\nHindari angka bom rahasia! Ketik *.bom <angka 1-100>*.`,
    });
    return true;
  }

  // Tangani `.jawab <teks>` untuk family100 atau hangman
  if ((cmd === "jawab" || cmd === "jawabkata") && active) {
    const clean = normalizeKeywordText(arg);
    if (!clean) return false;
    if (active.type === "family100") {
      const idx = active.answers.findIndex((a, i) => !active.found[i] && normalizeKeywordText(a) === clean);
      if (idx < 0) return true;
      active.found[idx] = true;
      active.expiresAt = Date.now() + GAME_TTL_MS;
      const score = store.addGroupScore(groupJid, senderNum);
      const allFound = active.found.every(Boolean);
      if (allFound) {
        interactiveGames.delete(groupJid);
        await sock.sendMessage(groupJid, {
          text: `🎉 @${senderNum} menuntaskan semua jawaban Family 100! (+1 poin; total ${score})\n\n${formatFamily100Board(active)}`,
          mentions: [senderJid],
        });
      } else {
        await sock.sendMessage(groupJid, {
          text: `✅ @${senderNum} menemukan jawaban #${idx + 1}: *${active.answers[idx]}* (+1 poin; total ${score})\n\n${formatFamily100Board(active)}`,
          mentions: [senderJid],
        });
      }
      return true;
    }
    if (active.type === "hangman") {
      if (clean === normalizeKeywordText(active.word)) {
        interactiveGames.delete(groupJid);
        const score = store.addGroupScore(groupJid, senderNum);
        await sock.sendMessage(groupJid, {
          text: `🎉 Tepat, @${senderNum}! Katanya adalah *${active.word.toUpperCase()}*. (+1 poin; total ${score})`,
          mentions: [senderJid],
        });
      } else {
        await sock.sendMessage(groupJid, { text: `Belum tepat! Coba tebak per huruf dengan *.huruf <a-z>*.` });
      }
      return true;
    }
    if (active.type === "wordle" && /^[a-z]{5}$/i.test(clean)) {
      return handleInteractiveGroupGame(sock, groupJid, senderJid, `.wordle ${clean}`);
    }
  }

  return false;
}

module.exports = {
  handleInteractiveGroupGame,
  interactiveGames,
};
