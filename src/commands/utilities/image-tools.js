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
const state = require("../../core/state.js");
const store = require("../../core/store.js");
const { numberFromJid } = require("../../core/whatsapp.js");
const {
  buildPdfFromImages,
  compressImageBuffer,
  compressVideoBuffer,
  cropImageBuffer,
  downloadBufferFromSource,
  generateQrPng,
  getImageCandidate,
  getImageOrVideoCandidate,
  readQrFromImageBuffer,
  resizeImageBuffer,
} = require("../../services/image-tools.js");

const SESSION_TTL_MS = 15 * 60 * 1000;

function formatKilobytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

async function handleCompressCommand(sock, chatJid, senderJid, message, deps = {}) {
  const source = getImageOrVideoCandidate(message);
  if (!source) {
    await sock.sendMessage(chatJid, {
      text: "Kirim atau balas gambar/video dengan *.compress*.",
    });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .compress di ${chatJid}; media tidak diproses.`);
    return true;
  }
  if (state.mediaEditInFlight) {
    await sock.sendMessage(chatJid, { text: "Proses media lain sedang berjalan; coba lagi sebentar." });
    return true;
  }

  const number = numberFromJid(senderJid || chatJid);
  const lastUsed = store.getGroupMemberCommandLastUsedAt(chatJid, number, "media-edit");
  const cooldownLeft = cfg.MEDIA_EDIT_COOLDOWN_MS - (Date.now() - lastUsed);
  if (cooldownLeft > 0) {
    await sock.sendMessage(chatJid, {
      text: `Perintah edit media bisa dipakai lagi sekitar ${Math.ceil(cooldownLeft / 1000)} detik lagi.`,
    });
    return true;
  }

  store.markGroupMemberCommandUsed(chatJid, number, "media-edit", Date.now());
  state.mediaEditInFlight = true;
  try {
    const raw = await downloadBufferFromSource(source, cfg.IMG2PDF_MAX_BYTES, deps.downloadMediaMessage);
    if (source.kind === "image") {
      const res = await compressImageBuffer(raw);
      await sock.sendMessage(chatJid, {
        image: res.buffer,
        mimetype: res.mimetype,
        caption: `🗜️ Dikompresi: ${formatKilobytes(res.beforeBytes)} → ${formatKilobytes(res.afterBytes)}`,
      });
    } else {
      await sock.sendMessage(chatJid, { text: "Sedang mengompresi video, mohon tunggu..." });
      const res = await compressVideoBuffer(raw);
      await sock.sendMessage(chatJid, {
        video: res.buffer,
        mimetype: res.mimetype,
        caption: `🗜️ Video dikompresi: ${formatKilobytes(res.beforeBytes)} → ${formatKilobytes(res.afterBytes)}`,
      });
    }
  } catch (error) {
    await sock.sendMessage(chatJid, { text: `Kompresi gagal: ${error?.message || "media tidak valid"}` });
  } finally {
    state.mediaEditInFlight = false;
  }
  return true;
}

async function handleResizeCommand(sock, chatJid, senderJid, text, message, deps = {}) {
  const arg = text.replace(/^\.resize\b/i, "").trim();
  const dimMatch = arg.match(/^(\d{2,4})(?:\s*[x×*]\s*(\d{2,4}))?$/i);
  if (!dimMatch) {
    await sock.sendMessage(chatJid, { text: "Format: .resize <lebar> atau .resize <lebar>x<tinggi> (balas/kirim gambar)." });
    return true;
  }
  const source = getImageCandidate(message);
  if (!source) {
    await sock.sendMessage(chatJid, { text: "Kirim atau balas gambar dengan *.resize <lebar>x<tinggi>*." });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .resize di ${chatJid}; gambar tidak diproses.`);
    return true;
  }

  try {
    const raw = await downloadBufferFromSource(source, cfg.IMG2PDF_MAX_BYTES, deps.downloadMediaMessage);
    const res = await resizeImageBuffer(raw, dimMatch[1], dimMatch[2] || null);
    await sock.sendMessage(chatJid, {
      image: res.buffer,
      mimetype: "image/png",
      caption: `📐 Ukuran baru: ${res.width}×${res.height} px`,
    });
  } catch (error) {
    await sock.sendMessage(chatJid, { text: `Resize gagal: ${error?.message || "gambar tidak valid"}` });
  }
  return true;
}

