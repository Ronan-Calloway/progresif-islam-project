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
const { ensureParticipantActionSucceeded, isGroupAdmin, numberFromJid } = require("../../core/whatsapp.js");
const { matchModerationKeywords } = require("../../services/moderation-rules.js");
const { classifyTargetedAbuse } = require("../../services/ollama.js");

async function getModerationReason(text, fetchImpl = globalThis.fetch) {
  const localReason = matchModerationKeywords(text, cfg);
  if (!store.getOllamaModerationEnabled(cfg.OLLAMA_MODERATION_ENABLED)) return localReason;

  const localScore = Number(localReason?.match(/skor (\d+)/i)?.[1] || 0);
  if (localScore >= cfg.OLLAMA_RULE_OVERRIDE_SCORE) return localReason;
  if (state.aiRequestInFlight) return localReason;

  state.aiRequestInFlight = true;
  try {
    const decision = await classifyTargetedAbuse(text, cfg, fetchImpl);
    if (decision.confidence < cfg.OLLAMA_MODERATION_CONFIDENCE_THRESHOLD) return localReason;
    if (!decision.violation) return null;
    return `AI moderation: ${decision.category} (confidence ${decision.confidence.toFixed(2)})`;
  } catch (error) {
    if (Date.now() - state.lastOllamaFailureLogAt >= 60_000) {
      console.warn(`[OLLAMA] Moderation AI unavailable; using local rules: ${error?.message || "error tidak diketahui"}`);
      state.lastOllamaFailureLogAt = Date.now();
    }
    return localReason;
  } finally {
    state.aiRequestInFlight = false;
  }
}

async function issueWarning(sock, group, participantJid, reason, source) {
  const number = numberFromJid(participantJid);
  const warningCount = store.getWarningCount(group.jid, number) + 1;
  const shouldRemove = warningCount >= cfg.MAX_WARNINGS_BEFORE_KICK;
  console.log(
    `[MOD] Peringatan ${warningCount}/${cfg.MAX_WARNINGS_BEFORE_KICK} untuk ${number} ` +
      `di "${group.name}" (sumber=${source}).${shouldRemove ? " Batas tercapai; mengeluarkan anggota." : ""}`
  );

  await sock.sendMessage(group.jid, {
    text: `⚠️ @${number}, peringatan ${warningCount}/${cfg.MAX_WARNINGS_BEFORE_KICK}${reason ? ` (${reason})` : ""}.` +
      (shouldRemove ? " Batas peringatan tercapai; anggota akan dikeluarkan." : ""),
    mentions: [participantJid],
  });
  store.addWarning(group.jid, number);

  if (!shouldRemove || cfg.MODERATION_KICK_ON_THRESHOLD === false) return;
  try {
    const results = await sock.groupParticipantsUpdate(group.jid, [participantJid], "remove");
    ensureParticipantActionSucceeded(results, "kick");
    await sock.sendMessage(group.jid, {
      text: `@${number} dikeluarkan setelah mencapai batas peringatan.`,
      mentions: [participantJid],
    });
  } catch (error) {
    console.error(`[MOD] Gagal mengeluarkan ${number} setelah warning:`, error?.message || "error tidak diketahui");
  }
}

async function moderateMatchedMessage(sock, group, senderJid, message, text, reason) {
  if (!reason) return;

  if (cfg.MODERATION_ADMIN_EXEMPT && await isGroupAdmin(sock, group.jid, senderJid)) return;

  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI][MOD] Pesan cocok aturan ${reason} di grup "${group.name}" dari ${senderJid}; rencana: hapus pesan dan beri warning.`);
    return;
  }

  if (cfg.MODERATION_DELETE_MATCHED_MESSAGES !== false && message?.key) {
    try {
      await sock.sendMessage(group.jid, { delete: message.key });
    } catch (error) {
      console.error(`[MOD] Gagal menghapus pesan di "${group.name}":`, error?.message || "error tidak diketahui");
    }
  }
  if (cfg.MODERATION_WARN_ON_MATCH !== false) {
    await issueWarning(sock, group, senderJid, reason, "sensor otomatis");
  }
}

module.exports = {
  getModerationReason,
  issueWarning,
  moderateMatchedMessage,
};

