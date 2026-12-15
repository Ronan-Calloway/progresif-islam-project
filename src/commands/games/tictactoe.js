/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const { Resvg } = require("@resvg/resvg-js");
const store = require("../../core/store.js");
const { numberFromJid, parseModerationTarget } = require("../../core/whatsapp.js");

const tttSessions = new Map();
const SESSION_TTL_MS = 5 * 60 * 1000;

const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function checkWinner(board) {
  for (const [a, b, c] of WIN_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a];
    }
  }
  if (board.every(Boolean)) return "DRAW";
  return null;
}

function chooseBotMove(board) {
  for (const mark of ["O", "X"]) {
    for (let i = 0; i < 9; i += 1) {
      if (!board[i]) {
        board[i] = mark;
        const win = checkWinner(board) === mark;
        board[i] = null;
        if (win) return i;
      }
    }
  }
  if (!board[4]) return 4;
  const corners = [0, 2, 6, 8].filter((i) => !board[i]);
  if (corners.length > 0) return corners[0];
  return board.findIndex((cell) => !cell);
}

function renderTicTacToeBoardPng(board) {
  const size = 420;
  const pad = 30;
  const cell = 120;
  const cellsSvg = board
    .map((val, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = pad + col * cell;
      const y = pad + row * cell;
      const cx = x + cell / 2;
      const cy = y + cell / 2;
      if (val === "X") {
        return (
          `<line x1="${x + 28}" y1="${y + 28}" x2="${x + cell - 28}" y2="${y + cell - 28}" stroke="#38bdf8" stroke-width="10" stroke-linecap="round"/>` +
          `<line x1="${x + cell - 28}" y1="${y + 28}" x2="${x + 28}" y2="${y + cell - 28}" stroke="#38bdf8" stroke-width="10" stroke-linecap="round"/>`
        );
      }
      if (val === "O") {
        return `<circle cx="${cx}" cy="${cy}" r="34" fill="none" stroke="#f472b6" stroke-width="10"/>`;
      }
      return `<text x="${cx}" y="${cy + 8}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="26" fill="#475569">${idx + 1}</text>`;
    })
    .join("");

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
    `<rect width="${size}" height="${size}" rx="22" fill="#0f172a"/>` +
    `<rect x="${pad}" y="${pad}" width="${cell * 3}" height="${cell * 3}" rx="12" fill="#1e293b" stroke="#334155" stroke-width="3"/>` +
    `<line x1="${pad + cell}" y1="${pad}" x2="${pad + cell}" y2="${pad + cell * 3}" stroke="#475569" stroke-width="3"/>` +
    `<line x1="${pad + cell * 2}" y1="${pad}" x2="${pad + cell * 2}" y2="${pad + cell * 3}" stroke="#475569" stroke-width="3"/>` +
    `<line x1="${pad}" y1="${pad + cell}" x2="${pad + cell * 3}" y2="${pad + cell}" stroke="#475569" stroke-width="3"/>` +
    `<line x1="${pad}" y1="${pad + cell * 2}" x2="${pad + cell * 3}" y2="${pad + cell * 2}" stroke="#475569" stroke-width="3"/>` +
    cellsSvg +
    `</svg>`;

  return new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng();
}

