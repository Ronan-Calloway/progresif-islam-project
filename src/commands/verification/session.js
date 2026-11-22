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
const { pickRandom } = require("../../core/text.js");
const {
  ensureParticipantActionSucceeded,
  jidFromNumber,
  ownerTargetJid,
  participantTargetJid,
} = require("../../core/whatsapp.js");

function buildQuestionSet() {
  const openQuestions = ["identitas", "motivasi", "tujuan"].map((key) => {
    const variant = pickRandom(cfg.OPEN_QUESTION_POOL[key]);
    return { key, text: variant.text, minLength: variant.minLength };
  });
  return { openQuestions };
}

function formatOpenQuestion(session) {
  const idx = session.step;
  const q = session.questionSet.openQuestions[idx];
  const nomor = idx + 1;
  return `${nomor}️⃣ ${q.text.replaceAll("{groupName}", session.groupName)}`;
}

function hasOutstandingSession(number) {
  return store.getAllSessions().some(
    (session) =>
      session.number === number &&
      ["menunggu_mulai", "tanya_open", "tanya_kuis", "menunggu_review"].includes(session.status)
  );
}

async function startVerificationSession(sock, number, participantJid, groupJid, groupName) {
  const now = Date.now();
  if (
    !store.canSendVerification(
      number,
      now,
      cfg.VERIFICATION_GLOBAL_COOLDOWN_MS,
      cfg.VERIFICATION_NUMBER_COOLDOWN_MS
    )
  ) {
    return false;
  }

  const id = store.nextSessionId();
  const session = {
    id,
    groupJid,
    groupName,
    number,
    participantJid,
    status: "menunggu_mulai",
    answers: {},
    step: 0,
    createdAt: Date.now(),
    questionSet: buildQuestionSet(),
  };
  store.setSession(id, session);
  store.setActiveSessionId(number, id);
  store.setVerificationStatus(number, groupJid, "menunggu_mulai", id, groupName);
  store.markVerificationSent(number, now);

  await sock.sendMessage(participantJid, { text: cfg.WELCOME_TEMPLATE(groupName) });
  console.log(`📨 [#${id}] Verifikasi dimulai untuk ${number} -> grup "${groupName}"`);
  return true;
}

async function processQueuedVerifications(sock) {
  for (const number of store.listQueuedNumbers()) {
    if (hasOutstandingSession(number)) continue;
    const next = store.popQueue(number);
    if (!next) continue;

    const started = await startVerificationSession(
      sock,
      number,
      next.participantJid || jidFromNumber(number),
      next.groupJid,
      next.groupName
    );
    if (!started) store.pushQueue(number, next);
    else return;
  }
}

async function onNewJoinRequest(sock, number, participantJid, groupJid, groupName) {
  const existingSession = store.getAllSessions().find(
    (session) =>
      session.number === number &&
      ["menunggu_mulai", "tanya_open", "tanya_kuis", "menunggu_review"].includes(session.status)
  );

  if (existingSession?.groupJid === groupJid) {
    if (!existingSession.participantJid) {
      existingSession.participantJid = participantJid;
      store.setSession(existingSession.id, existingSession);
    }
    return true;
  }

  if (existingSession || store.hasQueuedGroup(number, groupJid)) {
    if (!store.hasQueuedGroup(number, groupJid)) {
      store.pushQueue(number, { participantJid, groupJid, groupName });
    }
    return true;
  }

  return startVerificationSession(sock, number, participantJid, groupJid, groupName);
}

// Bersihkan sesi yang kelamaan nggak dijawab, biar antrean orang itu jalan lagi.
function cleanupExpiredSessions() {
  const now = Date.now();
  const activeStatuses = ["menunggu_mulai", "tanya_open", "tanya_kuis"];

  for (const session of store.getAllSessions()) {
    if (!activeStatuses.includes(session.status)) continue;
    if (now - session.createdAt < cfg.SESSION_TIMEOUT_MS) continue;

    console.log(`⌛ [#${session.id}] Sesi ${session.number} kedaluwarsa, dibersihkan.`);
    store.setVerificationStatus(
      session.number,
      session.groupJid,
      "kedaluwarsa",
      session.id,
      session.groupName
    );
    store.deleteSession(session.id);
    store.clearActiveSessionId(session.number);
    store.clearSeenRequest(`${session.groupJid}:${session.number}`);
  }
}

async function finishVerification(sock, session) {
  session.status = "menunggu_review";
  delete session.skor;
  delete session.rekomendasi;
  store.setSession(session.id, session);
  store.setVerificationStatus(
    session.number,
    session.groupJid,
    "menunggu_review",
    session.id,
    session.groupName
  );
  store.clearActiveSessionId(session.number);

  await sock.sendMessage(participantTargetJid(session), { text: cfg.MSG_SUBMITTED });

  const rekap =
    `📋 *Verifikasi baru* (ID #${session.id})\n\n` +
    `*Grup:* ${session.groupName}\n` +
    `*Nomor:* wa.me/${session.number}\n\n` +
    `*Identitas:* ${session.answers.identitas}\n` +
    `*Motivasi:* ${session.answers.motivasi}\n` +
    `*Tujuan bergabung:* ${session.answers.tujuan}\n\n` +
    `Balas dengan:\n.approve ${session.id}\n.reject ${session.id}`;

  await sock.sendMessage(ownerTargetJid(), { text: rekap });
  console.log(`📥 [#${session.id}] Selesai dijawab, menunggu review owner.`);
}

