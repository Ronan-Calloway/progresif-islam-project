/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const dns = require("dns");
const tls = require("tls");
const cfg = require("../../../config.js");
const { isPrivateOrLocalHostname } = require("../../services/info-tools.js");

const NET_INSPECT_COMMANDS = new Set(["whois", "ssl"]);

function normalizePublicDomain(rawInput) {
  const host = String(rawInput || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .split("/")[0]
    .split(":")[0]
    .toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) || isPrivateOrLocalHostname(host)) {
    throw new Error("Nama domain publik tidak valid.");
  }
  return host;
}

async function fetchDomainRdap(domain, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
    headers: { Accept: "application/rdap+json, application/json", "User-Agent": "epistemeus-wa-verifikator" },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`RDAP HTTP ${res.status}`);
  const data = await res.json();
  const events = {};
  for (const ev of data.events || []) {
    if (ev.eventAction && ev.eventDate) events[ev.eventAction] = ev.eventDate;
  }
  const registrarEntity = (data.entities || []).find((e) => Array.isArray(e.roles) && e.roles.includes("registrar"));
  const registrarName =
    registrarEntity?.vcardArray?.[1]?.find((row) => row[0] === "fn")?.[3] ||
    registrarEntity?.handle ||
    "-";
  const nameservers = (data.nameservers || []).map((n) => n.ldhName).filter(Boolean).slice(0, 5);
  return {
    domain: data.ldhName || domain.toUpperCase(),
    registrar: registrarName,
    statuses: (data.status || []).slice(0, 4),
    registeredAt: events.registration || "-",
    expiresAt: events.expiration || "-",
    updatedAt: events["last changed"] || "-",
    nameservers,
  };
}

async function inspectSslCertificate(domain, tlsConnectImpl = tls.connect, dnsLookup = dns.promises.lookup) {
  const resolved = await dnsLookup(domain);
  if (isPrivateOrLocalHostname(resolved.address)) {
    throw new Error("Host mengarah ke IP privat/lokal yang diblokir.");
  }
  return new Promise((resolve, reject) => {
    const socket = tlsConnectImpl(
      {
        host: domain,
        port: 443,
        servername: domain,
        timeout: 8000,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate(false);
          const protocol = socket.getProtocol ? socket.getProtocol() : "TLS";
          const authorized = socket.authorized;
          socket.end();
          if (!cert || !cert.subject) {
            reject(new Error("Sertifikat TLS tidak ditemukan."));
            return;
          }
          resolve({
            domain,
            subject: cert.subject?.CN || "-",
            issuer: cert.issuer?.O || cert.issuer?.CN || "-",
            validFrom: cert.valid_from || "-",
            validTo: cert.valid_to || "-",
            protocol,
            authorized,
          });
        } catch (err) {
          socket.destroy();
          reject(err);
        }
      }
    );
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error("Koneksi TLS timeout."));
    });
    socket.on("error", (err) => {
      reject(err);
    });
  });
}

async function handleNetInspectCommand(sock, chatJid, text, deps = {}) {
  const match = String(text || "").trim().match(/^\.([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return false;
  const cmd = match[1].toLowerCase();
  const arg = (match[2] || "").trim();
  if (!NET_INSPECT_COMMANDS.has(cmd)) return false;

  if (!arg) {
    await sock.sendMessage(chatJid, { text: `Format: .${cmd} <domain> (contoh: .${cmd} gnu.org)` });
    return true;
  }

  let domain;
  try {
    domain = normalizePublicDomain(arg);
  } catch (err) {
    await sock.sendMessage(chatJid, { text: err.message });
    return true;
  }

  if (cfg.DRY_RUN) return true;

  if (cmd === "whois") {
    try {
      const info = await fetchDomainRdap(domain, deps.fetchImpl);
      if (!info) {
        await sock.sendMessage(chatJid, { text: `Data WHOIS/RDAP untuk *${domain}* tidak ditemukan.` });
        return true;
      }
      await sock.sendMessage(chatJid, {
        text:
          `🪪 *WHOIS / RDAP: ${info.domain}*\n` +
          `• Registrar: ${info.registrar}\n` +
          `• Terdaftar: ${info.registeredAt}\n` +
          `• Kedaluwarsa: ${info.expiresAt}\n` +
          `• Status: ${info.statuses.join(", ") || "-"}\n` +
          `• Nameserver: ${info.nameservers.join(", ") || "-"}`,
      });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: `WHOIS gagal: ${err.message}` });
    }
    return true;
  }

  if (cmd === "ssl") {
    try {
      const cert = await inspectSslCertificate(domain, deps.tlsConnect, deps.dnsLookup);
      const expiryMs = Date.parse(cert.validTo);
      const daysLeft = Number.isFinite(expiryMs)
        ? Math.ceil((expiryMs - Date.now()) / 86_400_000)
        : null;
      await sock.sendMessage(chatJid, {
        text:
          `🔒 *Sertifikat SSL: ${cert.domain}*\n` +
          `• Valid/Trusted: *${cert.authorized ? "Ya" : "Tidak"}* (${cert.protocol})\n` +
          `• Subject: ${cert.subject}\n` +
          `• Penerbit: ${cert.issuer}\n` +
          `• Berlaku s/d: ${cert.validTo}${daysLeft !== null ? ` (*${daysLeft} hari lagi*)` : ""}`,
      });
    } catch (err) {
      await sock.sendMessage(chatJid, { text: `Cek SSL gagal: ${err.message}` });
    }
    return true;
  }

  return false;
}

module.exports = {
  NET_INSPECT_COMMANDS,
  fetchDomainRdap,
  handleNetInspectCommand,
  inspectSslCertificate,
  normalizePublicDomain,
};