async function handleCropCommand(sock, chatJid, senderJid, text, message, deps = {}) {
  const arg = text.replace(/^\.crop\b/i, "").trim() || "1:1";
  const source = getImageCandidate(message);
  if (!source) {
    await sock.sendMessage(chatJid, {
      text: "Kirim atau balas gambar dengan *.crop 1:1* (atau 16:9, 4:5, 500x500).",
    });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .crop di ${chatJid}; gambar tidak diproses.`);
    return true;
  }

  try {
    const raw = await downloadBufferFromSource(source, cfg.IMG2PDF_MAX_BYTES, deps.downloadMediaMessage);
    const res = await cropImageBuffer(raw, arg);
    await sock.sendMessage(chatJid, {
      image: res.buffer,
      mimetype: "image/png",
      caption: `✂️ Gambar dipotong (${res.width}×${res.height} px)`,
    });
  } catch (error) {
    await sock.sendMessage(chatJid, { text: `Crop gagal: ${error?.message || "parameter tidak valid"}` });
  }
  return true;
}

async function handleImg2PdfCommand(sock, chatJid, senderJid, text, message, deps = {}) {
  const arg = text.replace(/^\.img2pdf\b/i, "").trim();
  const number = numberFromJid(senderJid || chatJid);
  const sessionKey = `${chatJid}:${number}`;
  const existing = state.img2pdfSessions.get(sessionKey);
  if (existing && Date.now() - existing.updatedAt > SESSION_TTL_MS) {
    state.img2pdfSessions.delete(sessionKey);
  }

  if (/^cancel$/i.test(arg)) {
    state.img2pdfSessions.delete(sessionKey);
    await sock.sendMessage(chatJid, { text: "🗑️ Sesi pengumpulan gambar PDF dibatalkan." });
    return true;
  }

  if (/^start$/i.test(arg)) {
    state.img2pdfSessions.set(sessionKey, { images: [], updatedAt: Date.now() });
    await sock.sendMessage(chatJid, {
      text:
        "📄 Sesi *img2pdf* dimulai.\n" +
        "Kirim/balas foto satu per satu dengan *.img2pdf add*, lalu ketik *.img2pdf done [nama-file]* saat selesai.",
    });
    return true;
  }

  if (/^done(?:\s|$)/i.test(arg)) {
    const session = state.img2pdfSessions.get(sessionKey);
    if (!session || session.images.length === 0) {
      await sock.sendMessage(chatJid, {
        text: "Belum ada gambar di sesi ini. Kirim foto dengan *.img2pdf add* dulu.",
      });
      return true;
    }
    if (cfg.DRY_RUN) {
      state.img2pdfSessions.delete(sessionKey);
      console.log(`[SIMULASI] .img2pdf done di ${chatJid}; PDF tidak dibuat.`);
      return true;
    }
    const rawName = arg.replace(/^done\b/i, "").trim();
    const fileBase = (rawName || `dokumen-${Date.now()}`).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 60);
    try {
      const pdfBuffer = await buildPdfFromImages(session.images);
      state.img2pdfSessions.delete(sessionKey);
      await sock.sendMessage(chatJid, {
        document: pdfBuffer,
        mimetype: "application/pdf",
        fileName: fileBase.endsWith(".pdf") ? fileBase : `${fileBase}.pdf`,
        caption: `📄 PDF selesai dibuat (${session.images.length} halaman).`,
      });
    } catch (error) {
      await sock.sendMessage(chatJid, { text: `Gagal membuat PDF: ${error?.message || "error"}` });
    }
    return true;
  }

  const source = getImageCandidate(message);
  if (!source) {
    await sock.sendMessage(chatJid, {
      text:
        "Format:\n" +
        "• 1 foto: kirim/balas foto dengan *.img2pdf [nama-file]*\n" +
        "• Banyak foto: *.img2pdf start* → *.img2pdf add* → *.img2pdf done [nama]*",
    });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .img2pdf di ${chatJid}; gambar tidak diproses.`);
    return true;
  }

  try {
    const raw = await downloadBufferFromSource(source, cfg.IMG2PDF_MAX_BYTES, deps.downloadMediaMessage);
    const activeSession = state.img2pdfSessions.get(sessionKey);
    if (/^add$/i.test(arg) || activeSession) {
      const session = activeSession || { images: [], updatedAt: Date.now() };
      if (session.images.length >= cfg.IMG2PDF_MAX_IMAGES) {
        await sock.sendMessage(chatJid, {
          text: `Maksimal ${cfg.IMG2PDF_MAX_IMAGES} gambar per PDF. Ketik *.img2pdf done* untuk memproses.`,
        });
        return true;
      }
      session.images.push(raw);
      session.updatedAt = Date.now();
      state.img2pdfSessions.set(sessionKey, session);
      await sock.sendMessage(chatJid, {
        text: `✅ Foto #${session.images.length} ditambahkan ke PDF. Kirim lagi dengan *.img2pdf add* atau ketik *.img2pdf done*.`,
      });
      return true;
    }

    const fileBase = (arg || `dokumen-${Date.now()}`).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 60);
    const pdfBuffer = await buildPdfFromImages([raw]);
    await sock.sendMessage(chatJid, {
      document: pdfBuffer,
      mimetype: "application/pdf",
      fileName: fileBase.endsWith(".pdf") ? fileBase : `${fileBase}.pdf`,
      caption: "📄 Gambar berhasil dikonversi ke PDF.",
    });
  } catch (error) {
    await sock.sendMessage(chatJid, { text: `Gagal memproses img2pdf: ${error?.message || "error"}` });
  }
  return true;
}

