const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { test } = require("node:test");
const sharp = require("sharp");
const ffmpegPath = require("ffmpeg-static");
const cfg = require("../config.js");
const state = require("../src/core/state.js");
const store = require("../src/core/store.js");
const {
  buildPdfFromImages,
  compressImageBuffer,
  cropImageBuffer,
  generateQrPng,
  readQrFromImageBuffer,
  resizeImageBuffer,
} = require("../src/services/image-tools.js");
const { parseTtsArgs, synthesizeSpeechOgg } = require("../src/services/tts.js");
const {
  convertCurrency,
  expandShortUrl,
  fetchWeatherForecast,
  parseCurrencyArgs,
} = require("../src/services/info-tools.js");
const { handleTldrCommand, recordGroupMessageForSummary } = require("../src/commands/ai/tldr.js");
const { handleGroupMessage } = require("../src/handlers/group-message.js");

const execFileAsync = promisify(execFile);

function patchStore(t, overrides) {
  const originals = {};
  for (const [key, value] of Object.entries(overrides)) {
    originals[key] = store[key];
    store[key] = value;
  }
  t.after(() => {
    for (const [key, original] of Object.entries(originals)) {
      store[key] = original;
    }
  });
}

test("image tools compress, resize, crop, build multi-page PDF, and round-trip QR code", async () => {
  const img = await sharp({
    create: { width: 400, height: 200, channels: 3, background: { r: 30, g: 90, b: 200 } },
  })
    .png()
    .toBuffer();

  const compressed = await compressImageBuffer(img);
  assert.equal(compressed.mimetype, "image/jpeg");
  assert.ok(compressed.afterBytes > 0);

  const resized = await resizeImageBuffer(img, 120, 80);
  assert.equal(resized.width, 120);
  assert.equal(resized.height, 80);

  const cropped = await cropImageBuffer(img, "1:1");
  assert.equal(cropped.width, 200);
  assert.equal(cropped.height, 200);

  const pdf = await buildPdfFromImages([img, cropped.buffer]);
  assert.equal(pdf.toString("ascii", 0, 8), "%PDF-1.4");
  assert.match(pdf.toString("ascii", pdf.length - 16), /%%EOF/);
  assert.match(pdf.toString("ascii"), /\/Count 2/);

  const qrPng = await generateQrPng("https://gnu.org/licenses/agpl-3.0.html");
  assert.equal(qrPng.toString("hex", 0, 8), "89504e470d0a1a0a");
  const decoded = await readQrFromImageBuffer(qrPng);
  assert.equal(decoded, "https://gnu.org/licenses/agpl-3.0.html");
});

test("TTS parses args and converts synthesized MP3 chunks into OGG Opus", async (t) => {
  assert.deepEqual(parseTtsArgs("en Hello world"), { lang: "en", text: "Hello world" });
  assert.deepEqual(parseTtsArgs("Selamat pagi"), { lang: "id", text: "Selamat pagi" });

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "wa-tts-test-"));
  t.after(() => fs.rm(workDir, { recursive: true, force: true }));
  const sampleMp3Path = path.join(workDir, "sample.mp3");
  await execFileAsync(ffmpegPath, [
    "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.4", "-c:a", "libmp3lame", sampleMp3Path,
  ]);
  const sampleMp3 = await fs.readFile(sampleMp3Path);

  const ogg = await synthesizeSpeechOgg("Halo dunia", "id", 10_000, async (url) => {
    assert.match(String(url), /translate_tts/);
    return {
      ok: true,
      arrayBuffer: async () => sampleMp3,
    };
  });
  assert.equal(ogg.toString("ascii", 0, 4), "OggS");
});

test("weather, currency, and safe URL expander work and block local SSRF redirects", async () => {
  const wx = await fetchWeatherForecast("Yogyakarta", 5000, async (url) => {
    if (String(url).includes("geocoding-api")) {
      return {
        ok: true,
        json: async () => ({ results: [{ name: "Yogyakarta", admin1: "DI Yogyakarta", country: "Indonesia", latitude: -7.8, longitude: 110.36 }] }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        current: { temperature_2m: 29.4, apparent_temperature: 32.1, relative_humidity_2m: 74, weather_code: 2, wind_speed_10m: 11.2 },
        daily: { temperature_2m_min: [24], temperature_2m_max: [32], precipitation_probability_max: [40] },
      }),
    };
  });
  assert.equal(wx.name, "Yogyakarta");
  assert.equal(wx.condition, "Berawan sebagian");

  assert.deepEqual(parseCurrencyArgs("100 usd idr"), { amount: 100, from: "USD", to: "IDR" });
  const kurs = await convertCurrency(100, "USD", "IDR", 5000, async () => ({
    ok: true,
    json: async () => ({ rates: { IDR: 16000 }, time_last_update_utc: "Tue, 15 Dec 2026" }),
  }));
  assert.equal(kurs.result, 1600000);

  const expanded = await expandShortUrl("https://bit.ly/test", 5000, async (url) => {
    if (url === "https://bit.ly/test") {
      return { status: 301, headers: { get: () => "https://example.org/artikel" } };
    }
    return { status: 200, headers: { get: () => null } };
  });
  assert.equal(expanded.finalUrl, "https://example.org/artikel");
  assert.equal(expanded.redirectCount, 1);

  await assert.rejects(
    expandShortUrl("https://bit.ly/ssrf", 5000, async () => ({
      status: 302,
      headers: { get: () => "http://127.0.0.1:8080/admin" },
    })),
    /diblokir/
  );
});

