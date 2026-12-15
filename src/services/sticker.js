const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const {
  downloadMediaMessage,
  generateMessageIDV2,
  prepareWAMessageMedia,
  proto,
} = require("@whiskeysockets/baileys");
const { Reader: ProtoReader } = require(
  require.resolve("protobufjs/minimal", {
    paths: [path.dirname(require.resolve("@whiskeysockets/baileys"))],
  })
);
const ffmpegPath = require("ffmpeg-static");
const sharp = require("sharp");
const { trackBotMessageId, unwrapMessageContent } = require("../core/whatsapp.js");

const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const MAX_STICKER_BYTES = 1024 * 1024;
const MAX_ANIMATION_SECONDS = 8;
const CONVERSION_TIMEOUT_MS = 20_000;
const AUDIO_STICKER_PATCHED = Symbol("audioStickerProtoPatched");

function installAudioStickerProto(targetProto = proto) {
  const Message = targetProto?.Message;
  const StickerMessage = Message?.StickerMessage;
  if (!Message || !StickerMessage) return;

  if (!StickerMessage[AUDIO_STICKER_PATCHED]) {
    StickerMessage[AUDIO_STICKER_PATCHED] = true;
    const origStickerEncode = StickerMessage.encode.bind(StickerMessage);
    const origStickerDecode = StickerMessage.decode.bind(StickerMessage);
    const origStickerFromObject = StickerMessage.fromObject.bind(StickerMessage);
    const origStickerToObject = StickerMessage.toObject.bind(StickerMessage);

    StickerMessage.prototype.audioMessage = null;

    StickerMessage.encode = function encodeWithAudio(m, w) {
      const writer = origStickerEncode(m, w);
      if (m?.audioMessage != null && Object.hasOwnProperty.call(m, "audioMessage")) {
        Message.AudioMessage.encode(m.audioMessage, writer.uint32(210).fork()).ldelim();
      }
      return writer;
    };

    StickerMessage.decode = function decodeWithAudio(r, l, e) {
      const bytes = r?.buf
        ? r.buf.subarray(r.pos, l === undefined ? r.len : r.pos + l)
        : r;
      const decoded = origStickerDecode(r, l, e);
      if (bytes) {
        const scan = ProtoReader.create(bytes);
        while (scan.pos < scan.len) {
          const tag = scan.uint32();
          if ((tag >>> 3) === 26) {
            decoded.audioMessage = Message.AudioMessage.decode(scan, scan.uint32());
          } else {
            scan.skipType(tag & 7);
          }
        }
      }
      return decoded;
    };

    StickerMessage.fromObject = function fromObjectWithAudio(d) {
      const obj = origStickerFromObject(d);
      if (d?.audioMessage != null) {
        obj.audioMessage = Message.AudioMessage.fromObject(d.audioMessage);
      }
      return obj;
    };

    StickerMessage.toObject = function toObjectWithAudio(m, o) {
      const obj = origStickerToObject(m, o);
      if (m?.audioMessage != null && Object.hasOwnProperty.call(m, "audioMessage")) {
        obj.audioMessage = Message.AudioMessage.toObject(m.audioMessage, o);
      }
      return obj;
    };
  }

  if (!Message[AUDIO_STICKER_PATCHED]) {
    Message[AUDIO_STICKER_PATCHED] = true;
    const origMsgEncode = Message.encode.bind(Message);
    const origMsgDecode = Message.decode.bind(Message);
    const origMsgFromObject = Message.fromObject.bind(Message);
    const origMsgToObject = Message.toObject.bind(Message);

    Message.prototype.audioStickerMessage = null;

    Message.encode = function encodeWithAudioSticker(m, w) {
      const writer = origMsgEncode(m, w);
      if (m?.audioStickerMessage != null && Object.hasOwnProperty.call(m, "audioStickerMessage")) {
        Message.FutureProofMessage.encode(
          m.audioStickerMessage,
          writer.uint32(1074).fork()
        ).ldelim();
      }
      return writer;
    };

    Message.decode = function decodeWithAudioSticker(r, l, e) {
      const bytes = r?.buf
        ? r.buf.subarray(r.pos, l === undefined ? r.len : r.pos + l)
        : r;
      const decoded = origMsgDecode(r, l, e);
      if (bytes) {
        const scan = ProtoReader.create(bytes);
        while (scan.pos < scan.len) {
          const tag = scan.uint32();
          if ((tag >>> 3) === 134) {
            decoded.audioStickerMessage = Message.FutureProofMessage.decode(scan, scan.uint32());
          } else {
            scan.skipType(tag & 7);
          }
        }
      }
      return decoded;
    };

    Message.fromObject = function fromObjectWithAudioSticker(d) {
      const obj = origMsgFromObject(d);
      if (d?.audioStickerMessage != null) {
        obj.audioStickerMessage = Message.FutureProofMessage.fromObject(d.audioStickerMessage);
      }
      return obj;
    };

    Message.toObject = function toObjectWithAudioSticker(m, o) {
      const obj = origMsgToObject(m, o);
      if (m?.audioStickerMessage != null && Object.hasOwnProperty.call(m, "audioStickerMessage")) {
        obj.audioStickerMessage = Message.FutureProofMessage.toObject(m.audioStickerMessage, o);
      }
      return obj;
    };
  }
}

