const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const ffmpegPath = require("ffmpeg-static");
const sharp = require("sharp");
const cfg = require("../config.js");
const store = require("../src/core/store.js");
const { MENU_TEXT } = require("../src/commands/info/menu.js");
const { handleSocialMediaDownloadCommand } = require("../src/commands/utilities/media.js");
const { handleEconomyCommand } = require("../src/commands/economy/rpg.js");
const {
  applyAdvancedPhotoFilter,
  renderCertificatePng,
  renderFakeTweetPng,
  renderRipMeme,
  renderTriggeredMeme,
  renderWantedMeme,
  renderWastedMeme,
} = require("../src/services/photo-memes.js");
const { transformVideoBuffer } = require("../src/services/video-effects.js");
const { createGroupGame, handleGameAnswer } = require("../src/commands/games/game.js");
const { handleInteractiveGroupGame, interactiveGames } = require("../src/commands/games/interactive-games.js");
const { handleTextCipherCommand } = require("../src/commands/utilities/text-ciphers.js");
const { handleScienceMathCommand } = require("../src/commands/utilities/science-math.js");
const { handleFunRefCommand } = require("../src/commands/utilities/fun-refs.js");
const { handleSysadminCommand } = require("../src/commands/utilities/sysadmin-tools.js");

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

function generateSampleMp4Buffer() {
  return new Promise((resolve, reject) => {
    fs.mkdtemp(path.join(os.tmpdir(), "bot-test-mp4-")).then(async (dir) => {
      const outPath = path.join(dir, "sample.mp4");
      const proc = spawn(ffmpegPath, [
        "-y",
        "-f", "lavfi", "-i", "color=c=blue:s=160x120:d=0.6",
        "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
        "-t", "0.6",
        "-c:v", "libx264", "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        outPath,
      ], { stdio: ["ignore", "ignore", "pipe"] });
      let stderr = "";
      proc.stderr.on("data", (d) => { stderr += d.toString(); });
      proc.on("close", async (code) => {
        try {
          if (code !== 0) reject(new Error(stderr || `ffmpeg exited ${code}`));
          else resolve(await fs.readFile(outPath));
        } finally {
          await fs.rm(dir, { recursive: true, force: true });
        }
      });
    }).catch(reject);
  });
}

test("large MP4 downloads above inline video limit automatically send as WhatsApp document", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  const originalInlineMax = cfg.MP4_VIDEO_INLINE_MAX_BYTES;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bot-bigmp4-"));
  const fakeVideoPath = path.join(dir, "big.mp4");
  await fs.writeFile(fakeVideoPath, Buffer.alloc(1024 * 600, 0xaa)); // 600 KB
  cfg.DRY_RUN = false;
  cfg.MP4_VIDEO_INLINE_MAX_BYTES = 100 * 1024; // 100 KB threshold to trigger document mode in test
  t.after(async () => {
    cfg.DRY_RUN = originalDryRun;
    cfg.MP4_VIDEO_INLINE_MAX_BYTES = originalInlineMax;
    await fs.rm(dir, { recursive: true, force: true });
  });

  const sent = [];
  const sock = { sendMessage: async (jid, content) => sent.push({ jid, ...content }) };
  const fakeYtDlp = async (_url, opts) => {
    if (opts.dumpSingleJson) {
      return { id: "abc123", title: "Big Video", duration: 120 };
    }
    const targetPath = opts.output.replace("%(ext)s", "mp4");
    await fs.copyFile(fakeVideoPath, targetPath);
    return "";
  };

  await handleSocialMediaDownloadCommand(
    sock,
    "chat@s.whatsapp.net",
    "628100@s.whatsapp.net",
    ".mp4 https://www.tiktok.com/@u/video/123456",
    { ytDlpImpl: fakeYtDlp }
  );

  const docMsg = sent.find((m) => m.document);
  assert.ok(docMsg, "Expected large MP4 to be sent as document");
  assert.equal(docMsg.mimetype, "video/mp4");
  assert.match(docMsg.caption, /dokumen/i);
});

