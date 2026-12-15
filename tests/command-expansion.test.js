const assert = require("node:assert/strict");
const { test } = require("node:test");
const sharp = require("sharp");
const cfg = require("../config.js");
const store = require("../src/core/store.js");
const { handleGroupMessage } = require("../src/handlers/group-message.js");
const { transformAudioBuffer } = require("../src/services/audio-effects.js");
const {
  applyImageFilter,
  buildBratSticker,
  buildQcSticker,
  buildSmemeSticker,
  fetchEmojiMixSticker,
  splitEmojiPair,
} = require("../src/services/image-effects.js");
const { handleFunCommand } = require("../src/commands/community/fun.js");
const { createGroupGame, handleGameAnswer } = require("../src/commands/games/game.js");
const { handleTicTacToeCommand, tttSessions } = require("../src/commands/games/tictactoe.js");
const { handleDevToolCommand } = require("../src/commands/utilities/dev-tools.js");
const { handlePublicInfoCommand } = require("../src/commands/utilities/public-info.js");
const {
  handleQuickUtilityCommand,
  parseDurationToMs,
  processDueReminders,
} = require("../src/commands/utilities/quick-tools.js");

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

function createSilentWavBuffer(durationSec = 0.25, sampleRate = 8000) {
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

async function createSamplePng(color = { r: 40, g: 120, b: 220 }) {
  return sharp({
    create: { width: 128, height: 128, channels: 3, background: color },
  })
    .png()
    .toBuffer();
}

test("audio effects transform WAV into MP3 effects and Opus voice notes", async () => {
  const wav = createSilentWavBuffer();
  const bass = await transformAudioBuffer(wav, "bass", "wav");
  assert.equal(bass.mimetype, "audio/mpeg");
  assert.equal(bass.ptt, false);
  assert.ok(bass.buffer.length > 100);

  const deep = await transformAudioBuffer(wav, "deep", "wav");
  assert.equal(deep.mimetype, "audio/mpeg");
  assert.ok(deep.buffer.length > 100);

  const vn = await transformAudioBuffer(wav, "tovn", "wav");
  assert.equal(vn.mimetype, "audio/ogg; codecs=opus");
  assert.equal(vn.ptt, true);
  assert.equal(vn.buffer.subarray(0, 4).toString("ascii"), "OggS");
});

test("image filters and viral sticker builders output valid PNG and WebP buffers", async () => {
  const png = await createSamplePng();
  for (const mode of ["bw", "invert", "blur", "pixelate", "mirror", "flip", "rotate", "circle"]) {
    const out = await applyImageFilter(png, mode, mode === "rotate" ? "45" : "5");
    assert.equal(out.toString("hex", 0, 8), "89504e470d0a1a0a");
  }

  const smeme = await buildSmemeSticker(png, "ATAS", "BAWAH");
  assert.equal(smeme.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(smeme.subarray(8, 12).toString("ascii"), "WEBP");

  const brat = await buildBratSticker("open source ftw");
  assert.equal(brat.subarray(8, 12).toString("ascii"), "WEBP");

  const qc = await buildQcSticker({ authorName: "Ronan", text: "Hidup perangkat lunak bebas!", avatarBuffer: png });
  assert.equal(qc.subarray(8, 12).toString("ascii"), "WEBP");

  assert.deepEqual(splitEmojiPair("😍+🔥"), ["😍", "🔥"]);
  const mixed = await fetchEmojiMixSticker("😍", "🔥", async () => ({
    ok: true,
    arrayBuffer: async () => png,
  }));
  assert.equal(mixed.subarray(8, 12).toString("ascii"), "WEBP");
});

test("fun & kerang ajaib commands respond and .fakta is not blocked in groups", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  const originalAutoMod = cfg.AUTO_MODERATION_ENABLED;
  t.after(() => {
    cfg.DRY_RUN = originalDryRun;
    cfg.AUTO_MODERATION_ENABLED = originalAutoMod;
  });
  cfg.DRY_RUN = false;
  cfg.AUTO_MODERATION_ENABLED = false;

  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup Uji" }),
    getGroupAfk: () => null,
    isBotAdmin: () => false,
  });

  const messages = [];
  const sock = {
    user: { id: "628999@s.whatsapp.net" },
    groupMetadata: async () => ({ participants: [{ id: "628100@s.whatsapp.net" }] }),
    sendMessage: async (jid, content) => messages.push({ jid, ...content }),
  };

  for (const cmd of [
    ".apakah aku keren?",
    ".kapankah aku kaya?",
    ".bisakah aku terbang?",
    ".siapakah yang ngantuk?",
    ".pilih kopi | teh | matcha",
    ".cekkhodam Budi",
    ".cekjodoh Ali & Siti",
    ".rate bakso",
    ".dadu",
    ".koin",
    ".suit batu",
    ".truth",
    ".dare",
    ".pantun",
    ".quotes",
  ]) {
    const handled = await handleFunCommand(sock, "group@g.us", "628100@s.whatsapp.net", cmd, {});
    assert.equal(handled, true);
  }
  assert.equal(messages.length, 15);

  await handleGroupMessage(sock, "group@g.us", "628100@s.whatsapp.net", ".fakta", {}, false);
  assert.match(messages.at(-1).text, /Tahukah Kamu/);
});

