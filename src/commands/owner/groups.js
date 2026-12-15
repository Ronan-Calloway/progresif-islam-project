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
const { numberFromJid, ownerTargetJid } = require("../../core/whatsapp.js");

function extractWhatsAppInviteCode(link) {
  try {
    const url = new URL(link.trim());
    if (url.hostname !== "chat.whatsapp.com") return null;
    return url.pathname.match(/^\/([A-Za-z0-9_-]+)\/?$/)?.[1] || null;
  } catch {
    return null;
  }
}

async function handleAddGroup(sock, link, replyJid = ownerTargetJid()) {
  const code = link ? extractWhatsAppInviteCode(link) : null;
  if (!code) {
    await sock.sendMessage(replyJid, {
      text: "Format: .addgroup https://chat.whatsapp.com/xxxxxxxx",
    });
    return;
  }

  try {
    const info = await sock.groupGetInviteInfo(code);
    const jid = info.id;
    const name = info.subject || "(tanpa nama)";

    if (store.getGroup(jid)) {
      await sock.sendMessage(replyJid, {
        text: `Grup "${name}" sudah terdaftar sebelumnya.`,
      });
      return;
    }

    if (cfg.DRY_RUN) {
      console.log(`[SIMULASI] Tidak bergabung otomatis ke grup "${name}".`);
    } else {
      try {
        await sock.groupAcceptInvite(code);
      } catch (joinErr) {
        console.log("Info join grup (mungkin sudah member):", joinErr?.message || joinErr);
      }
    }

    store.addGroup(jid, name);

    // Cek status admin bot di grup itu untuk kasih peringatan kalau perlu.
    let adminNote = "";
    try {
      const metadata = await sock.groupMetadata(jid);
      const ownJid = sock.user.id.split(":")[0] + "@s.whatsapp.net";
      const me = metadata.participants.find((p) => p.id === ownJid || p.id.startsWith(numberFromJid(ownJid)));
      const isAdmin = me && (me.admin === "admin" || me.admin === "superadmin");
      if (!isAdmin) {
        adminNote =
          "\n\n⚠️ Bot BELUM jadi admin di grup ini. Jadikan admin dulu lewat " +
          "Info Grup > Peserta > pilih nomor bot > Jadikan admin grup, kalau " +
          "tidak, bot tidak akan bisa melihat/approve permintaan join.";
      }
    } catch (metaErr) {
      console.log("Tidak bisa cek status admin:", metaErr?.message || metaErr);
    }

    await sock.sendMessage(replyJid, {
      text:
        `${cfg.DRY_RUN ? "🧪 Grup" : "✅ Grup"} "${name}" berhasil didaftarkan` +
        `${cfg.DRY_RUN ? " untuk simulasi saja." : " dan akan dipantau."}\n\n` +
        `Pastikan juga fitur "Perlu disetujui admin" sudah aktif di Info Grup > ` +
        `Setelan Grup > Kelola persetujuan anggota — kalau belum, bot tidak akan ` +
        `melihat permintaan join siapa pun.${cfg.DRY_RUN ? " Dalam mode simulasi bot tidak bergabung otomatis; tambahkan bot ke grup dan jadikan admin setelah mode live diaktifkan." : adminNote}`,
    });
  } catch (err) {
    console.error("Gagal addgroup:", err?.message || err);
    await sock.sendMessage(replyJid, {
      text: `Gagal memproses link itu. Pastikan link undangan masih berlaku. (${err?.message || err})`,
    });
  }
}

async function handleDelGroup(sock, arg, replyJid = ownerTargetJid()) {
  const idx = Number(arg);
  const groups = store.listGroups();
  if (!idx || idx < 1 || idx > groups.length) {
    await sock.sendMessage(replyJid, {
      text: "Format: .delgroup <nomor-urut>. Cek nomor urutnya lewat .listgroup",
    });
    return;
  }
  const target = groups[idx - 1];
  store.removeGroup(target.jid);
  await sock.sendMessage(replyJid, {
    text: `Grup "${target.name}" sudah dihapus dari daftar pantauan.`,
  });
}

async function handleListGroup(sock, replyJid = ownerTargetJid()) {
  const groups = store.listGroups();
  if (groups.length === 0) {
    await sock.sendMessage(replyJid, {
      text: "Belum ada grup terdaftar. Pakai .addgroup <link-undangan> dulu.",
    });
    return;
  }
  const list = groups
    .map((g, i) => `${i + 1}. ${g.name}\n   ${g.jid}`)
    .join("\n");
  await sock.sendMessage(replyJid, {
    text: `📋 *Grup terdaftar:*\n${list}`,
  });
}

async function diagnoseRegisteredGroup(sock, arg, replyJid = ownerTargetJid()) {
  const index = Number(arg);
  const groups = store.listGroups();
  if (!Number.isInteger(index) || index < 1 || index > groups.length) {
    await sock.sendMessage(replyJid, {
      text: "Format: .testgroup <nomor .listgroup>",
    });
    return;
  }

  const group = groups[index - 1];
  let botAdminStatus = "Tidak dapat dipastikan";
  let metadataError = null;
  try {
    const metadata = await sock.groupMetadata(group.jid);
    const ownJids = [sock.user?.id, sock.user?.lid].filter(Boolean);
    const ownNumbers = new Set(ownJids.map(numberFromJid));
    const participant = metadata.participants.find((entry) =>
      [entry.id, entry.phoneNumber, entry.lid]
        .filter(Boolean)
        .some((jid) => ownJids.includes(jid) || ownNumbers.has(numberFromJid(jid)))
    );
    botAdminStatus = participant?.admin === "admin" || participant?.admin === "superadmin"
      ? "Ya"
      : participant
        ? "Tidak"
        : "Bot tidak ditemukan di daftar peserta";
  } catch (error) {
    metadataError = error?.message || "gagal membaca metadata";
  }

  let requestApiStatus;
  try {
    const pending = await sock.groupRequestParticipantsList(group.jid);
    requestApiStatus = `Bisa dibaca (${pending.length} permintaan sedang menunggu)`;
  } catch (error) {
    requestApiStatus = `Gagal: ${error?.message || "API tidak tersedia"}`;
  }

  const response =
    `🧪 *Diagnostik grup #${index}: ${group.name}*\n` +
    `Bot admin: ${botAdminStatus}\n` +
    `Metadata grup: ${metadataError ? `gagal dibaca (${metadataError})` : "berhasil dibaca"}\n` +
    `Daftar permintaan join: ${requestApiStatus}\n` +
    `Setelan “perlu persetujuan admin” tidak dapat dipastikan dari daftar kosong; cek setelan grup secara manual.`;
  console.log(`[DIAGNOSTIK GRUP]\n${response}`);
  await sock.sendMessage(replyJid, { text: response });
}

module.exports = {
  diagnoseRegisteredGroup,
  extractWhatsAppInviteCode,
  handleAddGroup,
  handleDelGroup,
  handleListGroup,
};

