/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const fs = require("fs");
const os = require("os");

const PLATFORM_NAMES = {
  linux: "Linux",
  darwin: "macOS",
  win32: "Windows",
  freebsd: "FreeBSD",
  android: "Android",
};

const BYTES_PER_GB = 1024 ** 3;
const BYTES_PER_MB = 1024 ** 2;

function parseOsRelease(content) {
  const fields = {};
  for (const rawLine of String(content || "").split(/\r?\n/)) {
    const match = rawLine.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;
    fields[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
  }
  return fields.PRETTY_NAME || fields.NAME || null;
}

function detectOsName(deps = {}) {
  const platform = deps.platform ?? os.platform();
  const readFileSync = deps.readFileSync || fs.readFileSync;
  if (platform === "linux") {
    try {
      const osRelease = readFileSync("/etc/os-release", "utf8");
      const name = parseOsRelease(osRelease);
      if (name) return name;
    } catch {
      // Abaikan jika /etc/os-release tidak tersedia.
    }
  }
  return PLATFORM_NAMES[platform] || platform || "Unknown OS";
}

function cleanCpuModel(rawModel) {
  const cleaned = String(rawModel || "")
    .replace(/\(R\)|\(TM\)/gi, "")
    .replace(/\bCPU\b|\bProcessor\b/gi, "")
    .replace(/\b\d+-Core\b/gi, "")
    .replace(/@\s*[\d.]+\s*[GM]Hz/gi, "")
    .replace(/\bwith\s+.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Unknown CPU";

  const genericMatch = cleaned.match(
    /(AMD\s+(?:Ryzen\s+\d+|EPYC|Threadripper|Athlon)|Intel\s+(?:Core\s+(?:Ultra\s+\d+|i\d+)|Xeon|Pentium|Celeron)|Apple\s+M\d+)/i
  );
  if (genericMatch) return genericMatch[1].replace(/\s+/g, " ").trim();

  return cleaned.split(" ").slice(0, 3).join(" ");
}

function detectCpuSummary(deps = {}) {
  const cpus = typeof deps.cpus === "function" ? deps.cpus() : os.cpus();
  const list = Array.isArray(cpus) ? cpus : [];
  return {
    model: cleanCpuModel(list[0]?.model),
    cores: list.length || 1,
  };
}

function detectStorageType(deps = {}) {
  const platform = deps.platform ?? os.platform();
  if (platform !== "linux") return "Disk";

  const readdirSync = deps.readdirSync || fs.readdirSync;
  const readFileSync = deps.readFileSync || fs.readFileSync;
  try {
    const entries = readdirSync("/sys/block").filter(
      (name) => !/^(loop|ram|dm-|zram|sr)\d*/i.test(name)
    );
    if (entries.some((name) => /^nvme/i.test(name))) return "NVMe SSD";

    let foundHdd = false;
    for (const dev of entries) {
      try {
        const rotational = readFileSync(`/sys/block/${dev}/queue/rotational`, "utf8").trim();
        if (rotational === "0") return "SSD";
        if (rotational === "1") foundHdd = true;
      } catch {
        // Abaikan device tanpa atribut rotational.
      }
    }
    if (foundHdd) return "HDD";
  } catch {
    // Abaikan jika /sys/block tidak dapat dibaca.
  }
  return "Disk";
}

function detectStorageInfo(deps = {}) {
  const type = detectStorageType(deps);
  const statfsSync = deps.statfsSync || fs.statfsSync;
  if (typeof statfsSync !== "function") return { type, usage: null };

  try {
    let stats;
    try {
      stats = statfsSync(deps.storagePath || process.cwd());
    } catch {
      stats = statfsSync("/");
    }
    const bsize = Number(stats.bsize) || 0;
    const totalBytes = Number(stats.blocks || 0) * bsize;
    const freeBlocks = Number(stats.bavail ?? stats.bfree ?? 0);
    const freeBytes = freeBlocks * bsize;
    if (totalBytes <= 0) return { type, usage: null };
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    return {
      type,
      usage: {
        totalBytes,
        usedBytes,
        usedPercent: Math.round((usedBytes / totalBytes) * 100),
      },
    };
  } catch {
    return { type, usage: null };
  }
}

function formatGigabytes(bytes) {
  return (bytes / BYTES_PER_GB).toFixed(1);
}

function formatUptime(seconds) {
  const totalSeconds = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  const parts = [];
  if (days > 0) parts.push(`${days} hari`);
  if (hours > 0) parts.push(`${hours} jam`);
  if (minutes > 0) parts.push(`${minutes} menit`);
  if (parts.length === 0) parts.push(`${secs} detik`);
  return parts.join(" ");
}

function collectServerInfo(deps = {}) {
  const totalRamBytes = Math.max(0, Number(deps.totalmem ? deps.totalmem() : os.totalmem()));
  const freeRamBytes = Math.max(0, Number(deps.freemem ? deps.freemem() : os.freemem()));
  const usedRamBytes = Math.max(0, totalRamBytes - freeRamBytes);
  const ramPercent = totalRamBytes > 0 ? Math.round((usedRamBytes / totalRamBytes) * 100) : 0;

  const memoryUsage = typeof deps.memoryUsage === "function" ? deps.memoryUsage() : process.memoryUsage();
  const nodeVersionRaw = String(deps.nodeVersion ?? process.versions.node ?? "");
  const majorNodeVersion = nodeVersionRaw.split(".")[0] || "unknown";

  return {
    osName: detectOsName(deps),
    arch: deps.arch ?? os.arch(),
    cpu: detectCpuSummary(deps),
    ram: {
      totalBytes: totalRamBytes,
      usedBytes: usedRamBytes,
      usedPercent: ramPercent,
    },
    storage: detectStorageInfo(deps),
    nodeVersion: `Node.js v${majorNodeVersion}`,
    botRssBytes: Number(memoryUsage?.rss) || 0,
    uptimeSeconds: typeof deps.uptime === "function" ? deps.uptime() : process.uptime(),
  };
}

function formatServerInfo(info) {
  const storageLine = info.storage.usage
    ? `${info.storage.type} — ${formatGigabytes(info.storage.usage.usedBytes)} / ${formatGigabytes(info.storage.usage.totalBytes)} GB (${info.storage.usage.usedPercent}%)`
    : info.storage.type;
  const botRssMb = Math.round(info.botRssBytes / BYTES_PER_MB);

  return (
    "🖥️ *INFO SERVER BOT*\n" +
    `• *OS:* ${info.osName} (${info.arch})\n` +
    `• *CPU:* ${info.cpu.model} (${info.cpu.cores} core)\n` +
    `• *RAM:* ${formatGigabytes(info.ram.usedBytes)} / ${formatGigabytes(info.ram.totalBytes)} GB (${info.ram.usedPercent}%)\n` +
    `• *Penyimpanan:* ${storageLine}\n` +
    `• *Runtime:* ${info.nodeVersion}\n` +
    `• *Memori Bot:* ${botRssMb} MB\n` +
    `• *Uptime Bot:* ${formatUptime(info.uptimeSeconds)}`
  );
}

async function handleServerInfoCommand(sock, chatJid, deps = {}) {
  const info = collectServerInfo(deps);
  await sock.sendMessage(chatJid, { text: formatServerInfo(info) });
}

module.exports = {
  cleanCpuModel,
  collectServerInfo,
  formatServerInfo,
  formatUptime,
  handleServerInfoCommand,
};

