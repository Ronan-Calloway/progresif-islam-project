/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const cfg = require("../../config.js");
const store = require("../core/store.js");
const { numberFromJid } = require("../core/whatsapp.js");

async function handleGroupParticipantsUpdate(sock, update) {
  const group = store.getGroup(update.id);
  if (!group) return;
  console.log(`[GRUP] Event peserta: aksi=${update.action} grup="${group.name}" jumlah=${update.participants?.length || 0}`);
  if (update.action !== "add") return;

  const ownJids = [sock.user?.id, sock.user?.lid].filter(Boolean);
  for (const participant of update.participants || []) {
    const participantJid = participant.id || participant.phoneNumber || participant.lid;
    const participantJids = [participant.id, participant.phoneNumber, participant.lid].filter(Boolean);
    if (!participantJid) continue;
    if (
      ownJids.some((ownJid) =>
        participantJids.some((jid) => numberFromJid(ownJid) === numberFromJid(jid))
      )
    ) continue;

    const mention = `@${numberFromJid(participantJid)}`;
    const text = cfg.GROUP_WELCOME_TEMPLATE(group.name, mention);
    const message = { text, mentions: [participantJid] };

    if (cfg.WELCOME_SHOW_PROFILE_PICTURE) {
      try {
        const imageUrl = await sock.profilePictureUrl(participantJid, "image");
        await sock.sendMessage(update.id, {
          image: { url: imageUrl },
          caption: text,
          mentions: [participantJid],
        });
        continue;
      } catch (err) {
        console.log("Foto profil anggota tidak tersedia; kirim sambutan teks saja.", err?.message || err);
      }
    }

    await sock.sendMessage(update.id, message);
  }
}

module.exports = {
  handleGroupParticipantsUpdate,
};