function getStickerSource(message) {
  const content = unwrapMessageContent(message?.message);
  if (!content) return null;

  if (content.imageMessage) {
    return { message, media: content.imageMessage, kind: "image" };
  }
  if (content.videoMessage?.gifPlayback) {
    return { message, media: content.videoMessage, kind: "animation" };
  }
  if (content.documentMessage?.mimetype?.toLowerCase() === "image/gif") {
    return { message, media: content.documentMessage, kind: "animation" };
  }

  const quoted = unwrapMessageContent(content.extendedTextMessage?.contextInfo?.quotedMessage);
  if (quoted?.imageMessage) {
    return { message: { ...message, message: quoted }, media: quoted.imageMessage, kind: "image" };
  }
  if (quoted?.videoMessage?.gifPlayback) {
    return { message: { ...message, message: quoted }, media: quoted.videoMessage, kind: "animation" };
  }
  if (quoted?.documentMessage?.mimetype?.toLowerCase() === "image/gif") {
    return { message: { ...message, message: quoted }, media: quoted.documentMessage, kind: "animation" };
  }
  return null;
}

function inspectVideoCandidate(wrapperMessage, content) {
  if (!content) return null;
  if (content.videoMessage) {
    if (content.videoMessage.gifPlayback) {
      return { error: "Format GIF tidak diterima untuk stiker bersuara. Kirim video yang memiliki suara." };
    }
    return { message: wrapperMessage, media: content.videoMessage };
  }
  const mimetype = String(content.documentMessage?.mimetype || "").toLowerCase();
  if (mimetype === "image/gif") {
    return { error: "Format GIF tidak diterima untuk stiker bersuara. Kirim video yang memiliki suara." };
  }
  if (mimetype.startsWith("video/")) {
    return { message: wrapperMessage, media: content.documentMessage };
  }
  return null;
}

function getAudioStickerSource(message) {
  const content = unwrapMessageContent(message?.message);
  if (!content) return null;

  const direct = inspectVideoCandidate(message, content);
  if (direct) return direct;

  const quoted = unwrapMessageContent(content.extendedTextMessage?.contextInfo?.quotedMessage);
  return inspectVideoCandidate({ ...message, message: quoted }, quoted);
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill("SIGKILL");
    }, CONVERSION_TIMEOUT_MS);
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-4000);
    });
    proc.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    proc.once("close", (code) => {
      clearTimeout(timer);
      if (timedOut) return reject(new Error("Konversi sticker melewati batas waktu."));
      if (code === 0) return resolve(stderr);
      const err = new Error(`Konversi sticker gagal${stderr ? `: ${stderr.trim().split("\n").at(-1)}` : ""}`);
      err.stderr = stderr;
      reject(err);
    });
  });
}

async function downloadMediaWithinLimit(message, downloadMediaImpl = downloadMediaMessage) {
  const stream = await downloadMediaImpl(message, "stream", {});
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > MAX_INPUT_BYTES) {
      stream.destroy();
      throw new Error("Ukuran media maksimal 10 MB.");
    }
    chunks.push(chunk);
  }
  if (size === 0) {
    throw new Error("Media kosong atau gagal diunduh.");
  }
  return Buffer.concat(chunks, size);
}