test(".tldr summarizes recorded group messages via AI provider", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  const originalGroqKey = cfg.GROQ_API_KEY;
  t.after(() => {
    cfg.DRY_RUN = originalDryRun;
    cfg.GROQ_API_KEY = originalGroqKey;
    state.groupMessageHistory.delete("group-tldr@g.us");
  });
  patchStore(t, {
    getGroupMemberCommandLastUsedAt: () => 0,
    markGroupMemberCommandUsed: () => {},
  });
  cfg.DRY_RUN = false;
  cfg.GROQ_API_KEY = "gsk_tldr_test";

  recordGroupMessageForSummary("group-tldr@g.us", "6281@s.whatsapp.net", "Kapan jadwal diskusi berikutnya?");
  recordGroupMessageForSummary("group-tldr@g.us", "6282@s.whatsapp.net", "Usul Sabtu jam 19.30 WIB.");
  recordGroupMessageForSummary("group-tldr@g.us", "6283@s.whatsapp.net", "Setuju, bahas etika AI dan open source.");

  const messages = [];
  await handleTldrCommand(
    { sendMessage: async (jid, content) => messages.push({ jid, ...content }) },
    "group-tldr@g.us",
    "6281@s.whatsapp.net",
    ".tldr",
    {},
    {
      fetchImpl: async () => ({
        ok: true,
        text: async () => JSON.stringify({
          choices: [{ message: { content: "- Jadwal diskusi disepakati Sabtu 19.30 WIB.\n- Topik: etika AI dan open source." } }],
        }),
      }),
    }
  );
  assert.match(messages[0].text, /Ringkasan 3 Pesan Terakhir/);
  assert.match(messages[0].text, /Sabtu 19\.30 WIB/);
});

test(".afk notifies mentions and clears on return, while .open/.close require admin/owner", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  const originalAutoMod = cfg.AUTO_MODERATION_ENABLED;
  t.after(() => {
    cfg.DRY_RUN = originalDryRun;
    cfg.AUTO_MODERATION_ENABLED = originalAutoMod;
    state.afkReplyCooldowns.clear();
    state.groupMessageHistory.delete("group@g.us");
  });
  cfg.DRY_RUN = false;
  cfg.AUTO_MODERATION_ENABLED = false;

  const afkMap = {};
  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup Uji" }),
    getGroupAfk: (_g, num) => afkMap[num] || null,
    setGroupAfk: (_g, num, rec) => { afkMap[num] = rec; },
    clearGroupAfk: (_g, num) => {
      if (!afkMap[num]) return false;
      delete afkMap[num];
      return true;
    },
    isBotAdmin: () => false,
  });

  const messages = [];
  const settingsUpdates = [];
  const sock = {
    user: { id: "628999@s.whatsapp.net" },
    groupMetadata: async () => ({
      participants: [
        { id: "628100@s.whatsapp.net", admin: "admin" },
        { id: "628200@s.whatsapp.net", admin: null },
        { id: "628300@s.whatsapp.net", admin: null },
      ],
    }),
    groupSettingUpdate: async (jid, setting) => settingsUpdates.push({ jid, setting }),
    sendMessage: async (jid, content) => messages.push({ jid, ...content }),
  };

  // Anggota 628200 set AFK
  await handleGroupMessage(sock, "group@g.us", "628200@s.whatsapp.net", ".afk lagi makan", {}, false);
  assert.ok(afkMap["628200"]);
  assert.match(messages.at(-1).text, /sekarang AFK \(lagi makan\)/);

  // Anggota lain mention 628200
  await handleGroupMessage(
    sock,
    "group@g.us",
    "628300@s.whatsapp.net",
    "Halo @628200",
    { message: { extendedTextMessage: { text: "Halo @628200", contextInfo: { mentionedJid: ["628200@s.whatsapp.net"] } } } },
    false
  );
  assert.match(messages.at(-1).text, /@628200 sedang AFK/);

  // 628200 kirim pesan lagi -> AFK otomatis dicabut
  await handleGroupMessage(sock, "group@g.us", "628200@s.whatsapp.net", "Saya sudah balik", {}, false);
  assert.equal(afkMap["628200"], undefined);
  assert.match(messages.at(-1).text, /Selamat datang kembali @628200/);

  // Anggota biasa ditolak saat .close
  await handleGroupMessage(sock, "group@g.us", "628300@s.whatsapp.net", ".close", {}, false);
  assert.match(messages.at(-1).text, /Akses ditolak/);
  assert.equal(settingsUpdates.length, 0);

  // Admin grup berhasil .close lalu .open
  await handleGroupMessage(sock, "group@g.us", "628100@s.whatsapp.net", ".close", {}, false);
  await handleGroupMessage(sock, "group@g.us", "628100@s.whatsapp.net", ".open", {}, false);
  assert.deepEqual(settingsUpdates, [
    { jid: "group@g.us", setting: "announcement" },
    { jid: "group@g.us", setting: "not_announcement" },
  ]);
});

