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
const { renderWelcomeCard } = require("../services/welcome-card.js");

async function fetchProfilePictureBuffer(sock, jid, fetchImpl = globalThis.fetch) {
  if (!cfg.WELCOME_SHOW_PROFILE_PICTURE || typeof sock?.profilePictureUrl !== "function") {
    return null;
  }
  try {
    const imageUrl = await sock.profilePictureUrl(jid, "image");
    if (!imageUrl) return null;
    const response = await fetchImpl(imageUrl, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    return Buffer.from(await response.arrayBuffer());
  } catch {
    return null;
  }
}

async function handleGroupParticipantsUpdate(sock, update, deps = {}) {
  const group = store.getGroup(update.id);
  if (!group) return;
  console.log(`[GRUP] Event peserta: aksi=${update.action} grup="${group.name}" jumlah=${update.participants?.length || 0}`);
  if (update.action !== "add" && update.action !== "remove") return;
  const isBye = update.action === "remove";

  let groupName = group.name;
  let memberCount = null;
  if (typeof sock?.groupMetadata === "function") {
    try {
      const metadata = await sock.groupMetadata(update.id);
      if (metadata?.subject) groupName = metadata.subject;
      if (Array.isArray(metadata?.participants)) memberCount = metadata.participants.length;
    } catch {
      // Gunakan nama grup tersimpan bila metadata gagal dibaca.
    }
  }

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

    const memberNumber = numberFromJid(participantJid);
    const mention = `@${memberNumber}`;
    const text = isBye
      ? cfg.GROUP_BYE_TEMPLATE(groupName, mention)
      : cfg.GROUP_WELCOME_TEMPLATE(groupName, mention);

    try {
      const avatarBuffer = await fetchProfilePictureBuffer(sock, participantJid, deps.fetchImpl);
      const cardBuffer = await renderWelcomeCard({
        groupName,
        memberName: `@${memberNumber}`,
        memberCount,
        avatarBuffer,
        backgroundPath: cfg.WELCOME_BACKGROUND_PATH,
        variant: isBye ? "bye" : "welcome",
      });
      await sock.sendMessage(update.id, {
        image: cardBuffer,
        mimetype: "image/png",
        caption: text,
        mentions: [participantJid],
      });
    } catch (err) {
      console.log("Gagal membuat kartu welcome/bye; kirim teks saja.", err?.message || err);
      await sock.sendMessage(update.id, { text, mentions: [participantJid] });
    }
  }
}

module.exports = {
  handleGroupParticipantsUpdate,
};