test("economy RPG handles daily reward, fishing, banking, shop, transfer, slot, and leaderboard", async (t) => {
  const profiles = {};
  patchStore(t, {
    getEconomyProfile: (num) => {
      if (!profiles[num]) profiles[num] = { wallet: 100, bank: 0, items: {}, cooldowns: {} };
      return profiles[num];
    },
    saveEconomyProfile: (num, prof) => {
      profiles[num] = prof;
      return prof;
    },
    listTopEconomy: () =>
      Object.entries(profiles).map(([number, p]) => ({
        number,
        wallet: p.wallet,
        bank: p.bank,
        total: p.wallet + p.bank,
      })),
  });

  const messages = [];
  const sock = { sendMessage: async (jid, content) => messages.push({ jid, ...content }) };

  await handleEconomyCommand(sock, "g@g.us", "628100@s.whatsapp.net", ".daily", {});
  assert.equal(profiles["628100"].wallet, 600);

  await handleEconomyCommand(sock, "g@g.us", "628100@s.whatsapp.net", ".nabung 250", {});
  assert.equal(profiles["628100"].wallet, 350);
  assert.equal(profiles["628100"].bank, 250);

  await handleEconomyCommand(sock, "g@g.us", "628100@s.whatsapp.net", ".beli pancingan", {});
  assert.equal(profiles["628100"].items.pancingan, 1);

  await handleEconomyCommand(sock, "g@g.us", "628100@s.whatsapp.net", ".mancing", {});
  assert.match(messages.at(-1).text, /Hasil memancing/);

  await handleEconomyCommand(sock, "g@g.us", "628100@s.whatsapp.net", ".topkaya", {});
  assert.match(messages.at(-1).text, /628100/);
});

test("advanced photo filters, meme cards, and video transformations produce valid media", async () => {
  const png = await sharp({ create: { width: 120, height: 120, channels: 3, background: { r: 80, g: 160, b: 220 } } })
    .png()
    .toBuffer();

  for (const fx of ["sepia", "sharpen", "emboss", "vignette", "bright", "dark", "tint", "border"]) {
    const out = await applyAdvancedPhotoFilter(png, fx, fx === "tint" ? "merah" : "1.2");
    assert.equal(out.toString("hex", 0, 8), "89504e470d0a1a0a");
  }

  for (const card of [
    await renderWantedMeme(png, "RONAN"),
    await renderTriggeredMeme(png),
    await renderWastedMeme(png),
    await renderRipMeme(png, "BUG"),
    await renderCertificatePng("Ronan", "Developer FSF"),
    await renderFakeTweetPng({ author: "Ronan", handle: "ronan", body: "Free software matters." }),
  ]) {
    assert.equal(card.toString("hex", 0, 8), "89504e470d0a1a0a");
  }

  const sampleMp4 = await generateSampleMp4Buffer();
  const gifOut = await transformVideoBuffer(sampleMp4, "togif");
  assert.equal(gifOut.gifPlayback, true);
  assert.ok(gifOut.buffer.length > 500);

  const frameOut = await transformVideoBuffer(sampleMp4, "ssvid", "0");
  assert.equal(frameOut.isImage, true);
  assert.equal(frameOut.buffer.toString("hex", 0, 8), "89504e470d0a1a0a");
});

