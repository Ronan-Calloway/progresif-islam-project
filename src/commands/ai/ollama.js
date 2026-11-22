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
const { ownerTargetJid } = require("../../core/whatsapp.js");
const { classifyTargetedAbuse, getOllamaStatus } = require("../../services/ollama.js");

async function handleOllamaCommand(sock, action, fetchImpl = globalThis.fetch) {
  const ownerJid = ownerTargetJid();
  const requestedAction = action.trim().toLowerCase() || "status";

  if (requestedAction === "off") {
    store.setOllamaModerationEnabled(false);
    await sock.sendMessage(ownerJid, { text: "Moderasi AI Ollama dimatikan; matcher lokal tetap aktif." });
    return true;
  }

  if (requestedAction === "reset") {
    store.resetOllamaModerationEnabled();
    await sock.sendMessage(ownerJid, {
      text: `Pengaturan Ollama kembali mengikuti config: ${cfg.OLLAMA_MODERATION_ENABLED ? "aktif" : "nonaktif"}.`,
    });
    return true;
  }

  const moderationModel = cfg.OLLAMA_MODERATION_MODEL || cfg.OLLAMA_MODEL;
  const status = await getOllamaStatus(cfg, fetchImpl, moderationModel);
  const enabled = store.getOllamaModerationEnabled(cfg.OLLAMA_MODERATION_ENABLED);
  if (requestedAction === "on") {
    if (!status.available || !status.modelInstalled) {
      await sock.sendMessage(ownerJid, {
        text: `Belum diaktifkan. Ollama ${status.available ? "tersambung tetapi model belum terpasang" : "tidak dapat dijangkau"}: ${moderationModel}.`,
      });
      return true;
    }
    store.setOllamaModerationEnabled(true);
    await sock.sendMessage(ownerJid, { text: `Moderasi AI aktif memakai ${moderationModel}.` });
    return true;
  }

  if (requestedAction === "test") {
    if (!status.available || !status.modelInstalled) {
      await sock.sendMessage(ownerJid, {
        text: `Uji gagal: Ollama/model moderasi ${moderationModel} tidak tersedia.`,
      });
      return true;
    }
    try {
      const result = await classifyTargetedAbuse("Ancaman dan hinaan rasis terhadap anggota", cfg, fetchImpl);
      await sock.sendMessage(ownerJid, {
        text: `Uji ${moderationModel}: ${result.violation ? "terdeteksi" : "tidak terdeteksi"} (${result.category}, confidence ${result.confidence.toFixed(2)}).`,
      });
    } catch (error) {
      await sock.sendMessage(ownerJid, { text: `Uji Ollama gagal: ${error?.message || "error tidak diketahui"}` });
    }
    return true;
  }

  if (requestedAction !== "status") {
    await sock.sendMessage(ownerJid, { text: "Format: .ollama status|on|off|reset|test" });
    return true;
  }

  await sock.sendMessage(ownerJid, {
    text:
      `Moderasi Ollama: ${enabled ? "aktif" : "nonaktif"}\n` +
      `Model moderasi: ${moderationModel} (${status.modelInstalled ? "terpasang" : "belum terpasang"})\n` +
      `Model matematika: ${cfg.OLLAMA_MODEL} (${status.mathModelInstalled ? "terpasang" : "belum terpasang"})\n` +
      `Endpoint lokal: ${cfg.OLLAMA_BASE_URL}\n` +
      `Service: ${status.available ? "tersambung" : "tidak tersambung"}`,
  });
  return true;
}

module.exports = {
  handleOllamaCommand,
};

