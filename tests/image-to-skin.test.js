const assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const { test } = require("node:test");
const sharp = require("sharp");
const cfg = require("../config.js");
const state = require("../src/core/state.js");
const store = require("../src/core/store.js");
const {
  handleGroupMessage,
  handleImageToSkinCommand,
} = require("../index.js");
const { handlePrivateMessage } = require("../src/handlers/private-message.js");
const {
  MINECRAFT_SKIN_OVERLAY_UV_64,
  MINECRAFT_SKIN_UV_64,
  SKIN_SIZE,
  generateSkinBlueprint,
  getImageToSkinSource,
  parseSectionBlueprint,
  parseSkinBlueprint,
  parseSkinBlueprintJson,
  prepareProxyInputImage,
  renderSkinBlueprintToPng64,
} = require("../src/services/image-to-skin.js");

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

function patchSkinConfig(t, overrides = {}) {
  const keys = [
    "DRY_RUN",
    "AUTO_MODERATION_ENABLED",
    "IMAGE_SKIN_PROXY_BASE_URL",
    "IMAGE_SKIN_PROXY_API_KEY",
    "IMAGE_SKIN_MODEL",
    "IMAGE_SKIN_TIMEOUT_MS",
    "IMAGE_SKIN_COOLDOWN_MS",
    "IMAGE_SKIN_DAILY_LIMIT_PER_GROUP",
  ];
  const originals = Object.fromEntries(keys.map((key) => [key, cfg[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      cfg[key] = value;
    }
    state.imageToSkinInFlight = false;
  });
  Object.assign(cfg, overrides);
}

async function createSolidPng(width, height, rgba) {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: rgba,
    },
  })
    .png()
    .toBuffer();
}

function createSampleBlueprint() {
  const row8 = (ch) => ch.repeat(8);
  const grid8 = (ch) => Array.from({ length: 8 }, () => row8(ch));
  const grid4x12 = (ch) => Array.from({ length: 12 }, () => ch.repeat(4));
  const grid8x12 = (ch) => Array.from({ length: 12 }, () => row8(ch));
  const grid4x4 = (ch) => Array.from({ length: 4 }, () => ch.repeat(4));
  const grid8x4 = (ch) => Array.from({ length: 4 }, () => row8(ch));

  return {
    palette: {
      r: "#DC2828", // head front (merah)
      p: "#821EA0", // head back (ungu)
      g: "#28C83C", // body front (hijau)
      c: "#1EBED2", // body back (cyan)
      b: "#2850DC", // rightArm (biru)
      y: "#DCDC28", // rightLeg (kuning)
      s: "#E6C8A0", // overlay strand
    },
    head: {
      front: grid8("r"),
      back: grid8("p"),
      left: grid8("r"),
      right: grid8("r"),
      top: grid8("p"),
      bottom: grid8("r"),
    },
    body: {
      front: grid8x12("g"),
      back: grid8x12("c"),
      left: grid4x12("g"),
      right: grid4x12("g"),
      top: grid8x4("g"),
      bottom: grid8x4("c"),
    },
    rightArm: {
      front: grid4x12("b"),
      back: grid4x12("b"),
      left: grid4x12("b"),
      right: grid4x12("b"),
      top: grid4x4("b"),
      bottom: grid4x4("b"),
    },
    rightLeg: {
      front: grid4x12("y"),
      back: grid4x12("y"),
      left: grid4x12("y"),
      right: grid4x12("y"),
      top: grid4x4("y"),
      bottom: grid4x4("y"),
    },
    headOverlay: {
      front: [
        "ssssssss",
        "s......s",
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
      ],
    },
  };
}

function createSampleSectionText() {
  const b = createSampleBlueprint();
  const lines = [
    "<think>Reasoning posisi mata dan pakaian dulu...</think>",
    "```text",
    "[palette]",
    ...Object.entries(b.palette).map(([k, v]) => `${k}=${v} // warna ${k}`),
    "",
    "[head.front]",
    ...b.head.front,
    "[head.back]",
    ...b.head.back,
    "[body.front]",
    ...b.body.front,
    "[body.back]",
    ...b.body.back,
    "[RightArm.Front]",
    ...b.rightArm.front,
    "[rightLeg.front]",
    ...b.rightLeg.front,
    "[headOverlay.front]",
    ...b.headOverlay.front,
    "```",
  ];
  return lines.join("\n");
}

