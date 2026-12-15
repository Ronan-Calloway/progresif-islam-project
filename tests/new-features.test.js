const assert = require("node:assert/strict");
const { test } = require("node:test");
const cfg = require("../config.js");
const state = require("../src/core/state.js");
const store = require("../src/core/store.js");
const { sendMenu } = require("../src/commands/info/menu.js");
const { clearChatAiMemory, handleProviderAiChat, handleResetAiCommand } = require("../src/commands/ai/providers.js");
const { handleMathAiChat } = require("../src/commands/ai/mathai.js");
const { handleOcrCommand } = require("../src/commands/utilities/ocr.js");
const { transcribeAudioBuffer } = require("../src/services/transcription.js");
const { lookupKbbi, searchWikipedia } = require("../src/services/reference.js");
const { fetchPrayerSchedule, fetchQuranVerse } = require("../src/services/islamic.js");
const { handleGroupNoteCommand } = require("../src/commands/community/notes.js");
const { renderWelcomeCard } = require("../src/services/welcome-card.js");
const { handleGroupParticipantsUpdate } = require("../src/handlers/group-participants.js");
const { parseMediaCommandArgs } = require("../src/commands/utilities/media.js");
const { validateMediaUrl } = require("../src/services/media-downloader.js");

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

test("menu supports minimalist category filtering", async () => {
  const messages = [];
  const sock = { sendMessage: async (jid, content) => messages.push({ jid, ...content }) };
  await sendMenu(sock, "chat@s.whatsapp.net", "ai");
  assert.equal(messages.length, 1);
  assert.match(messages[0].text, /MENU AI/);
  assert.match(messages[0].text, /\.ocr/);
  assert.match(messages[0].text, /\.stt/);
});

test("AI provider chat preserves multi-turn conversation memory and resets on .resetai", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalDryRun = cfg.DRY_RUN;
  const originalEnabled = cfg.AI_PROVIDER_CHAT_ENABLED;
  const originalGroqKey = cfg.GROQ_API_KEY;
  t.after(() => {
    globalThis.fetch = originalFetch;
    cfg.DRY_RUN = originalDryRun;
    cfg.AI_PROVIDER_CHAT_ENABLED = originalEnabled;
    cfg.GROQ_API_KEY = originalGroqKey;
    state.aiConversations.clear();
  });
  patchStore(t, {
    getGroupMemberCommandLastUsedAt: () => 0,
    markGroupMemberCommandUsed: () => {},
  });
  cfg.DRY_RUN = false;
  cfg.AI_PROVIDER_CHAT_ENABLED = true;
  cfg.GROQ_API_KEY = "gsk_test_123";
  clearChatAiMemory("chat@s.whatsapp.net");

  const bodies = [];
  globalThis.fetch = async (_url, options) => {
    const parsed = JSON.parse(options.body);
    bodies.push(parsed);
    return {
      ok: true,
      text: async () => JSON.stringify({
        choices: [{ message: { content: `Balasan ke-${bodies.length}` } }],
      }),
    };
  };

  const messages = [];
  const sock = { sendMessage: async (jid, content) => messages.push({ jid, ...content }) };

  await handleProviderAiChat(sock, "chat@s.whatsapp.net", "6281@s.whatsapp.net", ".groq Halo AI");
  await handleProviderAiChat(sock, "chat@s.whatsapp.net", "6281@s.whatsapp.net", ".groq Lanjutkan");

  assert.equal(bodies[0].messages.length, 2);
  assert.equal(bodies[1].messages.length, 4);
  assert.equal(bodies[1].messages[1].content, "Halo AI");
  assert.equal(bodies[1].messages[2].content, "Balasan ke-1");
  assert.equal(bodies[1].messages[3].content, "Lanjutkan");

  await handleResetAiCommand(sock, "chat@s.whatsapp.net");
  await handleProviderAiChat(sock, "chat@s.whatsapp.net", "6281@s.whatsapp.net", ".groq Baru lagi");
  assert.equal(bodies[2].messages.length, 2);
});

test("transcribeAudioBuffer calls Groq Whisper and redacts API key on error", async () => {
  let calledUrl;
  let calledHeaders;
  const transcript = await transcribeAudioBuffer(
    Buffer.from("OggS-audio"),
    { mimetype: "audio/ogg; codecs=opus", language: "id" },
    { GROQ_API_KEY: "gsk_secret_abc", GROQ_STT_MODEL: "whisper-large-v3-turbo", GROQ_STT_TIMEOUT_MS: 5000 },
    async (url, options) => {
      calledUrl = url;
      calledHeaders = options.headers;
      return {
        ok: true,
        text: async () => JSON.stringify({ text: "Assalamualaikum semua" }),
      };
    }
  );
  assert.equal(calledUrl, "https://api.groq.com/openai/v1/audio/transcriptions");
  assert.equal(calledHeaders.Authorization, "Bearer gsk_secret_abc");
  assert.equal(transcript, "Assalamualaikum semua");

  await assert.rejects(
    transcribeAudioBuffer(
      Buffer.from("OggS-audio"),
      {},
      { GROQ_API_KEY: "gsk_secret_abc" },
      async () => ({
        ok: false,
        status: 401,
        text: async () => JSON.stringify({ error: { message: "Bad key gsk_secret_abc" } }),
      })
    ),
    (err) => {
      assert.doesNotMatch(err.message, /gsk_secret_abc/);
      assert.match(err.message, /\[REDACTED\]/);
      return true;
    }
  );
});

