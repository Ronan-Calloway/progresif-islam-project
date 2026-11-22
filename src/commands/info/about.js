/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const ABOUT_TEXT =
  "*Progresif Islam Project*\n" +
  "*Pemilik:* Ronan Calloway\n" +
  "*Hak cipta:* (C) 2026 Ronan Calloway / Kaelan Silvercrest\n" +
  "*Lisensi:* GNU AGPL v3.0 atau versi yang lebih baru (AGPL-3.0-or-later)\n" +
  "https://www.gnu.org/licenses/agpl-3.0.html\n" +
  "*Repositori:* https://github.com/Kaelan-Silvercrest/progresif-islam-project\n\n" +
  "*Fungsi:* Bot WhatsApp untuk verifikasi calon anggota grup, moderasi, " +
  "serta fitur komunitas seperti permainan, jajak pendapat, dan pencarian jurnal.\n\n" +
  "Program ini diberikan tanpa jaminan. Penyalinan dan distribusi tunduk pada lisensi di atas.";

async function handleAboutCommand(sock, chatJid) {
  await sock.sendMessage(chatJid, { text: ABOUT_TEXT });
}

module.exports = {
  ABOUT_TEXT,
  handleAboutCommand,
};