async function handleQrCommand(sock, chatJid, text) {
  const payload = text.replace(/^\.qr\b/i, "").trim();
  if (!payload) {
    await sock.sendMessage(chatJid, { text: "Format: .qr <teks atau URL>" });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .qr diminta di ${chatJid}.`);
    return true;
  }
  try {
    const png = await generateQrPng(payload);
    await sock.sendMessage(chatJid, {
      image: png,
      mimetype: "image/png",
      caption: "📱 QR Code berhasil dibuat.",
    });
  } catch (error) {
    await sock.sendMessage(chatJid, { text: `Gagal membuat QR: ${error?.message || "error"}` });
  }
  return true;
}

async function handleReadQrCommand(sock, chatJid, message, deps = {}) {
  const source = getImageCandidate(message);
  if (!source) {
    await sock.sendMessage(chatJid, { text: "Kirim atau balas gambar QR code dengan *.readqr*." });
    return true;
  }
  if (cfg.DRY_RUN) {
    console.log(`[SIMULASI] .readqr di ${chatJid}.`);
    return true;
  }
  try {
    const raw = await downloadBufferFromSource(source, cfg.IMG2PDF_MAX_BYTES, deps.downloadMediaMessage);
    const decoded = await readQrFromImageBuffer(raw);
    await sock.sendMessage(chatJid, {
      text: `🔍 *Hasil Scan QR:*\n${decoded}`,
    });
  } catch (error) {
    await sock.sendMessage(chatJid, { text: `Gagal membaca QR: ${error?.message || "QR tidak ditemukan"}` });
  }
  return true;
}

module.exports = {
  handleCompressCommand,
  handleCropCommand,
  handleImg2PdfCommand,
  handleQrCommand,
  handleReadQrCommand,
  handleResizeCommand,
};