async function convertToSticker(input, kind) {
  if (input.length > MAX_INPUT_BYTES) {
    throw new Error("Ukuran gambar/GIF maksimal 10 MB.");
  }

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "wa-sticker-"));
  const inputPath = path.join(workDir, kind === "image" ? "input-image" : "input-animation");
  const outputPath = path.join(workDir, "sticker.webp");
  try {
    await fs.writeFile(inputPath, input);
    const filters = "scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,pad=512:512:-1:-1:color=0x00000000";
    const args = ["-y", "-i", inputPath, "-vf", filters, "-an"];
    if (kind === "image") {
      args.push("-frames:v", "1");
    } else {
      args.push("-t", String(MAX_ANIMATION_SECONDS), "-loop", "0", "-vsync", "0");
    }
    args.push("-c:v", "libwebp", "-quality", "75", "-compression_level", "6", outputPath);
    await runFfmpeg(args);

    const sticker = await fs.readFile(outputPath);
    if (sticker.length > MAX_STICKER_BYTES) {
      throw new Error("Hasil sticker melebihi batas ukuran 1 MB.");
    }
    return sticker;
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
}

async function convertVideoToAudioStickerAssets(videoBuffer) {
  if (videoBuffer.length > MAX_INPUT_BYTES) {
    throw new Error("Ukuran video maksimal 10 MB.");
  }

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "wa-audio-sticker-"));
  const inputPath = path.join(workDir, "input-video.mp4");
  const audioPath = path.join(workDir, "audio.ogg");
  const stickerPath = path.join(workDir, "sticker.webp");

  try {
    await fs.writeFile(inputPath, videoBuffer);

    try {
      await runFfmpeg([
        "-y",
        "-i",
        inputPath,
        "-vn",
        "-t",
        String(MAX_ANIMATION_SECONDS),
        "-c:a",
        "libopus",
        "-b:a",
        "48k",
        "-ac",
        "1",
        "-ar",
        "48000",
        audioPath,
      ]);
    } catch (error) {
      const msg = `${error?.stderr || ""}\n${error?.message || ""}`;
      if (/does not contain any stream|matches no streams|no audio|output file #0/i.test(msg)) {
        throw new Error("Video tidak memiliki trek suara. Kirim video yang memiliki audio untuk membuat stiker bersuara.");
      }
      throw error;
    }

    const audio = await fs.readFile(audioPath).catch(() => Buffer.alloc(0));
    if (audio.length < 64) {
      throw new Error("Video tidak memiliki trek suara. Kirim video yang memiliki audio untuk membuat stiker bersuara.");
    }
    if (audio.length > MAX_STICKER_BYTES) {
      throw new Error("Ukuran audio stiker melebihi batas 1 MB.");
    }

    let sticker = null;
    const profiles = [
      { fps: 12, quality: 70 },
      { fps: 10, quality: 50 },
      { fps: 8, quality: 35 },
    ];
    for (const profile of profiles) {
      const filters =
        `fps=${profile.fps},scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,` +
        "pad=512:512:-1:-1:color=0x00000000";
      await runFfmpeg([
        "-y",
        "-i",
        inputPath,
        "-vf",
        filters,
        "-an",
        "-t",
        String(MAX_ANIMATION_SECONDS),
        "-loop",
        "0",
        "-vsync",
        "0",
        "-c:v",
        "libwebp",
        "-quality",
        String(profile.quality),
        "-compression_level",
        "6",
        stickerPath,
      ]);
      const candidate = await fs.readFile(stickerPath);
      if (candidate.length <= MAX_STICKER_BYTES) {
        sticker = candidate;
        break;
      }
    }

    if (!sticker) {
      throw new Error("Hasil stiker bersuara melebihi batas ukuran 1 MB. Gunakan video yang lebih pendek.");
    }

    return {
      sticker,
      audio,
      seconds: MAX_ANIMATION_SECONDS,
    };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
}

async function createSticker(message, deps = {}) {
  const source = getStickerSource(message);
  if (!source) {
    throw new Error("Kirim gambar atau GIF dengan caption .sticker, atau balas gambar/GIF dengan .sticker.");
  }

  const inputSize = Number(source.media.fileLength || 0);
  if (inputSize > MAX_INPUT_BYTES) {
    throw new Error("Ukuran gambar/GIF maksimal 10 MB.");
  }
  const input = await downloadMediaWithinLimit(source.message, deps.downloadMediaMessage);
  return convertToSticker(input, source.kind);
}