async function handleTicTacToeCommand(sock, groupJid, senderJid, text, message) {
  const trimmed = String(text || "").trim();
  const match = trimmed.match(/^\.(ttt|tictactoe|move)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;

  const arg = (match[2] || "").trim();
  const senderNum = numberFromJid(senderJid);
  const existing = tttSessions.get(groupJid);
  if (existing && existing.expiresAt <= Date.now()) {
    tttSessions.delete(groupJid);
  }

  if (/^(stop|batal|reset)$/i.test(arg)) {
    const active = tttSessions.get(groupJid);
    if (!active) {
      await sock.sendMessage(groupJid, { text: "Tidak ada permainan Tic-Tac-Toe yang sedang berjalan." });
      return true;
    }
    if (senderNum !== numberFromJid(active.playerX) && senderNum !== numberFromJid(active.playerO)) {
      await sock.sendMessage(groupJid, { text: "Hanya pemain yang sedang bertanding yang dapat membatalkan." });
      return true;
    }
    tttSessions.delete(groupJid);
    await sock.sendMessage(groupJid, { text: "Permainan Tic-Tac-Toe dibatalkan." });
    return true;
  }

  const slotMatch = arg.match(/^([1-9])$/);
  if (slotMatch) {
    const game = tttSessions.get(groupJid);
    if (!game) {
      await sock.sendMessage(groupJid, { text: "Belum ada sesi Tic-Tac-Toe. Mulai dengan *.ttt @lawan* atau *.ttt bot*." });
      return true;
    }
    const turnJid = game.turn === "X" ? game.playerX : game.playerO;
    if (senderNum !== numberFromJid(turnJid)) {
      await sock.sendMessage(groupJid, {
        text: `Sekarang giliran @${numberFromJid(turnJid)} (${game.turn}).`,
        mentions: [turnJid],
      });
      return true;
    }
    const idx = Number(slotMatch[1]) - 1;
    if (game.board[idx]) {
      await sock.sendMessage(groupJid, { text: `Kotak ${idx + 1} sudah terisi. Pilih nomor lain.` });
      return true;
    }

    game.board[idx] = game.turn;
    game.expiresAt = Date.now() + SESSION_TTL_MS;
    let outcome = checkWinner(game.board);

    if (!outcome && game.vsBot) {
      const botIdx = chooseBotMove(game.board);
      if (botIdx >= 0) {
        game.board[botIdx] = "O";
        outcome = checkWinner(game.board);
      }
      game.turn = "X";
    } else if (!outcome) {
      game.turn = game.turn === "X" ? "O" : "X";
    }

    const image = renderTicTacToeBoardPng(game.board);
    if (outcome === "DRAW") {
      tttSessions.delete(groupJid);
      await sock.sendMessage(groupJid, { image, mimetype: "image/png", caption: "🤝 Seri! Papan penuh tanpa pemenang." });
      return true;
    }
    if (outcome === "X" || outcome === "O") {
      tttSessions.delete(groupJid);
      if (outcome === "O" && game.vsBot) {
        await sock.sendMessage(groupJid, { image, mimetype: "image/png", caption: "🤖 Bot menang ronde ini!" });
        return true;
      }
      const winnerJid = outcome === "X" ? game.playerX : game.playerO;
      const winNum = numberFromJid(winnerJid);
      const total = store.addGroupScore(groupJid, winNum);
      await sock.sendMessage(groupJid, {
        image,
        mimetype: "image/png",
        caption: `🎉 @${winNum} (${outcome}) menang Tic-Tac-Toe! (+1 poin; total ${total})`,
        mentions: [winnerJid],
      });
      return true;
    }

    const nextJid = game.turn === "X" ? game.playerX : game.playerO;
    await sock.sendMessage(groupJid, {
      image,
      mimetype: "image/png",
      caption: `Giliran @${numberFromJid(nextJid)} (${game.turn}). Ketik *.ttt <1-9>*.`,
      mentions: [nextJid],
    });
    return true;
  }

  // Mulai game baru
  if (tttSessions.get(groupJid)) {
    await sock.sendMessage(groupJid, { text: "Permainan Tic-Tac-Toe masih berjalan. Ketik *.ttt <1-9>* untuk main atau *.ttt batal*." });
    return true;
  }

  const vsBot = /^bot$/i.test(arg);
  const opponentJid = vsBot ? "bot@s.whatsapp.net" : parseModerationTarget(arg, message);
  if (!opponentJid) {
    await sock.sendMessage(groupJid, { text: "Format: .ttt @lawan (atau *.ttt bot* untuk lawan bot)" });
    return true;
  }
  if (!vsBot && numberFromJid(opponentJid) === senderNum) {
    await sock.sendMessage(groupJid, { text: "Tidak bisa menantang diri sendiri; gunakan *.ttt bot* atau mention teman." });
    return true;
  }

  const board = Array(9).fill(null);
  const session = {
    board,
    playerX: senderJid,
    playerO: opponentJid,
    turn: "X",
    vsBot,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  tttSessions.set(groupJid, session);

  const image = renderTicTacToeBoardPng(board);
  await sock.sendMessage(groupJid, {
    image,
    mimetype: "image/png",
    caption: vsBot
      ? `🎮 *Tic-Tac-Toe vs Bot*\nKamu (X) jalan duluan! Ketik *.ttt <1-9>*.`
      : `🎮 *Tic-Tac-Toe*\n❌ @${senderNum} vs ⭕ @${numberFromJid(opponentJid)}\nGiliran @${senderNum} (X). Ketik *.ttt <1-9>*.`,
    mentions: vsBot ? [senderJid] : [senderJid, opponentJid],
  });
  return true;
}

module.exports = {
  checkWinner,
  handleTicTacToeCommand,
  renderTicTacToeBoardPng,
  tttSessions,
};
