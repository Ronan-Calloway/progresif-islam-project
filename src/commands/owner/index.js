/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const { ownerTargetJid } = require("../../core/whatsapp.js");
const fs = require("fs/promises");
const path = require("path");
const { sendMenu } = require("../info/menu.js");
const { getGhostStats } = require("../../services/ghost-log.js");
const { handleOllamaCommand } = require("../ai/ollama.js");
const {
  handleAdminMenuCommand,
  handleApproveAdmin,
  handleDeleteAdmin,
  handleListAdmins,
  handlePendingAdmins,
  handleRejectAdmin,
} = require("./bot-admins.js");
const { handleBroadcastCommand } = require("./broadcast.js");
const {
  diagnoseRegisteredGroup,
  handleAddGroup,
  handleDelGroup,
  handleListGroup,
} = require("./groups.js");
const {
  handleBanListCommand,
  handleMonitoringToggle,
  handleStatusCommand,
} = require("./status.js");
const {
  handleCancelCommand,
  handleDecisionCommand,
  handlePendingCommand,
  handleReviewCommand,
} = require("./verification-admin.js");

const OWNER_ONLY_COMMANDS = new Set([
  ".broadcast",
  ".ollama",
  ".status",
  ".pause",
  ".resume",
  ".approveadmin",
  ".rejectadmin",
  ".deladmin",
  ".listadmin",
  ".pendingadmin",
  ".backup",
]);

async function handleScopedGroupAdminCommand(sock, cmd, arg, replyJid) {
  if (cmd === ".adminmenu") {
    await handleAdminMenuCommand(sock, replyJid);
    return true;
  }
  if (cmd === ".testgroup") {
    await diagnoseRegisteredGroup(sock, arg, replyJid);
    return true;
  }
  if (cmd === ".banlist") {
    await handleBanListCommand(sock, arg, replyJid);
    return true;
  }
  if (cmd === ".review") {
    await handleReviewCommand(sock, arg, replyJid);
    return true;
  }
  if (cmd === ".cancel") {
    await handleCancelCommand(sock, arg, replyJid);
    return true;
  }
  if (cmd === ".addgroup") {
    await handleAddGroup(sock, arg, replyJid);
    return true;
  }
  if (cmd === ".delgroup") {
    await handleDelGroup(sock, arg, replyJid);
    return true;
  }
  if (cmd === ".listgroup") {
    await handleListGroup(sock, replyJid);
    return true;
  }
  if (cmd === ".pending") {
    await handlePendingCommand(sock, replyJid);
    return true;
  }
  if (cmd === ".approve" || cmd === ".reject") {
    await handleDecisionCommand(sock, cmd, arg, replyJid);
    return true;
  }
  return false;
}

async function handleBotAdminCommand(sock, text, replyJid) {
  const [cmdRaw, ...rest] = text.split(/\s+/);
  const cmd = cmdRaw.toLowerCase();
  const arg = rest.join(" ").trim();

  if (OWNER_ONLY_COMMANDS.has(cmd)) {
    await sock.sendMessage(replyJid, {
      text: "⛔ Akses ditolak: perintah ini khusus Owner bot (hak Admin Bot hanya mencakup pengelolaan grup & moderasi).",
    });
    return true;
  }

  return handleScopedGroupAdminCommand(sock, cmd, arg, replyJid);
}

async function handleOwnerCommand(sock, text, replyJid = ownerTargetJid()) {
  const [cmdRaw, ...rest] = text.split(/\s+/);
  const cmd = cmdRaw.toLowerCase();
  const arg = rest.join(" ").trim();

  if (cmd === ".menu") {
    await sendMenu(sock, replyJid);
    return true;
  }
  if (cmd === ".broadcast") {
    await handleBroadcastCommand(sock, arg);
    return true;
  }
  if (cmd === ".ollama") {
    await handleOllamaCommand(sock, arg);
    return true;
  }
  if (cmd === ".status") {
    await handleStatusCommand(sock);
    return true;
  }
  if (cmd === ".pause" || cmd === ".resume") {
    await handleMonitoringToggle(sock, cmd === ".pause");
    return true;
  }
  if (cmd === ".approveadmin") {
    await handleApproveAdmin(sock, arg, replyJid);
    return true;
  }
  if (cmd === ".rejectadmin") {
    await handleRejectAdmin(sock, arg, replyJid);
    return true;
  }
  if (cmd === ".deladmin") {
    await handleDeleteAdmin(sock, arg, replyJid);
    return true;
  }
  if (cmd === ".listadmin") {
    await handleListAdmins(sock, replyJid);
    return true;
  }
  if (cmd === ".pendingadmin") {
    await handlePendingAdmins(sock, replyJid);
    return true;
  }
  if (cmd === ".backup") {
    const dataPath = path.resolve(__dirname, "../../../data.json");
    try {
      const buf = await fs.readFile(dataPath);
      const stamp = new Date().toISOString().slice(0, 10);
      const stats = getGhostStats();
      await sock.sendMessage(replyJid, {
        document: buf,
        mimetype: "application/json",
        fileName: `data-backup-${stamp}.json`,
        caption: `💾 *Backup data.json (${stamp})*\n• Ukuran: ${(buf.length / 1024).toFixed(1)} KB\n• Cache Ghost RAM: ${stats.ramCount}/${stats.ramCap}`,
      });
    } catch (err) {
      await sock.sendMessage(replyJid, { text: `Gagal membaca data.json untuk backup: ${err?.message || "file belum ada"}` });
    }
    return true;
  }

  return handleScopedGroupAdminCommand(sock, cmd, arg, replyJid);
}

module.exports = {
  OWNER_ONLY_COMMANDS,
  handleBotAdminCommand,
  handleOwnerCommand,
};

