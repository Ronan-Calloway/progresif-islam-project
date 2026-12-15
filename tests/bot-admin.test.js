const assert = require("node:assert/strict");
const { test } = require("node:test");
const cfg = require("../config.js");
const store = require("../src/core/store.js");
const { extractText } = require("../src/core/whatsapp.js");
const { handleGroupMessage } = require("../src/handlers/group-message.js");
const { handlePrivateMessage } = require("../src/handlers/private-message.js");
const { handleOwnerCommand } = require("../src/commands/owner/index.js");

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

test("extractText parses interactive quick_reply, buttonsResponse, and templateButtonReply payloads", () => {
  assert.equal(
    extractText({
      message: {
        interactiveResponseMessage: {
          nativeFlowResponseMessage: {
            paramsJson: JSON.stringify({ id: ".approveadmin 3" }),
          },
        },
      },
    }),
    ".approveadmin 3"
  );
  assert.equal(
    extractText({
      message: {
        buttonsResponseMessage: { selectedButtonId: ".rejectadmin 4" },
      },
    }),
    ".rejectadmin 4"
  );
  assert.equal(
    extractText({
      message: {
        ephemeralMessage: {
          message: {
            templateButtonReplyMessage: { selectedId: ".adminmenu" },
          },
        },
      },
    }),
    ".adminmenu"
  );
});

test("bot admin registration via interactive buttons and scoped privilege enforcement", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  const originalAutoMod = cfg.AUTO_MODERATION_ENABLED;
  t.after(() => {
    cfg.DRY_RUN = originalDryRun;
    cfg.AUTO_MODERATION_ENABLED = originalAutoMod;
  });
  cfg.DRY_RUN = false;
  cfg.AUTO_MODERATION_ENABLED = false;

  const admins = {};
  const requests = {};
  let nextReqId = 1;
  const warnings = {};

  patchStore(t, {
    getOwnerJid: () => `${cfg.OWNER_NUMBER}@s.whatsapp.net`,
    setOwnerJid: () => {},
    getGroup: () => ({ jid: "group@g.us", name: "Grup Komunitas" }),
    listGroups: () => [{ jid: "group@g.us", name: "Grup Komunitas" }],
    isBotAdmin: (num) => Boolean(admins[num]),
    getBotAdmin: (num) => admins[num] || null,
    addBotAdmin: (num, rec) => { admins[num] = rec; },
    removeBotAdmin: (num) => {
      if (!admins[num]) return false;
      delete admins[num];
      return true;
    },
    listBotAdmins: () => Object.values(admins),
    nextAdminRequestId: () => nextReqId++,
    setAdminRequest: (id, req) => { requests[id] = req; },
    getAdminRequest: (id) => requests[id] || null,
    listPendingAdminRequests: () => Object.values(requests).filter((r) => r.status === "pending"),
    getPendingAdminRequestByNumber: (num) =>
      Object.values(requests).find((r) => r.status === "pending" && r.number === String(num)) || null,
    getWarningCount: (_g, num) => warnings[num] || 0,
    addWarning: (_g, num) => {
      warnings[num] = (warnings[num] || 0) + 1;
      return warnings[num];
    },
  });

  const sent = [];
  const relayed = [];
  const sock = {
    user: { id: "628999:1@s.whatsapp.net" },
    groupMetadata: async () => ({
      participants: [
        { id: "628555@s.whatsapp.net", admin: null },
        { id: "628300@s.whatsapp.net", admin: null },
        { id: `${cfg.OWNER_NUMBER}@s.whatsapp.net`, admin: "superadmin" },
      ],
    }),
    sendMessage: async (jid, content) => {
      sent.push({ jid, ...content });
      return { key: { id: `msg-${sent.length}`, remoteJid: jid } };
    },
    relayMessage: async (jid, message, options) => {
      relayed.push({ jid, message, options });
    },
  };

  // 1. Calon admin mendaftar lewat DM -> Owner menerima pesan interaktif dengan 2 tombol terpisah
  await handlePrivateMessage(sock, {
    key: { remoteJid: "628555@s.whatsapp.net", fromMe: false },
    message: { conversation: ".daftaradmin Siap bantu moderasi grup" },
  });

  assert.equal(relayed.length, 1);
  assert.equal(relayed[0].jid, `${cfg.OWNER_NUMBER}@s.whatsapp.net`);
  const buttons =
    relayed[0].message.viewOnceMessage.message.interactiveMessage.nativeFlowMessage.buttons;
  assert.equal(buttons.length, 2);
  assert.match(buttons[0].buttonParamsJson, /\.approveadmin 1/);
  assert.match(buttons[1].buttonParamsJson, /\.rejectadmin 1/);
  assert.match(sent.at(-1).text, /Pengajuan pendaftaran Admin Bot \(#1\)/);

  // 2. Owner mengetuk tombol "Terima Admin" (interactiveResponseMessage)
  await handlePrivateMessage(sock, {
    key: { remoteJid: `${cfg.OWNER_NUMBER}@s.whatsapp.net`, fromMe: false },
    message: {
      interactiveResponseMessage: {
        nativeFlowResponseMessage: {
          paramsJson: JSON.stringify({ id: ".approveadmin 1" }),
        },
      },
    },
  });
  assert.equal(store.isBotAdmin("628555"), true);

  // 3. Admin Bot dapat melihat daftar grup di DM (balasan masuk ke JID Admin Bot, bukan Owner)
  const sentBeforeAdminList = sent.length;
  await handlePrivateMessage(sock, {
    key: { remoteJid: "628555@s.whatsapp.net", fromMe: false },
    message: { conversation: ".listgroup" },
  });
  assert.equal(sent.length, sentBeforeAdminList + 1);
  assert.equal(sent.at(-1).jid, "628555@s.whatsapp.net");
  assert.match(sent.at(-1).text, /Grup Komunitas/);

  // 4. Admin Bot DITOLAK untuk perintah khusus Owner (.broadcast, .ollama, .pause, .deladmin)
  for (const forbidden of [".broadcast halo", ".ollama off", ".pause", ".deladmin 628555"]) {
    await handlePrivateMessage(sock, {
      key: { remoteJid: "628555@s.whatsapp.net", fromMe: false },
      message: { conversation: forbidden },
    });
    assert.match(sent.at(-1).text, /khusus Owner bot/);
  }

  // 5. Admin Bot dapat memoderasi anggota di grup, tetapi tidak bisa memoderasi Owner
  await handleGroupMessage(sock, "group@g.us", "628555@s.whatsapp.net", ".warn @628300 spam", {}, false);
  assert.equal(warnings["628300"], 1);
  assert.match(sent.at(-1).text, /peringatan 1\/3/);

  await handleGroupMessage(sock, "group@g.us", "628555@s.whatsapp.net", `.warn @${cfg.OWNER_NUMBER}`, {}, false);
  assert.match(sent.at(-1).text, /owner atau akun bot ditolak/);

  // 6. Owner mencabut akses Admin Bot
  await handleOwnerCommand(sock, ".deladmin 628555");
  assert.equal(store.isBotAdmin("628555"), false);
});
