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
const { sendMenu } = require("../info/menu.js");
const { handleOllamaCommand } = require("../ai/ollama.js");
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

async function handleOwnerCommand(sock, text) {
  const [cmdRaw, ...rest] = text.split(/\s+/);
  const cmd = cmdRaw.toLowerCase();
  const arg = rest.join(" ").trim();

  if (cmd === ".menu") {
    await sendMenu(sock, ownerTargetJid());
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
  if (cmd === ".testgroup") {
    await diagnoseRegisteredGroup(sock, arg);
    return true;
  }
  if (cmd === ".banlist") {
    await handleBanListCommand(sock, arg);
    return true;
  }
  if (cmd === ".review") {
    await handleReviewCommand(sock, arg);
    return true;
  }
  if (cmd === ".cancel") {
    await handleCancelCommand(sock, arg);
    return true;
  }
  if (cmd === ".addgroup") {
    await handleAddGroup(sock, arg);
    return true;
  }
  if (cmd === ".delgroup") {
    await handleDelGroup(sock, arg);
    return true;
  }
  if (cmd === ".listgroup") {
    await handleListGroup(sock);
    return true;
  }
  if (cmd === ".pending") {
    await handlePendingCommand(sock);
    return true;
  }
  if (cmd === ".approve" || cmd === ".reject") {
    await handleDecisionCommand(sock, cmd, arg);
    return true;
  }

  return false;
}

module.exports = {
  handleOwnerCommand,
};

