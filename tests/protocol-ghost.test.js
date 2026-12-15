const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const { test } = require("node:test");
const cfg = require("../config.js");
const store = require("../src/core/store.js");
const { MENU_TEXT } = require("../src/commands/info/menu.js");
const {
  appendGhostLogLine,
  findGhostMessage,
  ghostRamCache,
  insertIntoRamCache,
  recordGhostMessage,
  trimLogFileIfOversized,
  viewOnceBufferCache,
} = require("../src/services/ghost-log.js");
const { handleGhostCommand, handleMessagesUpdateForGhost } = require("../src/commands/moderation/ghost.js");
const { handleWaProtocolCommand } = require("../src/commands/utilities/wa-protocol.js");
const { callNoticeCooldowns, handleIncomingCalls } = require("../src/services/wa-presence.js");
const { handlePlayOrYtSearchCommand } = require("../src/commands/utilities/media.js");
const { handleNetInspectCommand } = require("../src/commands/utilities/net-inspect.js");
const { handleBotAdminCommand, handleOwnerCommand } = require("../src/commands/owner/index.js");
const { handleXpCommand } = require("../src/commands/community/xp.js");
const { activeMenfessSessions, handleMenfessCommand } = require("../src/commands/community/menfess.js");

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

test("hybrid .ghost evicts oldest RAM entries cleanly at limit, reads disk jsonl fallback, and caps log size", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bot-ghost-test-"));
  const logPath = path.join(dir, "messages.jsonl");
  const originalDryRun = cfg.DRY_RUN;
  cfg.DRY_RUN = false;
  t.after(async () => {
    cfg.DRY_RUN = originalDryRun;
    ghostRamCache.clear();
    await fs.rm(dir, { recursive: true, force: true });
  });

  ghostRamCache.clear();
  insertIntoRamCache({ id: "M1", chatJid: "g@g.us", senderNumber: "6281", text: "pesan satu", ts: 1 }, 2);
  insertIntoRamCache({ id: "M2", chatJid: "g@g.us", senderNumber: "6282", text: "pesan dua", ts: 2 }, 2);
  insertIntoRamCache({ id: "M3", chatJid: "g@g.us", senderNumber: "6283", text: "pesan tiga", ts: 3 }, 2);
  assert.equal(ghostRamCache.size, 2);
  assert.equal(ghostRamCache.has("g@g.us:M1"), false);
  assert.equal(ghostRamCache.has("g@g.us:M3"), true);

  // Tulis M1 ke log disk meskipun sudah keluar dari RAM, lalu verifikasi fallback membaca dari log.
  await appendGhostLogLine(
    { id: "M_OLD", chatJid: "g@g.us", senderJid: "6289@s.whatsapp.net", senderNumber: "6289", text: "pesan lama terhapus", ts: 10 },
    { logPath }
  );
  const foundDisk = await findGhostMessage("g@g.us", "M_OLD", { logPath });
  assert.equal(foundDisk.source, "log");
  assert.equal(foundDisk.record.text, "pesan lama terhapus");

  patchStore(t, { isGroupGhostEnabled: () => true });
  const sent = [];
  const sock = { sendMessage: async (jid, content) => sent.push({ jid, ...content }) };
  await handleMessagesUpdateForGhost(
    sock,
    [{ key: { remoteJid: "g@g.us", id: "M_OLD" }, update: { message: null, messageStubType: 1 } }],
    { logPath }
  );
  assert.match(sent.at(-1).text, /Anti-Delete \(\.ghost\)\* \[LOG\]/);
  assert.match(sent.at(-1).text, /pesan lama terhapus/);

  // Uji rotasi batas ukuran file log
  for (let i = 0; i < 60; i += 1) {
    await appendGhostLogLine({ id: `R${i}`, chatJid: "g@g.us", text: "x".repeat(200), ts: i }, { logPath, maxBytes: 5000 });
  }
  await trimLogFileIfOversized(logPath, 5000);
  const stat = await fs.stat(logPath);
  assert.ok(stat.size <= 5000, `Expected log file trimmed <= 5000 bytes, got ${stat.size}`);

  // Uji command .ghost dan .ghostlog
  await handleGhostCommand(sock, "g@g.us", "6281@s.whatsapp.net", ".ghostlog", {});
  assert.match(sent.at(-1).text, /pesan lama terhapus/);

  // Rekam pesan live ke RAM + file
  await recordGhostMessage(
    { key: { remoteJid: "g@g.us", id: "LIVE1", participant: "6287@s.whatsapp.net" }, message: { conversation: "halo live" } },
    { logPath, maxMessages: 100 }
  );
  const foundRam = await findGhostMessage("g@g.us", "LIVE1", { logPath });
  assert.equal(foundRam.source, "ram");
});

