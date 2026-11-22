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
const state = require("../../core/state.js");
const {
  canonicalParticipantJid,
  ensureParticipantActionSucceeded,
  numberFromJid,
} = require("../../core/whatsapp.js");
const {
  cleanupExpiredSessions,
  onNewJoinRequest,
  processQueuedVerifications,
} = require("./session.js");

async function pollAllGroups(sock) {
  if (store.isMonitoringPaused()) return;
  if (state.isPollingGroups) return;
  state.isPollingGroups = true;

  try {
    if (cfg.DRY_RUN) {
      for (const group of store.listGroups()) {
        try {
          const pending = await sock.groupRequestParticipantsList(group.jid);
          for (const request of pending) {
            const key = `${group.jid}:${request.jid}`;
            if (state.dryRunSeenRequests.has(key)) continue;
            state.dryRunSeenRequests.add(key);
            console.log(
              `[SIMULASI] Permintaan join terdeteksi: grup="${group.name}" ` +
                `peserta=${request.jid}; tidak membuat sesi atau mengirim DM.`
            );
          }
        } catch (error) {
          console.error(`[POLL] Gagal membaca permintaan grup "${group.name}":`, error?.message || "error tidak diketahui");
        }
      }
      return;
    }

    cleanupExpiredSessions();
    await processQueuedVerifications(sock);

    const groups = store.listGroups();
    for (const g of groups) {
      try {
        const pending = await sock.groupRequestParticipantsList(g.jid);
        for (const req of pending) {
          const requestJid = req.jid;
          if (!requestJid) continue;
          const participantJid = await canonicalParticipantJid(sock, requestJid);
          const number = numberFromJid(participantJid);
          const requestNumber = numberFromJid(requestJid);
          const seenKey = `${g.jid}:${number}`;
          const legacySeenKey = `${g.jid}:${requestNumber}`;

          const banRecord = store.getGroupBan(g.jid, number) ||
            (requestNumber !== number ? store.getGroupBan(g.jid, requestNumber) : null);
          if (banRecord) {
            const retryAfterMs = cfg.POLL_INTERVAL_MS;
            if (!banRecord.lastRejectedAt || Date.now() - banRecord.lastRejectedAt >= retryAfterMs) {
              try {
                const results = await sock.groupRequestParticipantsUpdate(g.jid, [requestJid], "reject");
                ensureParticipantActionSucceeded(results, "reject permintaan join");
                store.setGroupBan(g.jid, number, { ...banRecord, lastRejectedAt: Date.now() });
                console.log(`[MOD] Permintaan join ${number} ditolak karena diblokir di "${g.name}".`);
              } catch (error) {
                console.error(`[MOD] Gagal menolak permintaan join terblokir ${number}:`, error?.message || "error tidak diketahui");
              }
            }
            continue;
          }

          const sessions = store.getAllSessions().filter((item) =>
            ["menunggu_mulai", "tanya_open", "tanya_kuis", "menunggu_review"].includes(item.status)
          );
          let session = sessions.find((item) =>
            item.number === number || item.number === requestNumber || item.participantJid === requestJid
          );
          if (!session) {
            for (const item of sessions) {
              if (!item.participantJid) continue;
              if (numberFromJid(await canonicalParticipantJid(sock, item.participantJid)) === number) {
                session = item;
                break;
              }
            }
          }

          if (session && (
            session.number !== number ||
            !session.participantJid ||
            session.participantJid !== participantJid
          )) {
            const wasActive = store.getActiveSessionId(session.number) === session.id;
            if (wasActive && session.number !== number) store.clearActiveSessionId(session.number);
            session.number = number;
            session.participantJid = participantJid;
            store.setSession(session.id, session);
            if (wasActive) store.setActiveSessionId(number, session.id);
          }

          if (store.hasSeenRequest(seenKey) || store.hasSeenRequest(legacySeenKey)) continue;
          const handled = await onNewJoinRequest(sock, number, participantJid, g.jid, g.name);
          if (handled) {
            store.markRequestSeen(seenKey);
            if (legacySeenKey !== seenKey) store.markRequestSeen(legacySeenKey);
          }
        }
      } catch (err) {
        console.error(
          `Gagal cek permintaan join grup "${g.name}" (${g.jid}). Pastikan bot masih admin & mode approve aktif.`,
          err?.message || err
        );
      }
    }
  } finally {
    state.isPollingGroups = false;
  }
}

module.exports = {
  pollAllGroups,
};