test("extra quiz games and Tic-Tac-Toe award group scores", async (t) => {
  const scores = {};
  let activeGame = null;
  patchStore(t, {
    getGroupGame: () => activeGame,
    setGroupGame: (_g, game) => { activeGame = game; },
    deleteGroupGame: () => { activeGame = null; },
    addGroupScore: (_g, num) => {
      scores[num] = (scores[num] || 0) + 1;
      return scores[num];
    },
  });
  t.after(() => tttSessions.clear());

  const messages = [];
  const sock = { sendMessage: async (jid, content) => messages.push({ jid, ...content }) };

  for (const cmd of [".susunkata", ".caklontong", ".tebakemoji", ".tebakbendera", ".mathrace"]) {
    activeGame = createGroupGame(cmd);
    assert.ok(activeGame.word);
    await handleGameAnswer(sock, { jid: "group@g.us" }, "628100@s.whatsapp.net", `.jawab ${activeGame.word}`, activeGame);
    assert.match(messages.at(-1).text, /Benar/);
  }
  assert.equal(scores["628100"], 5);

  // Tic-Tac-Toe 2 pemain (X menang baris atas: 1, 2, 3)
  await handleTicTacToeCommand(sock, "group@g.us", "628100@s.whatsapp.net", ".ttt @628200", {});
  await handleTicTacToeCommand(sock, "group@g.us", "628100@s.whatsapp.net", ".ttt 1", {});
  await handleTicTacToeCommand(sock, "group@g.us", "628200@s.whatsapp.net", ".ttt 4", {});
  await handleTicTacToeCommand(sock, "group@g.us", "628100@s.whatsapp.net", ".ttt 2", {});
  await handleTicTacToeCommand(sock, "group@g.us", "628200@s.whatsapp.net", ".ttt 5", {});
  await handleTicTacToeCommand(sock, "group@g.us", "628100@s.whatsapp.net", ".ttt 3", {});
  assert.match(messages.at(-1).caption, /menang Tic-Tac-Toe/);
  assert.equal(scores["628100"], 6);
});

test("dev tools calculate safely, convert units, encode/decode, and validate SSRF", async () => {
  const messages = [];
  const sock = { sendMessage: async (jid, content) => messages.push({ jid, ...content }) };

  await handleDevToolCommand(sock, "chat@s.whatsapp.net", ".calc (12 + 8) * 3 - sqrt(16)", {});
  assert.match(messages.at(-1).text, /= \*56\*/);

  await handleDevToolCommand(sock, "chat@s.whatsapp.net", ".calc 10 / 0", {});
  assert.match(messages.at(-1).text, /Pembagian dengan nol/);

  await handleDevToolCommand(sock, "chat@s.whatsapp.net", ".konversi 100 c f", {});
  assert.match(messages.at(-1).text, /212 f/);

  await handleDevToolCommand(sock, "chat@s.whatsapp.net", ".morse SOS", {});
  assert.match(messages.at(-1).text, /\.\.\. --- \.\.\./);

  await handleDevToolCommand(sock, "chat@s.whatsapp.net", ".base64enc Halo Dunia", {});
  assert.equal(messages.at(-1).text, "SGFsbyBEdW5pYQ==");

  await handleDevToolCommand(sock, "chat@s.whatsapp.net", ".base64dec SGFsbyBEdW5pYQ==", {});
  assert.equal(messages.at(-1).text, "Halo Dunia");

  await handleDevToolCommand(sock, "chat@s.whatsapp.net", ".shorturl http://127.0.0.1/secret", {});
  assert.match(messages.at(-1).text, /tidak didukung/i);

  await handleDevToolCommand(sock, "chat@s.whatsapp.net", ".dns example.com", {}, {
    dnsResolver: {
      resolve4: async () => ["93.184.216.34"],
      resolve6: async () => [],
      resolveMx: async () => [],
      resolveTxt: async () => [],
      resolveNs: async () => ["a.iana-servers.net"],
    },
  });
  assert.match(messages.at(-1).text, /93\.184\.216\.34/);
});