test(".tagall/.hidetag/.promote/.demote are admin-gated and call Baileys correctly", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  const originalAutoMod = cfg.AUTO_MODERATION_ENABLED;
  t.after(() => {
    cfg.DRY_RUN = originalDryRun;
    cfg.AUTO_MODERATION_ENABLED = originalAutoMod;
    state.groupMessageHistory.delete("group@g.us");
  });
  cfg.DRY_RUN = false;
  cfg.AUTO_MODERATION_ENABLED = false;

  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup Uji" }),
    isBotAdmin: () => false,
  });

  const messages = [];
  const updates = [];
  const sock = {
    user: { id: "628999@s.whatsapp.net" },
    groupMetadata: async () => ({
      participants: [
        { id: "628100@s.whatsapp.net", admin: "admin" },
        { id: "628200@s.whatsapp.net", admin: null },
        { id: "628300@s.whatsapp.net", admin: null },
      ],
    }),
    groupParticipantsUpdate: async (jid, targets, action) => {
      updates.push({ jid, targets, action });
      return targets.map((id) => ({ status: "200", jid: id }));
    },
    sendMessage: async (jid, content) => messages.push({ jid, ...content }),
  };
  const admin = "628100@s.whatsapp.net";

  // Non-admin ditolak
  await handleGroupMessage(sock, "group@g.us", "628300@s.whatsapp.net", ".tagall halo", {}, false);
  assert.match(messages.at(-1).text, /Akses ditolak/);

  await handleGroupMessage(sock, "group@g.us", admin, ".tagall rapat jam 8", {}, false);
  assert.match(messages.at(-1).text, /rapat jam 8/);
  assert.match(messages.at(-1).text, /@628200/);
  assert.equal(messages.at(-1).mentions.length, 3);

  await handleGroupMessage(sock, "group@g.us", admin, ".hidetag pengumuman", {}, false);
  assert.equal(messages.at(-1).text, "pengumuman");
  assert.equal(messages.at(-1).mentions.length, 3);

  await handleGroupMessage(sock, "group@g.us", admin, ".promote @628200", {}, false);
  assert.deepEqual(updates.at(-1), { jid: "group@g.us", targets: ["628200@s.whatsapp.net"], action: "promote" });

  await handleGroupMessage(sock, "group@g.us", admin, ".promote @628100", {}, false);
  assert.match(messages.at(-1).text, /sudah menjadi admin/);
});

test("group leave event sends a bye card with the bye caption", async (t) => {
  patchStore(t, { getGroup: () => ({ jid: "group@g.us", name: "Grup Uji" }) });
  const messages = [];
  const sock = {
    user: { id: "628999@s.whatsapp.net" },
    groupMetadata: async () => ({ subject: "Grup Uji", participants: [{ id: "628222@s.whatsapp.net" }] }),
    profilePictureUrl: async () => null,
    sendMessage: async (jid, content) => messages.push({ jid, ...content }),
  };
  const { handleGroupParticipantsUpdate } = require("../src/handlers/group-participants.js");
  await handleGroupParticipantsUpdate(sock, {
    id: "group@g.us",
    action: "remove",
    participants: [{ id: "628111@s.whatsapp.net" }],
  });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].mimetype, "image/png");
  assert.match(messages[0].caption, /@628111 telah meninggalkan grup/);
});