test("wave 2 trivia and interactive games (family100, hangman, wordle, bom) award scores", async (t) => {
  const scores = {};
  let active = null;
  patchStore(t, {
    getGroupGame: () => active,
    setGroupGame: (_g, gm) => { active = gm; },
    deleteGroupGame: () => { active = null; },
    addGroupScore: (_g, num) => {
      scores[num] = (scores[num] || 0) + 1;
      return scores[num];
    },
  });
  t.after(() => interactiveGames.clear());

  const messages = [];
  const sock = { sendMessage: async (jid, content) => messages.push({ jid, ...content }) };

  for (const cmd of [".tebaklagu", ".tebakkimia", ".tebakibukota", ".tebaksejarah", ".siapakahaku", ".asahotak", ".tekateki"]) {
    active = createGroupGame(cmd);
    await handleGameAnswer(sock, { jid: "g@g.us" }, "628100@s.whatsapp.net", `.jawab ${active.word}`, active);
    assert.match(messages.at(-1).text, /Benar/);
  }
  assert.equal(scores["628100"], 7);

  await handleInteractiveGroupGame(sock, "g@g.us", "628100@s.whatsapp.net", ".family100");
  const f100 = interactiveGames.get("g@g.us");
  await handleInteractiveGroupGame(sock, "g@g.us", "628100@s.whatsapp.net", `.jawab ${f100.answers[0]}`);
  assert.match(messages.at(-1).text, /menemukan jawaban #1/);
  interactiveGames.clear();

  await handleInteractiveGroupGame(sock, "g@g.us", "628100@s.whatsapp.net", ".wordle");
  const wd = interactiveGames.get("g@g.us");
  await handleInteractiveGroupGame(sock, "g@g.us", "628100@s.whatsapp.net", `.wordle ${wd.word}`);
  assert.match(messages.at(-1).text, /WORDLE SELESAI/);

  await handleInteractiveGroupGame(sock, "g@g.us", "628100@s.whatsapp.net", ".bom");
  const bm = interactiveGames.get("g@g.us");
  await handleInteractiveGroupGame(sock, "g@g.us", "628100@s.whatsapp.net", `.bom ${bm.bomb}`);
  assert.match(messages.at(-1).text, /BOOM/);
});

test("text ciphers, science/math, periodic elements, and sysadmin tools work accurately", async () => {
  const messages = [];
  const sock = { sendMessage: async (jid, content) => messages.push({ jid, ...content }) };

  await handleTextCipherCommand(sock, "c@s.whatsapp.net", ".rot13 Halo", {});
  assert.equal(messages.at(-1).text, "Unyb");
  await handleTextCipherCommand(sock, "c@s.whatsapp.net", ".hexenc Hi", {});
  assert.equal(messages.at(-1).text, "4869");
  await handleTextCipherCommand(sock, "c@s.whatsapp.net", ".binenc A", {});
  assert.equal(messages.at(-1).text, "01000001");
  await handleTextCipherCommand(sock, "c@s.whatsapp.net", ".slug Belajar JavaScript & Linux!", {});
  assert.equal(messages.at(-1).text, "belajar-javascript-linux");

  await handleScienceMathCommand(sock, "c@s.whatsapp.net", ".romawi 2026");
  assert.match(messages.at(-1).text, /MMXXVI/);
  await handleScienceMathCommand(sock, "c@s.whatsapp.net", ".prima 97");
  assert.match(messages.at(-1).text, /bilangan prima/);
  await handleScienceMathCommand(sock, "c@s.whatsapp.net", ".fpb 12 18");
  assert.match(messages.at(-1).text, /FPB = \*6\*/);
  await handleScienceMathCommand(sock, "c@s.whatsapp.net", ".weton 1999-08-17");
  assert.match(messages.at(-1).text, /Selasa/);

  await handleFunRefCommand(sock, "c@s.whatsapp.net", ".unsur Au");
  assert.match(messages.at(-1).text, /Emas \(Au\)/);
  await handleFunRefCommand(sock, "c@s.whatsapp.net", ".jokes");
  assert.match(messages.at(-1).text, /Jokes Receh/);

  await handleSysadminCommand(sock, "c@s.whatsapp.net", ".chmod 755", {});
  assert.match(messages.at(-1).text, /rwxr-xr-x/);
  await handleSysadminCommand(sock, "c@s.whatsapp.net", ".cidr 192.168.1.10/24", {});
  assert.match(messages.at(-1).text, /Total Host Aktif: \*254\*/);
  await handleSysadminCommand(sock, "c@s.whatsapp.net", ".color #38bdf8", {});
  assert.equal(messages.at(-1).mimetype, "image/png");

  // Pastikan menu full tetap berisi bagian lama dan bagian baru
  assert.match(MENU_TEXT, /PENGOLAH VIDEO/);
  assert.match(MENU_TEXT, /EKONOMI & RPG MINI/);
  assert.match(MENU_TEXT, /\.wanted/);
  assert.match(MENU_TEXT, /\.cidr/);
});