async function handleUserMessage(sock, number, text) {
  const sessionId = store.getActiveSessionId(number);
  if (!sessionId) return; // bukan bagian dari flow verifikasi manapun saat ini

  const session = store.getSession(sessionId);
  if (!session) {
    store.clearActiveSessionId(number);
    return;
  }
  const recipientJid = participantTargetJid(session);

  if (["menunggu_mulai", "tanya_open"].includes(session.status)) {
    const questionKeys = session.questionSet?.openQuestions?.map((question) => question.key).join(":");
    if (questionKeys !== "identitas:motivasi:tujuan") {
      session.answers.tujuan ||= session.answers.minat;
      delete session.answers.minat;
      session.questionSet = buildQuestionSet();
      store.setSession(session.id, session);
    }
  }

  if (session.status === "tanya_kuis") {
    session.answers.tujuan ||= session.answers.minat || "Belum dijawab";
    delete session.answers.minat;
    delete session.answers.kuis;
    await finishVerification(sock, session);
    return;
  }

  if (session.status === "menunggu_mulai") {
    if (text.toLowerCase() !== ".mulai") {
      await sock.sendMessage(recipientJid, {
        text: "Ketik *.mulai* dulu ya untuk memulai proses verifikasi 🙏",
      });
      return;
    }
    session.status = "tanya_open";
    session.step = 0;
    store.setSession(session.id, session);
    store.setVerificationStatus(
      session.number,
      session.groupJid,
      "sedang_verifikasi",
      session.id,
      session.groupName
    );
    await sock.sendMessage(recipientJid, { text: formatOpenQuestion(session) });
    return;
  }

  if (session.status === "tanya_open") {
    const q = session.questionSet.openQuestions[session.step];
    if (text.length < q.minLength) {
      await sock.sendMessage(recipientJid, {
        text: `Jawaban kamu kayaknya masih terlalu singkat 🙏 Coba dijelaskan sedikit lebih lengkap ya.\n\n${formatOpenQuestion(session)}`,
      });
      return;
    }

    session.answers[q.key] = text;
    session.step += 1;

    if (session.step < session.questionSet.openQuestions.length) {
      store.setSession(session.id, session);
      await sock.sendMessage(recipientJid, { text: formatOpenQuestion(session) });
    } else {
      await finishVerification(sock, session);
    }
  }
}

async function approveSession(sock, session) {
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Tidak menyetujui #${session.id} ke grup "${session.groupName}".`);
    return false;
  }
  try {
    const results = await sock.groupRequestParticipantsUpdate(
      session.groupJid,
      [participantTargetJid(session)],
      "approve"
    );
    ensureParticipantActionSucceeded(results, "approve");
    await sock.sendMessage(participantTargetJid(session), {
      text: cfg.MSG_APPROVED_TEMPLATE(session.groupName),
    });
    store.setVerificationStatus(
      session.number,
      session.groupJid,
      "diterima",
      session.id,
      session.groupName
    );
    store.deleteSession(session.id);
    store.clearSeenRequest(`${session.groupJid}:${session.number}`);
    console.log(`✅ [#${session.id}] ${session.number} disetujui masuk "${session.groupName}".`);
    return true;
  } catch (err) {
    console.error("Gagal approve:", err?.message || err);
    return false;
  }
}

async function rejectSession(sock, session) {
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Tidak menolak #${session.id} dari grup "${session.groupName}".`);
    return false;
  }
  try {
    const results = await sock.groupRequestParticipantsUpdate(
      session.groupJid,
      [participantTargetJid(session)],
      "reject"
    );
    ensureParticipantActionSucceeded(results, "reject");
    await sock.sendMessage(participantTargetJid(session), { text: cfg.MSG_REJECTED });
    store.setVerificationStatus(
      session.number,
      session.groupJid,
      "ditolak",
      session.id,
      session.groupName
    );
    store.deleteSession(session.id);
    store.clearSeenRequest(`${session.groupJid}:${session.number}`);
    console.log(`❌ [#${session.id}] ${session.number} ditolak dari "${session.groupName}".`);
    return true;
  } catch (err) {
    console.error("Gagal reject:", err?.message || err);
    return false;
  }
}

module.exports = {
  approveSession,
  buildQuestionSet,
  cleanupExpiredSessions,
  finishVerification,
  formatOpenQuestion,
  handleUserMessage,
  hasOutstandingSession,
  onNewJoinRequest,
  processQueuedVerifications,
  rejectSession,
  startVerificationSession,
};