test("getImageToSkinSource accepts direct, quoted, document, and ephemeral images", () => {
  const direct = { key: {}, message: { imageMessage: { mimetype: "image/jpeg" } } };
  assert.ok(getImageToSkinSource(direct));

  const doc = { key: {}, message: { documentMessage: { mimetype: "image/png" } } };
  assert.ok(getImageToSkinSource(doc));

  const quoted = {
    key: {},
    message: {
      extendedTextMessage: {
        contextInfo: { quotedMessage: { imageMessage: { mimetype: "image/webp" } } },
      },
    },
  };
  assert.ok(getImageToSkinSource(quoted));

  const ephemeral = {
    key: {},
    message: {
      ephemeralMessage: {
        message: { imageMessage: { mimetype: "image/png" } },
      },
    },
  };
  assert.ok(getImageToSkinSource(ephemeral));

  assert.equal(getImageToSkinSource({ key: {}, message: { conversation: ".imagetoskin" } }), null);
  assert.equal(getImageToSkinSource({ key: {}, message: { videoMessage: { mimetype: "video/mp4" } } }), null);
});

test("prepareProxyInputImage resizes oversized images and keeps payload under 4.5 MiB", async () => {
  const largePng = await createSolidPng(2800, 2100, { r: 120, g: 160, b: 200, alpha: 1 });
  const prepared = await prepareProxyInputImage(largePng);

  assert.ok(prepared.width <= 1024 && prepared.height <= 1024);
  assert.ok(prepared.buffer.length <= Math.floor(4.5 * 1024 * 1024));
  assert.ok(["image/png", "image/webp", "image/jpeg"].includes(prepared.mimetype));
});

test("parseSectionBlueprint and parseSkinBlueprint parse plain-text [section] blueprints cleanly", () => {
  const raw = createSampleSectionText();
  const parsed = parseSectionBlueprint(raw);
  assert.equal(parsed.palette.r, "#DC2828");
  assert.equal(parsed.head.front.length, 8);
  assert.equal(parsed.body.front.length, 12);
  assert.equal(parsed.rightArm.front.length, 12);
  assert.equal(parsed.headOverlay.front[1], "s......s");

  const viaDispatch = parseSkinBlueprint(raw);
  assert.deepEqual(viaDispatch.palette, parsed.palette);
});

test("parseSkinBlueprintJson repairs missing commas, trailing commas, and strips comments and <think>", () => {
  const malformedOutput = `<think>Reasoning internal dulu...</think>
\`\`\`json
{
  "palette": {
    "r": "#DC2828",
    "g": "#28C83C", // komentar inline
  }
  "head": {
    "front": [
      "rrrrrrrr"
      "rrrrrrrr",
      "rrrrrrrr",
      "rrrrrrrr",
      "rrrrrrrr",
      "rrrrrrrr",
      "rrrrrrrr",
      "rrrrrrrr",
    ]
  }
  "body": {
    "front": [
      "gggggggg"
      "gggggggg"
    ]
  }
}
\`\`\``;

  const parsed = parseSkinBlueprintJson(malformedOutput);
  assert.equal(parsed.palette.r, "#DC2828");
  assert.equal(parsed.head.front.length, 8);
  assert.equal(parsed.body.front.length, 2);
});

