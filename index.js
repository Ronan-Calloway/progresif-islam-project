/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

/**
 * BOT VERIFIKASI ANGGOTA - RONAN CALLOWAY (multi-grup, universal)
 * -------------------------------------------------------------------
 * Entry point tipis: menginisialisasi koneksi Baileys, meneruskan event
 * ke handler modular di src/handlers/, dan mengekspor helper utama.
 *
 * Menjalankan:
 *   npm install
 *   npm start   -> scan QR pakai nomor yang mau jadi bot
 */

const path = require("path");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} = require("@whiskeysockets/baileys");
const pino = require("pino");
const qrcode = require("qrcode-terminal");

const cfg = require("./config.js");
const store = require("./src/core/store.js");
const {
  extractText,
  installMessageGuard,
  isConfiguredOwnerJid,
  privateSenderNumber,
  shouldIgnorePrivateMessage,
  wasBotGeneratedMessage,
} = require("./src/core/whatsapp.js");
const { searchJournalArticles } = require("./src/services/journal.js");
const { MENU_TEXT, sendMenu } = require("./src/commands/info/menu.js");
const { handleServerInfoCommand } = require("./src/commands/info/serverinfo.js");
const { handleMathAiChat } = require("./src/commands/ai/mathai.js");
const { handleProviderAiChat, handleResetAiCommand } = require("./src/commands/ai/providers.js");
const { handleImageCommand } = require("./src/commands/ai/image.js");
const { handleImageToSkinCommand } = require("./src/commands/ai/image-to-skin.js");
const { handleOllamaCommand } = require("./src/commands/ai/ollama.js");
const { handleMp3Command } = require("./src/commands/utilities/mp3.js");
const { handleOcrCommand } = require("./src/commands/utilities/ocr.js");
const { handleKbbiCommand, handleWikiCommand } = require("./src/commands/utilities/reference.js");
const { handleQuranCommand, handleSholatCommand } = require("./src/commands/utilities/islamic.js");
const { handleAudioStickerCommand, handleStickerCommand } = require("./src/commands/utilities/sticker.js");
const { handleTranscribeCommand } = require("./src/commands/utilities/transcribe.js");
const { handleTranslateCommand } = require("./src/commands/utilities/translate.js");
const { createGroupGame, handleGameAnswer } = require("./src/commands/games/game.js");
const { handlePrivateGroupFeedback } = require("./src/commands/community/feedback.js");
const { handleGroupNoteCommand } = require("./src/commands/community/notes.js");
const { handleGroupModerationCommand } = require("./src/commands/moderation/actions.js");
const { getModerationReason } = require("./src/commands/moderation/auto-moderation.js");
const { buildQuestionSet, handleUserMessage } = require("./src/commands/verification/session.js");
const { pollAllGroups } = require("./src/commands/verification/poller.js");
const { processDueReminders } = require("./src/commands/utilities/quick-tools.js");
const { handleVerificationStatus } = require("./src/commands/verification/status.js");
const { extractWhatsAppInviteCode } = require("./src/commands/owner/groups.js");
const { handleBotAdminCommand, handleOwnerCommand } = require("./src/commands/owner/index.js");
const { handleGroupMessage } = require("./src/handlers/group-message.js");
const { handlePrivateMessage } = require("./src/handlers/private-message.js");
const { handleGroupParticipantsUpdate } = require("./src/handlers/group-participants.js");
const { recordGhostMessage } = require("./src/services/ghost-log.js");
const { handleMessagesUpdateForGhost } = require("./src/commands/moderation/ghost.js");
const { handleIncomingCalls } = require("./src/services/wa-presence.js");