async function createAudioStickerAssets(message, deps = {}) {
  const source = getAudioStickerSource(message);
  if (!source) {
    throw new Error("Kirim video bersuara dengan caption .stickeraudio, atau balas video bersuara dengan .stickeraudio. (Format GIF tidak diterima)");
  }
  if (source.error) {
    throw new Error(source.error);
  }
  const inputSize = Number(source.media.fileLength || 0);
  if (inputSize > MAX_INPUT_BYTES) {
    throw new Error("Ukuran video maksimal 10 MB.");
  }
  const videoBuffer = await downloadMediaWithinLimit(source.message, deps.downloadMediaMessage);
  return convertVideoToAudioStickerAssets(videoBuffer);
}

async function sendAudioSticker(sock, chatJid, assets, deps = {}) {
  installAudioStickerProto();
  const prepareMedia = deps.prepareWAMessageMedia || prepareWAMessageMedia;
  const uploadFn = deps.waUploadToServer || sock?.waUploadToServer;
  if (typeof uploadFn !== "function" || typeof sock?.relayMessage !== "function") {
    throw new Error("Koneksi WhatsApp belum mendukung pengiriman stiker bersuara.");
  }

  const [{ stickerMessage }, { audioMessage }] = await Promise.all([
    prepareMedia({ sticker: assets.sticker }, { upload: uploadFn }),
    prepareMedia(
      { audio: assets.audio, mimetype: "audio/ogg; codecs=opus", seconds: assets.seconds },
      { upload: uploadFn }
    ),
  ]);

  stickerMessage.isAnimated = true;
  stickerMessage.stickerSentTs = Date.now();
  stickerMessage.audioMessage = audioMessage;

  const message = proto.Message.fromObject({
    audioStickerMessage: {
      message: {
        stickerMessage,
      },
    },
  });
  const messageId = generateMessageIDV2(sock.user?.id);
  trackBotMessageId(messageId);
  await sock.relayMessage(chatJid, message, {
    messageId,
    additionalAttributes: { mediatype: "sticker" },
  });
  return { key: { id: messageId, remoteJid: chatJid } };
}

function getExistingStickerSource(message) {
  const content = unwrapMessageContent(message?.message);
  if (!content) return null;
  if (content.stickerMessage) {
    return { message, media: content.stickerMessage };
  }
  const quoted = unwrapMessageContent(content.extendedTextMessage?.contextInfo?.quotedMessage);
  if (quoted?.stickerMessage) {
    return { message: { ...message, message: quoted }, media: quoted.stickerMessage };
  }
  return null;
}

function buildStickerExifBuffer(packName, authorName) {
  const json = JSON.stringify({
    "sticker-pack-id": "com.progresifislam.ronancalloway.sticker",
    "sticker-pack-name": String(packName || "Ronan Calloway Bot").slice(0, 64),
    "sticker-pack-publisher": String(authorName || "Progresif Islam Project").slice(0, 64),
    emojis: [""],
  });
  const jsonBuf = Buffer.from(json, "utf8");
  const header = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  header.writeUInt32LE(jsonBuf.length, 14);
  return Buffer.concat([header, jsonBuf]);
}

function encodeRiffChunk(fourCC, payload) {
  const header = Buffer.alloc(8);
  header.write(fourCC, 0, 4, "ascii");
  header.writeUInt32LE(payload.length, 4);
  const pad = payload.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
  return Buffer.concat([header, payload, pad]);
}