test(".ocr and photo .mathai process image messages via vision endpoint", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  const originalProxyKey = cfg.IMAGE_SKIN_PROXY_API_KEY;
  const originalMathKey = cfg.MATH_AI_PROXY_API_KEY;
  const originalChatEnabled = cfg.OLLAMA_CHAT_ENABLED;
  t.after(() => {
    cfg.DRY_RUN = originalDryRun;
    cfg.IMAGE_SKIN_PROXY_API_KEY = originalProxyKey;
    cfg.MATH_AI_PROXY_API_KEY = originalMathKey;
    cfg.OLLAMA_CHAT_ENABLED = originalChatEnabled;
  });
  patchStore(t, {
    getGroupMemberCommandLastUsedAt: () => 0,
    markGroupMemberCommandUsed: () => {},
    getDailyCommandCount: () => 0,
    incrementDailyCommandCount: () => 1,
  });
  cfg.DRY_RUN = false;
  cfg.OLLAMA_CHAT_ENABLED = true;
  cfg.IMAGE_SKIN_PROXY_API_KEY = "sk-vision-key";
  cfg.MATH_AI_PROXY_API_KEY = "sk-vision-key";

  // Valid 1x1 PNG
  const tinyPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64"
  );
  const downloadMock = async () => (async function* () { yield tinyPng; })();

  const ocrMessages = [];
  await handleOcrCommand(
    { sendMessage: async (jid, content) => ocrMessages.push({ jid, ...content }) },
    "chat@s.whatsapp.net",
    "6281@s.whatsapp.net",
    ".ocr",
    { key: {}, message: { imageMessage: { mimetype: "image/png", fileLength: tinyPng.length } } },
    {
      downloadMediaMessage: downloadMock,
      fetchImpl: async () => ({
        ok: true,
        text: async () => JSON.stringify({ choices: [{ message: { content: "x^2 + 2x = 8" } }] }),
      }),
    }
  );
  assert.match(ocrMessages[0].text, /x\^2 \+ 2x = 8/);

  const mathMessages = [];
  await handleMathAiChat(
    { sendMessage: async (jid, content) => mathMessages.push({ jid, ...content }) },
    "chat@s.whatsapp.net",
    "6281@s.whatsapp.net",
    ".mathai",
    {
      message: { key: {}, message: { imageMessage: { mimetype: "image/png", fileLength: tinyPng.length } } },
      downloadMediaMessage: downloadMock,
      fetchImpl: async () => ({
        ok: true,
        text: async () => JSON.stringify({ choices: [{ message: { content: "Jawaban akhir:\n\\[\\boxed{x = 2}\\]" } }] }),
      }),
    }
  );
  assert.equal(mathMessages.at(-1).mimetype, "image/png");
});

test("reference & islamic services parse Wikipedia, KBBI, Quran, and Prayer times", async () => {
  const wiki = await searchWikipedia("en:Algorithm", 5000, async (url) => {
    assert.match(String(url), /en\.wikipedia\.org\/api\/rest_v1\/page\/summary\/Algorithm/);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        title: "Algorithm",
        description: "Finite sequence of instructions",
        extract: "In mathematics and computer science, an algorithm is...",
        content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Algorithm" } },
      }),
    };
  });
  assert.equal(wiki.title, "Algorithm");

  const kbbi = await lookupKbbi("daring", 5000, async () => ({
    ok: true,
    text: async () => "<h2>daring</h2><ol><li><i>a</i> dalam jaringan, terhubung melalui jejaring komputer</li></ol>",
  }));
  assert.equal(kbbi.word, "daring");
  assert.match(kbbi.definitions[0], /dalam jaringan/);

  const quran = await fetchQuranVerse("2:255", 5000, async () => ({
    ok: true,
    json: async () => ({
      data: {
        nomor: 2,
        namaLatin: "Al-Baqarah",
        arti: "Sapi",
        jumlahAyat: 286,
        ayat: [{ nomorAyat: 255, teksArab: "اللَّهُ...", teksLatin: "Allahu...", teksIndonesia: "Allah, tidak ada tuhan..." }],
      },
    }),
  }));
  assert.equal(quran.mode, "ayah");
  assert.equal(quran.namaLatin, "Al-Baqarah");

  const sholat = await fetchPrayerSchedule("Jakarta", 5000, async (url) => {
    if (String(url).includes("/kota/cari/")) {
      return { ok: true, json: async () => ({ data: [{ id: "1301", lokasi: "KOTA JAKARTA" }] }) };
    }
    return {
      ok: true,
      json: async () => ({
        data: {
          lokasi: "KOTA JAKARTA",
          daerah: "DKI JAKARTA",
          jadwal: { tanggal: "Selasa, 15/12/2026", imsak: "04:01", subuh: "04:11", terbit: "05:30", dhuha: "05:58", dzuhur: "11:48", ashar: "15:13", maghrib: "18:01", isya: "19:16" },
        },
      }),
    };
  }, new Date("2026-12-15T10:00:00Z"));
  assert.equal(sholat.lokasi, "KOTA JAKARTA");
  assert.equal(sholat.jadwal.subuh, "04:11");
});