test("public info commands handle Islamic local data and mocked APIs", async () => {
  const messages = [];
  const sock = { sendMessage: async (jid, content) => messages.push({ jid, ...content }) };

  await handlePublicInfoCommand(sock, "chat@s.whatsapp.net", ".asmaulhusna 1");
  assert.match(messages.at(-1).text, /Ar-Rahman/);

  await handlePublicInfoCommand(sock, "chat@s.whatsapp.net", ".doa tidur");
  assert.match(messages.at(-1).text, /Tidur/);

  await handlePublicInfoCommand(sock, "chat@s.whatsapp.net", ".hijriah 2026-12-15");
  assert.match(messages.at(-1).text, /Kalender Hijriah/);

  await handlePublicInfoCommand(sock, "chat@s.whatsapp.net", ".gempa", {
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        Infogempa: {
          gempa: {
            Tanggal: "15 Des 2026",
            Jam: "12:00 WIB",
            Magnitude: "5.2",
            Kedalaman: "10 km",
            Wilayah: "Laut Banda",
            Potensi: "Tidak berpotensi tsunami",
          },
        },
      }),
    }),
  });
  assert.match(messages.at(-1).text, /Laut Banda/);

  await handlePublicInfoCommand(sock, "chat@s.whatsapp.net", ".npm sharp", {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ name: "sharp", version: "0.34.0", description: "High performance images", license: "Apache-2.0" }),
    }),
  });
  assert.match(messages.at(-1).text, /sharp@0\.34\.0/);
});

test("quick utilities run .ping, .infogrup, admin .setname, and .remind scheduler", async (t) => {
  const reminders = [];
  patchStore(t, {
    addReminder: (r) => reminders.push(r),
    listDueReminders: (now) => reminders.filter((r) => r.dueAt <= now),
    removeReminder: (id) => {
      const idx = reminders.findIndex((r) => r.id === id);
      if (idx >= 0) reminders.splice(idx, 1);
    },
    isBotAdmin: () => false,
  });

  const messages = [];
  let updatedSubject = "";
  const sock = {
    user: { id: "628999@s.whatsapp.net" },
    groupMetadata: async () => ({
      subject: "Grup Uji",
      desc: "Deskripsi Uji",
      participants: [{ id: "628100@s.whatsapp.net", admin: "admin" }],
    }),
    groupUpdateSubject: async (_jid, subject) => { updatedSubject = subject; },
    sendMessage: async (jid, content) => messages.push({ jid, ...content }),
  };

  assert.equal(parseDurationToMs("10m"), 600_000);
  await handleQuickUtilityCommand(sock, "group@g.us", "628100@s.whatsapp.net", ".ping", {});
  assert.match(messages.at(-1).text, /Pong/);

  await handleQuickUtilityCommand(sock, "group@g.us", "628100@s.whatsapp.net", ".infogrup", {});
  assert.match(messages.at(-1).text, /Grup Uji/);

  await handleQuickUtilityCommand(sock, "group@g.us", "628100@s.whatsapp.net", ".setname Grup Baru", {});
  assert.equal(updatedSubject, "Grup Baru");

  await handleQuickUtilityCommand(sock, "group@g.us", "628100@s.whatsapp.net", ".remind 5m Cek server", {});
  assert.equal(reminders.length, 1);
  reminders[0].dueAt = Date.now() - 1000;
  await processDueReminders(sock);
  assert.equal(reminders.length, 0);
  assert.match(messages.at(-1).text, /Cek server/);
});