const logger = pino({ level: "silent" }); // ganti ke "info" untuk debug baileys
let pollTimer = null;

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState(path.join(__dirname, "auth_session"));
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger,
    printQRInTerminal: false,
  });
  installMessageGuard(sock);

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log("\nScan QR code ini dengan nomor yang mau dipakai jadi bot:\n");
      qrcode.generate(qr, { small: true });
    }

    if (connection === "close") {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      const reason = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = reason !== DisconnectReason.loggedOut;
      console.log("Koneksi terputus. Reconnect?", shouldReconnect);
      if (shouldReconnect) startBot();
    } else if (connection === "open") {
      console.log("✅ Bot terhubung ke WhatsApp.");
      console.log(`👑 Owner terdaftar: ${cfg.OWNER_NUMBER}`);
      const groups = store.listGroups();
      console.log(`📋 Grup terdaftar saat ini: ${groups.length}`);
      console.log(`🧪 Mode simulasi: ${cfg.DRY_RUN ? "aktif, tidak ada aksi/pesan keluar" : "mati"}`);
      pollAllGroups(sock);
      processDueReminders(sock);
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(() => {
        pollAllGroups(sock);
        processDueReminders(sock);
      }, cfg.POLL_INTERVAL_MS);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    for (const msg of messages || []) {
      if (!msg?.message && !msg?.key?.isViewOnce) continue;

      const remoteJid = msg.key.remoteJid;
      if (!remoteJid) continue;
      if (wasBotGeneratedMessage(msg)) continue;

      // Selalu rekam pesan masuk ke .ghost (termasuk pesan ViewOnce atau append/retry)
      try {
        await recordGhostMessage(msg);
      } catch (err) {
        console.error("[GHOST] Gagal merekam pesan:", err?.message || err);
      }

      if (!msg.message) continue;
      if (shouldIgnorePrivateMessage(sock, remoteJid, msg.key.fromMe)) continue;

      if (remoteJid.endsWith("@g.us")) {
        if (type !== "notify") continue;
        const text = extractText(msg);
        if (text) {
          const senderJid = msg.key.participantPn || msg.key.participantAlt || msg.key.participant;
          await handleGroupMessage(
            sock,
            remoteJid,
            senderJid,
            text.trim(),
            msg,
            isConfiguredOwnerJid(msg.key.participantPn, msg.key.participantAlt, msg.key.participant)
          );
        }
        continue;
      }

      await handlePrivateMessage(sock, msg);
    }
  });

  sock.ev.on("group-participants.update", (update) => handleGroupParticipantsUpdate(sock, update));
  sock.ev.on("messages.update", async (updates) => {
    for (const item of updates || []) {
      if (item?.update?.message && item?.key?.id && item?.key?.remoteJid) {
        await recordGhostMessage({ key: item.key, message: item.update.message });
      }
    }
    await handleMessagesUpdateForGhost(sock, updates);
  });
  sock.ev.on("call", (calls) => handleIncomingCalls(sock, calls));
}

if (require.main === module) {
  startBot().catch((err) => console.error("Gagal menjalankan bot:", err));
}

module.exports = {
  MENU_TEXT,
  buildQuestionSet,
  createGroupGame,
  handleGameAnswer,
  handleGroupMessage,
  handleGroupModerationCommand,
  handleMathAiChat,
  handleProviderAiChat,
  handleResetAiCommand,
  handleImageCommand,
  handleImageToSkinCommand,
  handleMp3Command,
  handleOcrCommand,
  handleWikiCommand,
  handleKbbiCommand,
  handleQuranCommand,
  handleSholatCommand,
  handleAudioStickerCommand,
  handleStickerCommand,
  handleTranscribeCommand,
  handleTranslateCommand,
  handleVerificationStatus,
  handleOllamaCommand,
  handleUserMessage,
  handleBotAdminCommand,
  handleOwnerCommand,
  handlePrivateGroupFeedback,
  handleGroupNoteCommand,
  extractWhatsAppInviteCode,
  installMessageGuard,
  sendMenu,
  handleServerInfoCommand,
  pollAllGroups,
  getModerationReason,
  privateSenderNumber,
  wasBotGeneratedMessage,
  searchJournalArticles,
  shouldIgnorePrivateMessage,
};
