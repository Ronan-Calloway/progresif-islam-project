const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { test } = require("node:test");
const { proto } = require("@whiskeysockets/baileys");
const ffmpegPath = require("ffmpeg-static");
const {
  convertToSticker,
  convertVideoToAudioStickerAssets,
  getAudioStickerSource,
  getStickerSource,
  installAudioStickerProto,
} = require("../src/services/sticker.js");

const execFileAsync = promisify(execFile);

test("getStickerSource accepts attached and quoted images and animated GIFs", () => {
  const image = { key: {}, message: { imageMessage: { mimetype: "image/jpeg" } } };
  assert.equal(getStickerSource(image).kind, "image");

  const gif = { key: {}, message: { videoMessage: { gifPlayback: true } } };
  assert.equal(getStickerSource(gif).kind, "animation");
  const gifDocument = { key: {}, message: { documentMessage: { mimetype: "image/gif" } } };
  assert.equal(getStickerSource(gifDocument).kind, "animation");

  const reply = {
    key: {},
    message: {
      extendedTextMessage: {
        contextInfo: { quotedMessage: { imageMessage: { mimetype: "image/jpeg" } } },
      },
    },
  };
  assert.equal(getStickerSource(reply).kind, "image");
  assert.equal(getStickerSource({ key: {}, message: { videoMessage: {} } }), null);
});

test("convertToSticker converts static and animated media into WebP", async (t) => {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "wa-sticker-test-"));
  t.after(() => fs.rm(workDir, { recursive: true, force: true }));
  const pngPath = path.join(workDir, "input.png");
  const gifPath = path.join(workDir, "input.gif");

  await execFileAsync(ffmpegPath, [
    "-y", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=0.4",
    "-frames:v", "1", pngPath,
  ]);
  await execFileAsync(ffmpegPath, [
    "-y", "-f", "lavfi", "-i", "color=c=blue:s=64x64:r=5:d=0.4",
    "-loop", "0", gifPath,
  ]);

  for (const [filePath, kind] of [[pngPath, "image"], [gifPath, "animation"]]) {
    const result = await convertToSticker(await fs.readFile(filePath), kind);
    assert.equal(result.toString("ascii", 0, 4), "RIFF");
    assert.equal(result.toString("ascii", 8, 12), "WEBP");
  }
});

test("getAudioStickerSource accepts regular video and rejects GIF", () => {
  const video = { key: {}, message: { videoMessage: { mimetype: "video/mp4", gifPlayback: false } } };
  assert.ok(getAudioStickerSource(video).media);

  const gif = { key: {}, message: { videoMessage: { mimetype: "video/mp4", gifPlayback: true } } };
  assert.match(getAudioStickerSource(gif).error, /Format GIF tidak diterima/);

  const gifDoc = { key: {}, message: { documentMessage: { mimetype: "image/gif" } } };
  assert.match(getAudioStickerSource(gifDoc).error, /Format GIF tidak diterima/);

  const videoDoc = { key: {}, message: { documentMessage: { mimetype: "video/mp4" } } };
  assert.ok(getAudioStickerSource(videoDoc).media);

  const image = { key: {}, message: { imageMessage: { mimetype: "image/png" } } };
  assert.equal(getAudioStickerSource(image), null);
});

test("convertVideoToAudioStickerAssets converts video with audio and rejects silent video", async (t) => {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "wa-audio-sticker-test-"));
  t.after(() => fs.rm(workDir, { recursive: true, force: true }));
  const videoWithAudio = path.join(workDir, "with-audio.mp4");
  const silentVideo = path.join(workDir, "silent.mp4");

  await execFileAsync(ffmpegPath, [
    "-y",
    "-f", "lavfi", "-i", "color=c=green:s=64x64:r=8:d=0.5",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=0.5",
    "-c:v", "mpeg4", "-c:a", "aac", "-shortest", videoWithAudio,
  ]);
  await execFileAsync(ffmpegPath, [
    "-y",
    "-f", "lavfi", "-i", "color=c=yellow:s=64x64:r=8:d=0.5",
    "-c:v", "mpeg4", silentVideo,
  ]);

  const assets = await convertVideoToAudioStickerAssets(await fs.readFile(videoWithAudio));
  assert.equal(assets.sticker.toString("ascii", 0, 4), "RIFF");
  assert.equal(assets.sticker.toString("ascii", 8, 12), "WEBP");
  assert.equal(assets.audio.toString("ascii", 0, 4), "OggS");

  await assert.rejects(
    convertVideoToAudioStickerAssets(await fs.readFile(silentVideo)),
    /tidak memiliki trek suara/
  );
});

test("installAudioStickerProto encodes and decodes audioStickerMessage with embedded audioMessage", () => {
  installAudioStickerProto(proto);
  const original = proto.Message.fromObject({
    audioStickerMessage: {
      message: {
        stickerMessage: {
          url: "https://example.com/sticker.webp",
          mimetype: "image/webp",
          isAnimated: true,
          audioMessage: {
            url: "https://example.com/sound.ogg",
            mimetype: "audio/ogg; codecs=opus",
            seconds: 4,
          },
        },
      },
    },
  });

  const encoded = proto.Message.encode(original).finish();
  const decoded = proto.Message.decode(encoded);
  const sticker = decoded.audioStickerMessage?.message?.stickerMessage;
  assert.equal(sticker?.url, "https://example.com/sticker.webp");
  assert.equal(sticker?.isAnimated, true);
  assert.equal(sticker?.audioMessage?.url, "https://example.com/sound.ogg");
  assert.equal(sticker?.audioMessage?.seconds, 4);
});