test("renderSkinBlueprintToPng64 maps all 64x64 UV regions without overlap, strips row spaces, and preserves overlay transparency", async () => {
  const seenCoords = new Set();
  let totalFaces = 0;

  for (const partUv of [
    ...Object.values(MINECRAFT_SKIN_UV_64),
    ...Object.values(MINECRAFT_SKIN_OVERLAY_UV_64),
  ]) {
    for (const uv of Object.values(partUv)) {
      totalFaces += 1;
      assert.ok(uv.left >= 0 && uv.top >= 0);
      assert.ok(uv.left + uv.width <= SKIN_SIZE);
      assert.ok(uv.top + uv.height <= SKIN_SIZE);
      for (let y = uv.top; y < uv.top + uv.height; y += 1) {
        for (let x = uv.left; x < uv.left + uv.width; x += 1) {
          const key = `${x},${y}`;
          assert.equal(seenCoords.has(key), false, `UV overlap at ${key}`);
          seenCoords.add(key);
        }
      }
    }
  }
  assert.equal(totalFaces, 42);

  const blueprint = createSampleBlueprint();
  blueprint.head.front = Array.from({ length: 8 }, () => "R R R R R R R R");
  const pngBuffer = await renderSkinBlueprintToPng64(blueprint);
  const { data: pixels, info } = await sharp(pngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  assert.equal(info.width, 64);
  assert.equal(info.height, 64);
  assert.equal(info.channels, 4);

  const pixelAt = (x, y) => {
    const offset = (y * 64 + x) * 4;
    return [pixels[offset], pixels[offset + 1], pixels[offset + 2], pixels[offset + 3]];
  };

  // head.front (8..15, 8..15) -> merah #DC2828 (walau ditulis huruf besar + berspasi)
  assert.deepEqual(pixelAt(10, 10), [220, 40, 40, 255]);
  // head.back (24..31, 8..15) -> ungu #821EA0
  assert.deepEqual(pixelAt(26, 10), [130, 30, 160, 255]);
  // body.front (20..27, 20..31) -> hijau #28C83C
  assert.deepEqual(pixelAt(22, 24), [40, 200, 60, 255]);
  // body.back (32..39, 20..31) -> cyan #1EBED2
  assert.deepEqual(pixelAt(34, 24), [30, 190, 210, 255]);
  // leftArm (mirror otomatis dari rightArm di 36..39, 52..63) -> biru #2850DC
  assert.deepEqual(pixelAt(37, 55), [40, 80, 220, 255]);
  // leftLeg (mirror otomatis dari rightLeg di 20..23, 52..63) -> kuning #DCDC28
  assert.deepEqual(pixelAt(21, 55), [220, 220, 40, 255]);

  // headOverlay.front di (40, 8) solid #E6C8A0, sedangkan (42, 9) adalah '.' transparan
  assert.deepEqual(pixelAt(40, 8), [230, 200, 160, 255]);
  assert.equal(pixelAt(42, 9)[3], 0);

  // Area tidak terpakai tetap transparan penuh
  assert.equal(pixelAt(0, 0)[3], 0);
});

test("generateSkinBlueprint calls ONLY the configured model once and accepts plain-text [section] output", async () => {
  const inputPng = await createSolidPng(32, 32, { r: 60, g: 90, b: 200, alpha: 1 });
  const sectionText = createSampleSectionText();

  let calls = 0;
  await assert.rejects(
    generateSkinBlueprint(inputPng, {
      IMAGE_SKIN_PROXY_BASE_URL: "https://api.kelontongai.id/v1",
      IMAGE_SKIN_PROXY_API_KEY: "",
      IMAGE_SKIN_MODEL: "gpt-6-astra",
    }, async () => {
      calls += 1;
    }),
    /API key proxy image-to-skin belum diatur/
  );
  assert.equal(calls, 0);

  const triedModels = [];
  const parsed = await generateSkinBlueprint(inputPng, {
    IMAGE_SKIN_PROXY_BASE_URL: "https://api.kelontongai.id/v1",
    IMAGE_SKIN_PROXY_API_KEY: "sk-astra-secret-999",
    IMAGE_SKIN_MODEL: "gpt-6-astra",
    IMAGE_SKIN_TIMEOUT_MS: 5000,
  }, async (url, options) => {
    assert.equal(url, "https://api.kelontongai.id/v1/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer sk-astra-secret-999");
    const body = JSON.parse(options.body);
    triedModels.push(body.model);
    assert.equal(body.max_tokens, 16384);
    assert.match(body.messages[1].content[1].image_url.url, /^data:image\/png;base64,/);

    return {
      ok: true,
      headers: { get: () => "application/json" },
      arrayBuffer: async () => Buffer.from(JSON.stringify({
        choices: [{ message: { content: sectionText } }],
      })),
    };
  });

  assert.deepEqual(triedModels, ["gpt-6-astra"]);
  assert.equal(parsed.palette.r, "#DC2828");

  // Saat gagal, tidak boleh fallback ke model lain dan API key tetap disamarkan
  let failureCalls = 0;
  await assert.rejects(
    generateSkinBlueprint(inputPng, {
      IMAGE_SKIN_PROXY_BASE_URL: "https://api.kelontongai.id/v1",
      IMAGE_SKIN_PROXY_API_KEY: "sk-astra-secret-999",
      IMAGE_SKIN_MODEL: "gpt-6-astra",
      IMAGE_SKIN_TIMEOUT_MS: 5000,
    }, async () => {
      failureCalls += 1;
      return {
        ok: false,
        status: 401,
        headers: { get: () => "application/json" },
        arrayBuffer: async () => Buffer.from("Invalid key sk-astra-secret-999"),
      };
    }),
    (error) => {
      assert.match(error.message, /Model gpt-6-astra HTTP 401/);
      assert.doesNotMatch(error.message, /sk-astra-secret-999/);
      return true;
    }
  );
  assert.equal(failureCalls, 1);
});

test("handleImageToSkinCommand validates missing image, lock, single error prefix, and sends skin_64.png", async (t) => {
  patchSkinConfig(t, {
    DRY_RUN: false,
    AUTO_MODERATION_ENABLED: false,
    IMAGE_SKIN_PROXY_BASE_URL: "https://api.kelontongai.id/v1",
    IMAGE_SKIN_PROXY_API_KEY: "sk-handler-secret-111",
    IMAGE_SKIN_MODEL: "gpt-6-astra",
    IMAGE_SKIN_TIMEOUT_MS: 5000,
    IMAGE_SKIN_COOLDOWN_MS: 60_000,
  });

  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup uji" }),
    getGroupMemberCommandLastUsedAt: () => 0,
    markGroupMemberCommandUsed: () => { },
    getDailyCommandCount: () => 0,
    incrementDailyCommandCount: () => 1,
  });

  // 1. Tolak bila tidak ada gambar via handleGroupMessage & handlePrivateMessage
  const groupMessages = [];
  await handleGroupMessage({
    sendMessage: async (jid, content) => groupMessages.push({ jid, ...content }),
  }, "group@g.us", "628123@s.whatsapp.net", ".imagetoskin", {
    key: { remoteJid: "group@g.us" },
    message: { conversation: ".imagetoskin" },
  }, false);
  assert.match(groupMessages[0].text, /Kirim gambar dengan caption \.imagetoskin/);

  const dmMessages = [];
  await handlePrivateMessage({
    sendMessage: async (jid, content) => dmMessages.push({ jid, ...content }),
  }, {
    key: { remoteJid: "628123@s.whatsapp.net", fromMe: false },
    message: { conversation: ".imagetoskin" },
  });
  assert.match(dmMessages[0].text, /Kirim gambar dengan caption \.imagetoskin/);

  // 2. Tolak saat lock aktif
  state.imageToSkinInFlight = true;
  const lockMessages = [];
  const imageMsg = { key: {}, message: { imageMessage: { caption: ".imagetoskin" } } };
  await handleImageToSkinCommand({
    sendMessage: async (jid, content) => lockMessages.push({ jid, ...content }),
  }, "628123@s.whatsapp.net", "628123@s.whatsapp.net", imageMsg);
  assert.match(lockMessages[0].text, /Masih ada proses pembuatan skin Minecraft lain/);
  state.imageToSkinInFlight = false;

  // 3. Error proxy mereset lock, tidak menggandakan prefix, dan menyembunyikan API key
  const inputPng = await createSolidPng(32, 32, { r: 100, g: 100, b: 100, alpha: 1 });
  const errorMessages = [];
  await handleImageToSkinCommand({
    sendMessage: async (jid, content) => errorMessages.push({ jid, ...content }),
  }, "628123@s.whatsapp.net", "628123@s.whatsapp.net", imageMsg, {
    downloadMediaMessage: async () => Readable.from([inputPng]),
    fetchImpl: async () => ({
      ok: false,
      status: 500,
      headers: { get: () => "application/json" },
      arrayBuffer: async () => Buffer.from(JSON.stringify({
        error: { message: "Upstream error with sk-handler-secret-111" },
      })),
    }),
  });
  assert.equal(state.imageToSkinInFlight, false);
  assert.match(errorMessages.at(-1).text, /^Gagal membuat skin Minecraft: Model gpt-6-astra HTTP 500/);
  assert.doesNotMatch(errorMessages.at(-1).text, /Gagal membuat skin Minecraft: Gagal membuat skin Minecraft/);
  assert.doesNotMatch(errorMessages.at(-1).text, /sk-handler-secret-111/);

  // 4. Sukses penuh: kirim skin_64.png PNG 64x64 dari output [section]
  const sectionText = createSampleSectionText();
  const successMessages = [];
  await handleImageToSkinCommand({
    sendMessage: async (jid, content) => successMessages.push({ jid, ...content }),
  }, "group@g.us", "628123@s.whatsapp.net", imageMsg, {
    downloadMediaMessage: async () => Readable.from([inputPng]),
    fetchImpl: async () => ({
      ok: true,
      headers: { get: () => "application/json" },
      arrayBuffer: async () => Buffer.from(JSON.stringify({
        choices: [{ message: { content: sectionText } }],
      })),
    }),
  });

  assert.equal(state.imageToSkinInFlight, false);
  assert.match(successMessages[0].text, /Sedang menganalisis karakter & membuat skin Minecraft 64x64/);
  const resultMsg = successMessages[1];
  assert.equal(resultMsg.jid, "group@g.us");
  assert.equal(resultMsg.mimetype, "image/png");
  assert.equal(resultMsg.fileName, "skin_64.png");
  assert.match(resultMsg.caption, /Skin Minecraft 64x64/);
  const outMeta = await sharp(resultMsg.image).metadata();
  assert.equal(outMeta.format, "png");
  assert.equal(outMeta.width, 64);
  assert.equal(outMeta.height, 64);
});