test("group notes allow admins to add/delete and members to read/list", async (t) => {
  const notes = {};
  patchStore(t, {
    getGroupNote: (_g, key) => notes[key] || null,
    setGroupNote: (_g, key, val) => { notes[key] = val; },
    deleteGroupNote: (_g, key) => {
      if (!notes[key]) return false;
      delete notes[key];
      return true;
    },
    listGroupNotes: () => Object.entries(notes).map(([key, v]) => ({ key, ...v })),
  });

  const messages = [];
  const sock = {
    groupMetadata: async () => ({
      participants: [
        { id: "628111@s.whatsapp.net", admin: "admin" },
        { id: "628222@s.whatsapp.net", admin: null },
      ],
    }),
    sendMessage: async (jid, content) => messages.push({ jid, ...content }),
  };
  const group = { jid: "group@g.us", name: "Grup Uji" };

  // Anggota biasa ditolak saat .addnote
  await handleGroupNoteCommand(sock, group, "628222@s.whatsapp.net", ".addnote Aturan | Dilarang spam", {});
  assert.match(messages.at(-1).text, /Hanya admin grup/);

  // Admin grup berhasil .addnote
  await handleGroupNoteCommand(sock, group, "628111@s.whatsapp.net", ".addnote Aturan | Dilarang spam", {});
  assert.match(messages.at(-1).text, /disimpan/);

  // Anggota biasa bisa .listnote & .note
  await handleGroupNoteCommand(sock, group, "628222@s.whatsapp.net", ".listnote", {});
  assert.match(messages.at(-1).text, /Aturan/);
  await handleGroupNoteCommand(sock, group, "628222@s.whatsapp.net", ".note aturan", {});
  assert.match(messages.at(-1).text, /Dilarang spam/);

  // Admin grup berhasil .delnote
  await handleGroupNoteCommand(sock, group, "628111@s.whatsapp.net", ".delnote aturan", {});
  assert.match(messages.at(-1).text, /dihapus/);
});

test("welcome card renders 1000x520 PNG and group-participants sends welcome image", async (t) => {
  const card = await renderWelcomeCard({
    groupName: "[]=[ Furry Ngbrol ]=[]",
    memberName: "@628123456789",
    memberCount: 116,
  });
  assert.equal(card.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.equal(card.readUInt32BE(16), 1000);
  assert.equal(card.readUInt32BE(20), 520);

  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup Uji" }),
  });

  const messages = [];
  const sock = {
    user: { id: "628999@s.whatsapp.net" },
    groupMetadata: async () => ({
      subject: "Grup Uji",
      participants: [{ id: "628111@s.whatsapp.net" }, { id: "628222@s.whatsapp.net" }],
    }),
    profilePictureUrl: async () => null,
    sendMessage: async (jid, content) => messages.push({ jid, ...content }),
  };

  await handleGroupParticipantsUpdate(sock, {
    id: "group@g.us",
    action: "add",
    participants: [{ id: "628111@s.whatsapp.net" }],
  });

  assert.equal(messages.length, 1);
  assert.equal(messages[0].mimetype, "image/png");
  assert.equal(messages[0].image.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.match(messages[0].caption, /Selamat datang @628111/);
});

test("social media downloader validates platform URLs, blocks local hosts, and parses mp3/mp4 flags", () => {
  assert.equal(validateMediaUrl("https://www.tiktok.com/@user/video/12345", "tiktok"), "https://www.tiktok.com/@user/video/12345");
  assert.equal(validateMediaUrl("https://www.instagram.com/reel/abc/", "tiktok"), null);
  assert.equal(validateMediaUrl("https://www.instagram.com/reel/abc/", "instagram"), "https://www.instagram.com/reel/abc/");
  assert.equal(validateMediaUrl("https://x.com/user/status/999", "twitter"), "https://x.com/user/status/999");
  assert.equal(validateMediaUrl("https://www.facebook.com/watch/?v=123", "facebook"), "https://www.facebook.com/watch/?v=123");
  assert.equal(validateMediaUrl("https://youtu.be/dQw4w9WgXcQ?list=RD123"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(validateMediaUrl("http://127.0.0.1:8080/video.mp4"), null);
  assert.equal(validateMediaUrl("file:///etc/passwd"), null);

  assert.deepEqual(parseMediaCommandArgs("tiktok", "https://vm.tiktok.com/abc/"), {
    platform: "tiktok",
    format: "mp4",
    url: "https://vm.tiktok.com/abc/",
  });
  assert.deepEqual(parseMediaCommandArgs("ig", "mp3 https://www.instagram.com/reel/abc/"), {
    platform: "instagram",
    format: "mp3",
    url: "https://www.instagram.com/reel/abc/",
  });
});
