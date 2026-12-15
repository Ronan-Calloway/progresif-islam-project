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
const { normalizeKeywordText } = require("../../core/text.js");
const { isBotAdminJid, isGroupAdmin, numberFromJid } = require("../../core/whatsapp.js");

function formatGroupPoll(poll) {
  const options = poll.options.map((option, index) => `${index + 1}. ${option}`).join("\n");
  const remainingMinutes = Math.max(1, Math.ceil((poll.expiresAt - Date.now()) / 60_000));
  return `📊 *Polling grup*\n${poll.question}\n\n${options}\n\nPilih dengan *.vote <nomor>*. Satu suara per orang; suara dapat diubah. Berakhir dalam sekitar ${remainingMinutes} menit.`;
}

function formatGroupPollResults(poll) {
  const counts = poll.options.map(() => 0);
  for (const vote of Object.values(poll.votes || {})) {
    if (Number.isInteger(vote) && vote >= 0 && vote < counts.length) counts[vote] += 1;
  }
  const totalVotes = counts.reduce((sum, count) => sum + count, 0);
  const options = poll.options
    .map((option, index) => `${index + 1}. ${option} — ${counts[index]} suara`)
    .join("\n");
  const closed = poll.closedAt || poll.expiresAt <= Date.now();
  return `📊 *${closed ? "Hasil polling" : "Hasil sementara"}*\n${poll.question}\n\n${options}\n\nTotal suara: ${totalVotes}${closed ? " (ditutup)" : ""}`;
}

async function startGroupPoll(sock, group, senderJid, text) {
  const groupJid = group.jid;
  const currentPoll = store.getGroupPoll(groupJid);
  if (currentPoll && !currentPoll.closedAt && currentPoll.expiresAt > Date.now()) {
    await sock.sendMessage(groupJid, { text: "Polling masih aktif. Gunakan .hasilpoll untuk melihat hasil sementara." });
    return;
  }

  const body = text.replace(/^\.poll\b/i, "").trim();
  const separatorIndex = body.indexOf("|");
  if (separatorIndex < 0) {
    await sock.sendMessage(groupJid, {
      text: ".poll <pertanyaan> | <opsi 1>; <opsi 2> [; opsi 3...]",
    });
    return;
  }

  const question = body.slice(0, separatorIndex).trim();
  const options = body.slice(separatorIndex + 1).split(";").map((option) => option.trim()).filter(Boolean);
  const normalizedOptions = options.map(normalizeKeywordText);
  const hasDuplicateOptions = new Set(normalizedOptions).size !== normalizedOptions.length;
  if (
    !question || question.length > 180 ||
    options.length < cfg.GROUP_POLL_MIN_OPTIONS ||
    options.length > cfg.GROUP_POLL_MAX_OPTIONS ||
    options.some((option) => option.length > 60) ||
    hasDuplicateOptions
  ) {
    await sock.sendMessage(groupJid, {
      text: `Polling perlu pertanyaan (maks. 180 karakter) dan ${cfg.GROUP_POLL_MIN_OPTIONS}-${cfg.GROUP_POLL_MAX_OPTIONS} opsi unik (maks. 60 karakter per opsi).`,
    });
    return;
  }

  const cooldownLeft =
    cfg.GROUP_POLL_COOLDOWN_MS -
    (Date.now() - store.getGroupPollLastStartedAt(groupJid));
  if (cooldownLeft > 0) {
    await sock.sendMessage(groupJid, {
      text: `Polling baru bisa dibuat sekitar ${Math.ceil(cooldownLeft / 60_000)} menit lagi.`,
    });
    return;
  }

  const poll = {
    question,
    options,
    votes: {},
    creatorNumber: senderJid ? numberFromJid(senderJid) : null,
    createdAt: Date.now(),
    expiresAt: Date.now() + cfg.GROUP_POLL_DURATION_MS,
    closedAt: null,
  };
  store.setGroupPoll(groupJid, poll);
  store.markGroupPollStarted(groupJid, poll.createdAt);
  await sock.sendMessage(groupJid, { text: formatGroupPoll(poll) });
}

async function castGroupPollVote(sock, groupJid, senderJid, text) {
  const poll = store.getGroupPoll(groupJid);
  if (!poll) {
    await sock.sendMessage(groupJid, { text: "Belum ada polling aktif. Buat dengan .poll <pertanyaan> | opsi 1; opsi 2." });
    return;
  }
  if (poll.closedAt || poll.expiresAt <= Date.now()) {
    if (!poll.closedAt) {
      poll.closedAt = poll.expiresAt;
      store.setGroupPoll(groupJid, poll);
    }
    await sock.sendMessage(groupJid, { text: "Polling sudah ditutup. Gunakan .hasilpoll untuk melihat hasil." });
    return;
  }
  const match = text.trim().match(/^\.vote\s+(\d+)$/i);
  if (!match || !senderJid) {
    await sock.sendMessage(groupJid, { text: `Format: .vote <1-${poll.options.length}>` });
    return;
  }
  const optionIndex = Number(match[1]) - 1;
  if (optionIndex < 0 || optionIndex >= poll.options.length) {
    await sock.sendMessage(groupJid, { text: `Pilih nomor opsi 1-${poll.options.length}.` });
    return;
  }

  const number = numberFromJid(senderJid);
  const previousVote = poll.votes[number];
  poll.votes[number] = optionIndex;
  store.setGroupPoll(groupJid, poll);
  await sock.sendMessage(groupJid, {
    text: previousVote === undefined
      ? `Suara kamu tercatat untuk opsi ${optionIndex + 1}.`
      : previousVote === optionIndex
        ? `Suaramu tetap di opsi ${optionIndex + 1}.`
        : `Suaramu diperbarui ke opsi ${optionIndex + 1}.`,
    mentions: [senderJid],
  });
}

async function handlePollResults(sock, groupJid) {
  const poll = store.getGroupPoll(groupJid);
  await sock.sendMessage(groupJid, {
    text: poll ? formatGroupPollResults(poll) : "Belum ada polling di grup ini.",
  });
}

async function closeGroupPoll(sock, group, senderJid, senderIsOwner) {
  const poll = store.getGroupPoll(group.jid);
  if (!poll || poll.closedAt) {
    await sock.sendMessage(group.jid, { text: "Tidak ada polling aktif yang bisa ditutup." });
    return;
  }
  const senderNumber = senderJid ? numberFromJid(senderJid) : null;
  const canClose =
    senderIsOwner ||
    senderNumber === poll.creatorNumber ||
    (await isBotAdminJid(sock, senderJid)) ||
    (await isGroupAdmin(sock, group.jid, senderJid));
  if (!canClose) {
    await sock.sendMessage(group.jid, { text: "Hanya pembuat polling, admin grup, atau owner yang bisa menutup polling." });
    return;
  }
  poll.closedAt = Date.now();
  store.setGroupPoll(group.jid, poll);
  await sock.sendMessage(group.jid, { text: formatGroupPollResults(poll) });
}

module.exports = {
  castGroupPollVote,
  closeGroupPoll,
  formatGroupPoll,
  formatGroupPollResults,
  handlePollResults,
  startGroupPoll,
};