test("WA protocol tricks (.rvo, .toviewonce, .toptv, .fakequote, .editpesan) and call reject work", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  const originalAutoReject = cfg.AUTO_REJECT_CALLS;
  cfg.DRY_RUN = false;
  cfg.AUTO_REJECT_CALLS = true;
  t.after(() => {
    cfg.DRY_RUN = originalDryRun;
    cfg.AUTO_REJECT_CALLS = originalAutoReject;
    callNoticeCooldowns.clear();
    ghostRamCache.clear();
    viewOnceBufferCache.clear();
  });

  const sent = [];
  const rejected = [];
  const sock = {
    sendMessage: async (jid, content, opts) => {
      const idx = sent.length + 1;
      sent.push({ jid, content, opts });
      return { key: { remoteJid: jid, fromMe: true, id: `SENT_${idx}` } };
    },
    rejectCall: async (id, from) => rejected.push({ id, from }),
  };

  const fakeDownload = async () => Readable.from([Buffer.from("media-payload")]);

  // .rvo pada quoted viewOnceMessageV2 yang memiliki url/directPath
  await handleWaProtocolCommand(
    sock,
    "g@g.us",
    "6281@s.whatsapp.net",
    ".rvo",
    {
      message: {
        extendedTextMessage: {
          text: ".rvo",
          contextInfo: {
            quotedMessage: {
              viewOnceMessageV2: {
                message: { imageMessage: { mimetype: "image/jpeg", url: "https://mmg.whatsapp.net/x", caption: "rahasia" } },
              },
            },
          },
        },
      },
    },
    { downloadMediaMessage: fakeDownload }
  );
  assert.deepEqual(sent.at(-1).content.image, Buffer.from("media-payload"));
  assert.match(sent.at(-1).content.caption, /ViewOnce Dibuka/);

  // .rvo dm ketika quotedMessage kosong (tanpa url/directPath), fallback ke cache ViewOnce/Ghost & kirim ke DM pengirim
  const voDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot-rvo-"));
  const voLogPath = path.join(voDir, "vo.jsonl");
  t.after(async () => fs.rm(voDir, { recursive: true, force: true }));
  await recordGhostMessage(
    {
      key: { remoteJid: "g@g.us", id: "VO_STRIPPED", participant: "6282@s.whatsapp.net" },
      message: {
        viewOnceMessageV2: {
          message: { imageMessage: { mimetype: "image/jpeg", directPath: "/v/t62", mediaKey: Buffer.from("secretkey"), caption: "rahasia dm" } },
        },
      },
    },
    { logPath: voLogPath, downloadMediaMessage: fakeDownload }
  );
  await handleWaProtocolCommand(
    sock,
    "g@g.us",
    "6281@s.whatsapp.net",
    ".rvo dm",
    {
      message: {
        extendedTextMessage: {
          text: ".rvo dm",
          contextInfo: {
            stanzaId: "VO_STRIPPED",
            quotedMessage: {
              viewOnceMessageV2: {
                message: { imageMessage: { mimetype: "image/jpeg" } },
              },
            },
          },
        },
      },
    },
    { downloadMediaMessage: fakeDownload, logPath: voLogPath }
  );
  assert.equal(sent.at(-1).jid, "6281@s.whatsapp.net");
  assert.deepEqual(sent.at(-1).content.image, Buffer.from("media-payload"));

  // Jika stripped total tanpa jejak di cache/log, balas penjelasan yang ramah
  await handleWaProtocolCommand(
    sock,
    "g@g.us",
    "6281@s.whatsapp.net",
    ".rvo dm",
    {
      message: {
        extendedTextMessage: {
          text: ".rvo dm",
          contextInfo: {
            stanzaId: "MISSING_VO",
            quotedMessage: {
              viewOnceMessageV2: { message: { imageMessage: { mimetype: "image/jpeg" } } },
            },
          },
        },
      },
    },
    { logPath: voLogPath }
  );
  assert.match(sent.at(-1).content.text, /belum tercatat di cache\/log bot/);

  // Rekam ViewOnce terbungkus deviceSentMessage + ptvMessage dan cari lintas JID (LID vs PN)
  await recordGhostMessage(
    {
      key: { remoteJid: "166726@lid", id: "VO_PTV", fromMe: true },
      message: {
        deviceSentMessage: {
          destinationJid: "g@g.us",
          message: {
            viewOnceMessageV2: {
              message: { ptvMessage: { mimetype: "video/mp4", directPath: "/v/t62-ptv", mediaKey: Buffer.from("ptvkey") } },
            },
          },
        },
      },
    },
    { logPath: voLogPath, downloadMediaMessage: fakeDownload }
  );
  await handleWaProtocolCommand(
    sock,
    "g@g.us",
    "6281@s.whatsapp.net",
    ".rvo",
    {
      message: {
        extendedTextMessage: {
          text: ".rvo",
          contextInfo: {
            stanzaId: "VO_PTV",
            quotedMessage: { viewOnceMessageV2: { message: { ptvMessage: {} } } },
          },
        },
      },
    },
    { downloadMediaMessage: fakeDownload, logPath: voLogPath }
  );
  assert.deepEqual(sent.at(-1).content.video, Buffer.from("media-payload"));

  // Server menahan view_once (unavailable stub) -> pesan diagnosis yang tepat
  await recordGhostMessage(
    { key: { remoteJid: "g@g.us", id: "VO_UNAVAIL", isViewOnce: true } },
    { logPath: voLogPath }
  );
  await handleWaProtocolCommand(
    sock,
    "g@g.us",
    "6281@s.whatsapp.net",
    ".rvo",
    {
      message: {
        extendedTextMessage: {
          text: ".rvo",
          contextInfo: {
            stanzaId: "VO_UNAVAIL",
            quotedMessage: { viewOnceMessageV2: { message: { imageMessage: {} } } },
          },
        },
      },
    },
    { logPath: voLogPath }
  );
  assert.match(sent.at(-1).content.text, /Server WhatsApp menahan payload/);

  // .toviewonce
  await handleWaProtocolCommand(
    sock,
    "g@g.us",
    "6281@s.whatsapp.net",
    ".toviewonce lihat sekali",
    { message: { imageMessage: { mimetype: "image/jpeg" } } },
    { downloadMediaMessage: fakeDownload }
  );
  assert.equal(sent.at(-1).content.viewOnce, true);

  // .toptv
  await handleWaProtocolCommand(
    sock,
    "g@g.us",
    "6281@s.whatsapp.net",
    ".toptv",
    { message: { videoMessage: { mimetype: "video/mp4" } } },
    { downloadMediaMessage: fakeDownload }
  );
  assert.equal(sent.at(-1).content.ptv, true);

  // .fakequote
  await handleWaProtocolCommand(sock, "g@g.us", "6281@s.whatsapp.net", ".fakequote @628222 | aku traktir | makasih bro", {});
  assert.equal(sent.at(-1).opts.quoted.message.conversation, "aku traktir");

  // .editpesan
  await handleWaProtocolCommand(sock, "g@g.us", "6281@s.whatsapp.net", ".editpesan Memuat | Selesai!", {}, { editDelayMs: 1 });
  assert.equal(sent.at(-1).content.text, "Selesai!");
  assert.ok(sent.at(-1).content.edit?.id);

  // Auto-Reject Call
  await handleIncomingCalls(sock, [{ id: "CALL1", from: "628555@s.whatsapp.net", status: "offer" }]);
  assert.deepEqual(rejected, [{ id: "CALL1", from: "628555@s.whatsapp.net" }]);
  assert.match(sent.at(-1).content.text, /Panggilan ditolak otomatis/);
});

