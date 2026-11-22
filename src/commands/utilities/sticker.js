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
const { createSticker } = require("../../services/sticker.js");

async function handleStickerCommand(sock, chatJid, message) {
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] Command .sticker di ${chatJid}; media tidak diunduh atau dikirim.`);
    return;
  }
  try {
    const sticker = await createSticker(message);
    await sock.sendMessage(chatJid, { sticker });
  } catch (error) {
    console.error(`[STICKER] Gagal memproses media: ${error?.message || error}`);
    await sock.sendMessage(chatJid, {
      text: `Sticker gagal dibuat: ${error?.message || "terjadi kesalahan saat memproses media."}`,
    });
  }
}

module.exports = {
  handleStickerCommand,
};