async function injectWebpExif(webpBuffer, packName, authorName) {
  if (
    !Buffer.isBuffer(webpBuffer) ||
    webpBuffer.length < 16 ||
    webpBuffer.toString("ascii", 0, 4) !== "RIFF" ||
    webpBuffer.toString("ascii", 8, 12) !== "WEBP"
  ) {
    throw new Error("File stiker bukan format WebP yang valid.");
  }

  const chunks = [];
  let offset = 12;
  let hasVp8x = false;
  let hasAlpha = false;
  let isAnimated = false;

  while (offset + 8 <= webpBuffer.length) {
    const fourCC = webpBuffer.toString("ascii", offset, offset + 4);
    const size = webpBuffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(webpBuffer.length, dataStart + size);
    const payload = Buffer.from(webpBuffer.subarray(dataStart, dataEnd));
    offset = dataStart + size + (size % 2);

    if (fourCC === "EXIF") continue;
    if (fourCC === "VP8X" && payload.length >= 10) {
      hasVp8x = true;
      payload[0] |= 0x08; // EXIF flag
    }
    if (fourCC === "ALPH") hasAlpha = true;
    if (fourCC === "ANIM" || fourCC === "ANMF") isAnimated = true;
    chunks.push({ fourCC, payload });
  }

  if (!hasVp8x) {
    const meta = await sharp(webpBuffer).metadata();
    const widthMinus1 = Math.max(0, (meta.width || 512) - 1);
    const heightMinus1 = Math.max(0, (meta.height || 512) - 1);
    const vp8xPayload = Buffer.alloc(10, 0);
    let flags = 0x08; // EXIF
    if (hasAlpha || meta.hasAlpha) flags |= 0x10;
    if (isAnimated) flags |= 0x02;
    vp8xPayload[0] = flags;
    vp8xPayload.writeUIntLE(widthMinus1, 4, 3);
    vp8xPayload.writeUIntLE(heightMinus1, 7, 3);
    chunks.unshift({ fourCC: "VP8X", payload: vp8xPayload });
  }

  const exifPayload = buildStickerExifBuffer(packName, authorName);
  chunks.push({ fourCC: "EXIF", payload: exifPayload });

  const body = Buffer.concat(chunks.map((chunk) => encodeRiffChunk(chunk.fourCC, chunk.payload)));
  const riffHeader = Buffer.alloc(12);
  riffHeader.write("RIFF", 0, 4, "ascii");
  riffHeader.writeUInt32LE(4 + body.length, 4);
  riffHeader.write("WEBP", 8, 4, "ascii");
  return Buffer.concat([riffHeader, body]);
}

async function convertStickerToPng(webpBuffer) {
  return sharp(webpBuffer).png().toBuffer();
}

async function convertAnimatedWebpToMp4(webpBuffer) {
  const meta = await sharp(webpBuffer, { animated: true }).metadata();
  const pages = Math.max(1, Number(meta.pages) || 1);
  if (pages <= 1) {
    throw new Error("Stiker ini tidak beranimasi; gunakan .toimg untuk mengubahnya menjadi gambar PNG.");
  }

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "wa-webp2mp4-"));
  const outputPath = path.join(workDir, "output.mp4");
  try {
    const delays = Array.isArray(meta.delay) ? meta.delay : [];
    const avgDelayMs = delays.length
      ? delays.reduce((sum, d) => sum + (Number(d) || 100), 0) / delays.length
      : 100;
    const fps = Math.min(30, Math.max(4, Math.round(1000 / Math.max(30, avgDelayMs))));

    for (let i = 0; i < pages; i += 1) {
      const framePath = path.join(workDir, `frame_${String(i).padStart(4, "0")}.png`);
      await sharp(webpBuffer, { page: i })
        .flatten({ background: { r: 0, g: 0, b: 0 } })
        .png()
        .toFile(framePath);
    }

    await runFfmpeg([
      "-y",
      "-framerate",
      String(fps),
      "-i",
      path.join(workDir, "frame_%04d.png"),
      "-vf",
      "scale=trunc(iw/2)*2:trunc(ih/2)*2",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      outputPath,
    ]);
    return fs.readFile(outputPath);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
}

async function downloadExistingSticker(message, deps = {}) {
  const source = getExistingStickerSource(message);
  if (!source) {
    throw new Error("Balas stiker dengan perintah ini.");
  }
  const inputSize = Number(source.media.fileLength || 0);
  if (inputSize > MAX_INPUT_BYTES) {
    throw new Error("Ukuran stiker maksimal 10 MB.");
  }
  const buffer = await downloadMediaWithinLimit(source.message, deps.downloadMediaMessage);
  return { buffer, isAnimated: Boolean(source.media.isAnimated) };
}

module.exports = {
  buildStickerExifBuffer,
  convertAnimatedWebpToMp4,
  convertStickerToPng,
  convertToSticker,
  convertVideoToAudioStickerAssets,
  createAudioStickerAssets,
  createSticker,
  downloadExistingSticker,
  getAudioStickerSource,
  getExistingStickerSource,
  getStickerSource,
  injectWebpExif,
  installAudioStickerProto,
  sendAudioSticker,
};