test(".play, .ytsearch, .whois, .ssl, .backup, .xp/.rank, and .menfess work properly", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bot-play-"));
  const originalDryRun = cfg.DRY_RUN;
  const originalMp3Dir = cfg.MP3_OUTPUT_DIR;
  cfg.DRY_RUN = false;
  cfg.MP3_OUTPUT_DIR = dir;
  t.after(async () => {
    cfg.DRY_RUN = originalDryRun;
    cfg.MP3_OUTPUT_DIR = originalMp3Dir;
    activeMenfessSessions.clear();
    await fs.rm(dir, { recursive: true, force: true });
  });

  const xpMap = {};
  patchStore(t, {
    getGroupMemberCommandLastUsedAt: () => 0,
    markGroupMemberCommandUsed: () => {},
    getChatXp: (g, n) => xpMap[`${g}:${n}`] || { xp: 260, messages: 18 },
    listTopChatXp: () => [{ number: "628100", xp: 260, messages: 18 }],
    isBotAdmin: () => true,
  });

  const sent = [];
  const sock = {
    sendPresenceUpdate: async () => {},
    sendMessage: async (jid, content) => {
      const idx = sent.length + 1;
      sent.push({ jid, content });
      return { key: { remoteJid: jid, fromMe: true, id: `KEY_${idx}` } };
    },
  };

  const mockYtDlp = async (url, opts) => {
    if (String(url).startsWith("ytsearch")) {
      return {
        entries: [{ id: "dQw4w9WgXcQ", title: "Lagu Contoh", duration: 190, uploader: "Channel Uji" }],
      };
    }
    if (opts.dumpSingleJson) {
      return { id: "dQw4w9WgXcQ", title: "Lagu Contoh", duration: 190 };
    }
    const mp3Path = opts.output.replace("%(ext)s", "mp3");
    await fs.writeFile(mp3Path, Buffer.from("ID3dummy"));
    return "";
  };

  await handlePlayOrYtSearchCommand(sock, "g@g.us", "628100@s.whatsapp.net", ".yts lagu santai", { ytDlpImpl: mockYtDlp });
  assert.match(sent.at(-1).content.text, /Lagu Contoh/);

  await handlePlayOrYtSearchCommand(sock, "g@g.us", "628100@s.whatsapp.net", ".play lagu santai", { ytDlpImpl: mockYtDlp });
  assert.equal(sent.at(-1).content.mimetype, "audio/mpeg");

  // .whois & .ssl
  await handleNetInspectCommand(sock, "g@g.us", ".whois localhost");
  assert.match(sent.at(-1).content.text, /tidak valid/i);
  await handleNetInspectCommand(sock, "g@g.us", ".whois gnu.org", {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ldhName: "GNU.ORG",
        status: ["clientTransferProhibited"],
        events: [{ eventAction: "registration", eventDate: "1995-01-01" }],
        nameservers: [{ ldhName: "ns1.gnu.org" }],
      }),
    }),
  });
  assert.match(sent.at(-1).content.text, /GNU\.ORG/);

  const fakeSocket = new EventEmitter();
  fakeSocket.getPeerCertificate = () => ({ subject: { CN: "gnu.org" }, issuer: { O: "Let's Encrypt" }, valid_to: "Dec 31 2027 GMT" });
  fakeSocket.getProtocol = () => "TLSv1.3";
  fakeSocket.authorized = true;
  fakeSocket.end = () => {};
  await handleNetInspectCommand(sock, "g@g.us", ".ssl gnu.org", {
    dnsLookup: async () => ({ address: "209.51.188.148" }),
    tlsConnect: (_opts, cb) => {
      queueMicrotask(cb);
      return fakeSocket;
    },
  });
  assert.match(sent.at(-1).content.text, /Let's Encrypt/);

  // .backup hanya owner, ditolak untuk Bot Admin
  await handleBotAdminCommand(sock, ".backup", "admin@s.whatsapp.net");
  assert.match(sent.at(-1).content.text, /khusus Owner/i);
  await handleOwnerCommand(sock, ".backup", "owner@s.whatsapp.net");
  assert.equal(sent.at(-1).content.mimetype, "application/json");

  // .rank & .menfess
  await handleXpCommand(sock, "g@g.us", "628100@s.whatsapp.net", ".rank", {});
  assert.equal(sent.at(-1).content.mimetype, "image/png");
  assert.match(sent.at(-1).content.caption, /Level \*4\*/);

  await handleMenfessCommand(sock, "628100@s.whatsapp.net", "628100@s.whatsapp.net", ".menfess 08999888777 | Halo!");
  assert.equal(sent.at(-2).jid, "628999888777@s.whatsapp.net");
  await handleMenfessCommand(sock, "628999888777@s.whatsapp.net", "628999888777@s.whatsapp.net", ".balasmenfess Halo juga!");
  assert.equal(sent.at(-2).jid, "628100@s.whatsapp.net");

  assert.match(MENU_TEXT, /\.ghost/);
  assert.match(MENU_TEXT, /\.rvo/);
  assert.match(MENU_TEXT, /\.play/);
  assert.match(MENU_TEXT, /\.backup/);
});