test(".imagetoskin enforces 5/day group limit for non-owners while exempting owner", async (t) => {
  patchSkinConfig(t, {
    DRY_RUN: false,
    AUTO_MODERATION_ENABLED: false,
    IMAGE_SKIN_PROXY_BASE_URL: "https://api.kelontongai.id/v1",
    IMAGE_SKIN_PROXY_API_KEY: "sk-limit-secret-222",
    IMAGE_SKIN_MODEL: "gpt-6-astra",
    IMAGE_SKIN_TIMEOUT_MS: 5000,
    IMAGE_SKIN_COOLDOWN_MS: 60_000,
    IMAGE_SKIN_DAILY_LIMIT_PER_GROUP: 5,
  });

  let incrementCalls = 0;
  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup uji" }),
    getGroupMemberCommandLastUsedAt: () => 0,
    markGroupMemberCommandUsed: () => {},
    getDailyCommandCount: () => 5,
    incrementDailyCommandCount: () => {
      incrementCalls += 1;
      return 6;
    },
  });

  const inputPng = await createSolidPng(32, 32, { r: 100, g: 100, b: 100, alpha: 1 });
  const sectionText = createSampleSectionText();
  let fetchCalls = 0;
  const deps = {
    downloadMediaMessage: async () => Readable.from([inputPng]),
    fetchImpl: async () => {
      fetchCalls += 1;
      return {
        ok: true,
        headers: { get: () => "application/json" },
        arrayBuffer: async () => Buffer.from(JSON.stringify({
          choices: [{ message: { content: sectionText } }],
        })),
      };
    },
  };
  const imageMsg = { key: {}, message: { imageMessage: { caption: ".imagetoskin" } } };

  const memberMessages = [];
  await handleImageToSkinCommand({
    sendMessage: async (jid, content) => memberMessages.push({ jid, ...content }),
  }, "group@g.us", "628123@s.whatsapp.net", imageMsg, { ...deps, isOwner: false });

  assert.equal(fetchCalls, 0);
  assert.equal(incrementCalls, 0);
  assert.match(memberMessages[0].text, /Batas penggunaan \.imagetoskin hari ini sudah mencapai 5\/5/);

  const ownerMessages = [];
  await handleImageToSkinCommand({
    sendMessage: async (jid, content) => ownerMessages.push({ jid, ...content }),
  }, "group@g.us", `${cfg.OWNER_NUMBER}@s.whatsapp.net`, imageMsg, { ...deps, isOwner: true });

  assert.equal(fetchCalls, 1);
  assert.equal(incrementCalls, 0);
  assert.equal(ownerMessages.at(-1).fileName, "skin_64.png");
});
