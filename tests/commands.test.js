const assert = require("node:assert/strict");
const os = require("node:os");
const { test } = require("node:test");
const cfg = require("../config.js");
const store = require("../src/core/store.js");
const {
  handleGroupMessage,
  handleOwnerCommand,
  handleServerInfoCommand,
} = require("../index.js");
const { handlePrivateMessage } = require("../src/handlers/private-message.js");
const { formatServerInfo } = require("../src/commands/info/serverinfo.js");
const { matchModerationKeywords } = require("../src/services/moderation-rules.js");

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

test("!about in a registered group sends bot attribution and license details", async (t) => {
  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup uji" }),
  });

  const messages = [];
  const sock = { sendMessage: async (jid, content) => messages.push({ jid, ...content }) };
  await handleGroupMessage(sock, "group@g.us", "12345@s.whatsapp.net", "!about", {}, false);

  assert.equal(messages.length, 1);
  assert.equal(messages[0].jid, "group@g.us");
  assert.match(messages[0].text, /Progresif Islam Project/);
  assert.match(messages[0].text, /AGPL-3\.0-or-later/);
});

test("group number game updates score, leaderboard, and profile via modular commands", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  const originalAutoMod = cfg.AUTO_MODERATION_ENABLED;
  t.after(() => {
    cfg.DRY_RUN = originalDryRun;
    cfg.AUTO_MODERATION_ENABLED = originalAutoMod;
  });
  cfg.DRY_RUN = false;
  cfg.AUTO_MODERATION_ENABLED = false;

  let activeGame = null;
  let lastStartedAt = 0;
  const scores = {};

  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup uji" }),
    getGroupGame: () => activeGame,
    setGroupGame: (_jid, game) => { activeGame = game; },
    deleteGroupGame: () => { activeGame = null; },
    getGroupQuizLastStartedAt: () => lastStartedAt,
    markGroupQuizStarted: (_jid, ts) => { lastStartedAt = ts; },
    addGroupScore: (_jid, num) => {
      scores[num] = (scores[num] || 0) + 1;
      return scores[num];
    },
    getGroupScore: (_jid, num) => scores[num] || 0,
    getGroupLeaderboard: (_jid, limit = 5) =>
      Object.entries(scores)
        .map(([number, score]) => ({ number, score }))
        .sort((a, b) => b.score - a.score || a.number.localeCompare(b.number))
        .slice(0, limit),
    getGroupRank: (_jid, num) => {
      const board = Object.entries(scores)
        .map(([number, score]) => ({ number, score }))
        .sort((a, b) => b.score - a.score || a.number.localeCompare(b.number));
      const idx = board.findIndex((entry) => entry.number === num);
      return idx < 0 ? null : { rank: idx + 1, totalMembers: board.length };
    },
  });

  const messages = [];
  const sock = { sendMessage: async (jid, content) => messages.push({ jid, ...content }) };

  await handleGroupMessage(sock, "group@g.us", "628111@s.whatsapp.net", ".tebakangka", {}, false);
  assert.ok(activeGame);
  assert.match(messages.at(-1).text, /Tebak angka 1-50 dimulai/);

  const targetAnswer = activeGame.answer;
  await handleGroupMessage(sock, "group@g.us", "628111@s.whatsapp.net", `.tebak ${targetAnswer}`, {}, false);
  assert.equal(activeGame, null);
  assert.match(messages.at(-1).text, /Benar, @628111/);

  await handleGroupMessage(sock, "group@g.us", "628111@s.whatsapp.net", ".skor", {}, false);
  assert.match(messages.at(-1).text, /\*1\* poin/);

  await handleGroupMessage(sock, "group@g.us", "628111@s.whatsapp.net", ".topskor", {}, false);
  assert.match(messages.at(-1).text, /1\. @628111 — 1 poin/);

  await handleGroupMessage(sock, "group@g.us", "628111@s.whatsapp.net", ".profil", {}, false);
  assert.match(messages.at(-1).text, /Peringkat: \*#1\* dari 1 anggota/);
});

test("group poll lifecycle creates a poll, records votes, and reports results", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  const originalAutoMod = cfg.AUTO_MODERATION_ENABLED;
  t.after(() => {
    cfg.DRY_RUN = originalDryRun;
    cfg.AUTO_MODERATION_ENABLED = originalAutoMod;
  });
  cfg.DRY_RUN = false;
  cfg.AUTO_MODERATION_ENABLED = false;

  let currentPoll = null;
  let pollStartedAt = 0;

  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup uji" }),
    getGroupPoll: () => currentPoll,
    setGroupPoll: (_jid, poll) => { currentPoll = poll; },
    getGroupPollLastStartedAt: () => pollStartedAt,
    markGroupPollStarted: (_jid, ts) => { pollStartedAt = ts; },
  });

  const messages = [];
  const sock = { sendMessage: async (jid, content) => messages.push({ jid, ...content }) };

  await handleGroupMessage(
    sock,
    "group@g.us",
    "628222@s.whatsapp.net",
    ".poll Jadwal diskusi? | Sabtu; Minggu",
    {},
    false
  );
  assert.ok(currentPoll);
  assert.match(messages.at(-1).text, /Polling grup/);

  await handleGroupMessage(sock, "group@g.us", "628333@s.whatsapp.net", ".vote 2", {}, false);
  assert.match(messages.at(-1).text, /opsi 2/);

  await handleGroupMessage(sock, "group@g.us", "628333@s.whatsapp.net", ".hasilpoll", {}, false);
  assert.match(messages.at(-1).text, /2\. Minggu — 1 suara/);
  assert.match(messages.at(-1).text, /Total suara: 1/);
});

test("owner .pause, .status, and .resume commands toggle monitoring state", async (t) => {
  let paused = false;

  patchStore(t, {
    getOwnerJid: () => "owner@s.whatsapp.net",
    getAllSessions: () => [],
    listGroups: () => [{ jid: "group@g.us", name: "Grup uji" }],
    listQueuedNumbers: () => [],
    isMonitoringPaused: () => paused,
    setMonitoringPaused: (next) => { paused = Boolean(next); },
  });

  const messages = [];
  const sock = { sendMessage: async (jid, content) => messages.push({ jid, ...content }) };

  assert.equal(await handleOwnerCommand(sock, ".pause"), true);
  assert.equal(paused, true);
  assert.match(messages.at(-1).text, /dijeda/);

  assert.equal(await handleOwnerCommand(sock, ".status"), true);
  assert.match(messages.at(-1).text, /Pemantauan permintaan join: DIJEDA/);

  assert.equal(await handleOwnerCommand(sock, ".resume"), true);
  assert.equal(paused, false);
  assert.match(messages.at(-1).text, /dilanjutkan/);
});

test("moderation-rules detects identity-targeted insults and ignores neutral text", () => {
  assert.match(matchModerationKeywords("dasar gay bodoh", cfg) || "", /penghinaan|frasa/);
  assert.equal(matchModerationKeywords("Selamat sore semuanya, mari berdiskusi dengan baik.", cfg), null);
});

test("group moderation commands allow group admins and owner while blocking regular members and admin-vs-admin actions", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  const originalMaxWarnings = cfg.MAX_WARNINGS_BEFORE_KICK;
  t.after(() => {
    cfg.DRY_RUN = originalDryRun;
    cfg.MAX_WARNINGS_BEFORE_KICK = originalMaxWarnings;
  });
  cfg.DRY_RUN = false;
  cfg.MAX_WARNINGS_BEFORE_KICK = 3;

  const warnings = {};
  const bans = {};
  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup uji" }),
    getWarningCount: (_jid, num) => warnings[num] || 0,
    addWarning: (_jid, num) => {
      warnings[num] = (warnings[num] || 0) + 1;
      return warnings[num];
    },
    clearWarnings: (_jid, num) => {
      delete warnings[num];
    },
    setGroupBan: (_jid, num, record) => {
      bans[num] = record;
    },
    removeGroupBan: (_jid, num) => {
      if (!bans[num]) return false;
      delete bans[num];
      return true;
    },
    clearSeenRequest: () => {},
  });

  const adminJid = "628100@s.whatsapp.net";
  const admin2Jid = "628200@s.whatsapp.net";
  const memberJid = "628300@s.whatsapp.net";
  const regularSenderJid = "628400@s.whatsapp.net";
  const ownerJid = `${cfg.OWNER_NUMBER}@s.whatsapp.net`;

  const messages = [];
  const participantActions = [];
  const sock = {
    user: { id: "628999:1@s.whatsapp.net" },
    groupMetadata: async () => ({
      participants: [
        { id: adminJid, admin: "admin" },
        { id: admin2Jid, admin: "superadmin" },
        { id: memberJid, admin: null },
        { id: regularSenderJid, admin: null },
      ],
    }),
    sendMessage: async (jid, content) => messages.push({ jid, ...content }),
    groupParticipantsUpdate: async (groupJid, targets, action) => {
      participantActions.push({ groupJid, targets, action });
      return targets.map((jid) => ({ jid, status: "200" }));
    },
  };

  // 1. Anggota biasa ditolak dengan pesan akses ditolak dan tanpa aksi moderasi
  for (const cmd of [".warnings @628300", ".warn @628300", ".kick @628300", ".ban @628300", ".unban @628300"]) {
    await handleGroupMessage(sock, "group@g.us", regularSenderJid, cmd, {}, false);
    assert.match(messages.at(-1).text, /Akses ditolak: command moderasi/);
  }
  assert.equal(messages.length, 5);
  assert.equal(participantActions.length, 0);
  assert.equal(Object.keys(warnings).length, 0);
  assert.equal(Object.keys(bans).length, 0);

  // 2. Admin grup dapat menjalankan .warnings, .warn, .kick, .ban, dan .unban ke anggota biasa
  await handleGroupMessage(sock, "group@g.us", adminJid, ".warnings @628300", {}, false);
  assert.match(messages.at(-1).text, /0\/3 peringatan/);

  await handleGroupMessage(sock, "group@g.us", adminJid, ".warn @628300 spam", {}, false);
  assert.equal(warnings["628300"], 1);
  assert.match(messages.at(-1).text, /peringatan 1\/3 \(spam\)/);

  await handleGroupMessage(sock, "group@g.us", adminJid, ".kick @628300 rusuh", {}, false);
  assert.deepEqual(participantActions.at(-1), {
    groupJid: "group@g.us",
    targets: [memberJid],
    action: "remove",
  });
  assert.match(messages.at(-1).text, /dikeluarkan: rusuh/);

  await handleGroupMessage(sock, "group@g.us", adminJid, ".ban @628300 pelanggaran berat", {}, false);
  assert.equal(Boolean(bans["628300"]), true);
  assert.match(messages.at(-1).text, /diblokir dan dikeluarkan/);

  await handleGroupMessage(sock, "group@g.us", adminJid, ".unban @628300", {}, false);
  assert.equal(Boolean(bans["628300"]), false);
  assert.equal(warnings["628300"], undefined);
  assert.match(messages.at(-1).text, /sudah dicabut/);

  // 3. Admin grup tidak bisa memoderasi sesama admin grup maupun owner
  const actionsBeforeAdminCheck = participantActions.length;
  await handleGroupMessage(sock, "group@g.us", adminJid, ".kick @628200", {}, false);
  assert.match(messages.at(-1).text, /tidak dapat memoderasi sesama admin grup/);
  assert.equal(participantActions.length, actionsBeforeAdminCheck);

  await handleGroupMessage(sock, "group@g.us", adminJid, `.ban @${cfg.OWNER_NUMBER}`, {}, false);
  assert.match(messages.at(-1).text, /owner atau akun bot ditolak/);
  assert.equal(participantActions.length, actionsBeforeAdminCheck);

  // 4. Owner bot tetap bisa memoderasi meskipun tidak masuk daftar admin grup
  await handleGroupMessage(sock, "group@g.us", ownerJid, ".kick @628200 pelanggaran", {}, true);
  assert.deepEqual(participantActions.at(-1), {
    groupJid: "group@g.us",
    targets: [admin2Jid],
    action: "remove",
  });
  assert.match(messages.at(-1).text, /dikeluarkan: pelanggaran/);
});

test("group moderation security guards reject forged owner, fromMe, metadata failure, cross-domain collision, and owner phone-target", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  t.after(() => {
    cfg.DRY_RUN = originalDryRun;
  });
  cfg.DRY_RUN = false;

  const warnings = {};
  const bans = {};
  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup keamanan" }),
    getWarningCount: (_jid, num) => warnings[num] || 0,
    addWarning: (_jid, num) => {
      warnings[num] = (warnings[num] || 0) + 1;
      return warnings[num];
    },
    setGroupBan: (_jid, num, record) => {
      bans[num] = record;
    },
  });

  const messages = [];
  const participantActions = [];
  const makeSock = (participants, shouldFailMetadata = false) => ({
    user: { id: "628999:1@s.whatsapp.net", lid: "999999@lid" },
    groupMetadata: async () => {
      if (shouldFailMetadata) throw new Error("metadata unavailable");
      return { participants };
    },
    sendMessage: async (jid, content) => messages.push({ jid, ...content }),
    groupParticipantsUpdate: async (groupJid, targets, action) => {
      participantActions.push({ groupJid, targets, action });
      return targets.map((jid) => ({ jid, status: "200" }));
    },
  });

  // 1. senderIsOwner: true palsu dengan JID non-owner ditolak
  const sockBasic = makeSock([
    { id: "628400@s.whatsapp.net", admin: null },
    { id: "628300@s.whatsapp.net", admin: null },
  ]);
  await handleGroupMessage(sockBasic, "group@g.us", "628400@s.whatsapp.net", ".kick @628300", {}, true);
  assert.match(messages.at(-1).text, /Akses ditolak/);
  assert.equal(participantActions.length, 0);

  // 2. Pesan fromMe ditolak
  await handleGroupMessage(
    sockBasic,
    "group@g.us",
    "628400@s.whatsapp.net",
    ".kick @628300",
    { key: { fromMe: true, participant: "628400@s.whatsapp.net" } },
    true
  );
  assert.equal(participantActions.length, 0);

  // 3. groupMetadata error -> fail-closed untuk non-owner
  const sockBrokenMeta = makeSock([], true);
  await handleGroupMessage(sockBrokenMeta, "group@g.us", "628100@s.whatsapp.net", ".ban @628300", {}, false);
  assert.match(messages.at(-1).text, /Gagal memverifikasi status admin grup/);
  assert.equal(participantActions.length, 0);
  assert.equal(Object.keys(bans).length, 0);

  // 4. Kolisi nomor lintas-domain (@s.whatsapp.net vs @lid) ditolak
  const sockCrossDomain = makeSock([
    { id: "12345@lid", admin: "admin" },
    { id: "12345@s.whatsapp.net", admin: null },
    { id: "628300@s.whatsapp.net", admin: null },
  ]);
  await handleGroupMessage(sockCrossDomain, "group@g.us", "12345@s.whatsapp.net", ".kick @628300", {}, false);
  assert.match(messages.at(-1).text, /Akses ditolak/);
  assert.equal(participantActions.length, 0);

  // 5. Grup mode LID: admin dengan message.key.participant=@lid + participantAlt=@s.whatsapp.net berhasil,
  //    anggota biasa dengan LID ditolak, dan admin tidak bisa ban owner via nomor HP
  const ownerPhone = "628888888888";
  const sockLid = makeSock([
    { id: "111222333@lid", admin: "admin" },
    { id: "444555666@lid", admin: null },
    { id: `${cfg.OWNER_NUMBER}@lid`, phoneNumber: `${ownerPhone}@s.whatsapp.net`, admin: "superadmin" },
    { id: "777888999@lid", phoneNumber: "628300@s.whatsapp.net", admin: null },
  ]);

  await handleGroupMessage(
    sockLid,
    "group@g.us",
    "628444@s.whatsapp.net",
    ".warn @628300 spam",
    { key: { participant: "444555666@lid", participantAlt: "628444@s.whatsapp.net" } },
    false
  );
  assert.match(messages.at(-1).text, /Akses ditolak/);
  assert.equal(warnings["628300"], undefined);

  await handleGroupMessage(
    sockLid,
    "group@g.us",
    "628111@s.whatsapp.net",
    `.ban @${ownerPhone}`,
    { key: { participant: "111222333@lid", participantAlt: "628111@s.whatsapp.net" } },
    false
  );
  assert.match(messages.at(-1).text, /owner atau akun bot ditolak/);
  assert.equal(participantActions.length, 0);

  await handleGroupMessage(
    sockLid,
    "group@g.us",
    "628111@s.whatsapp.net",
    ".kick @628300 rusuh",
    { key: { participant: "111222333@lid", participantAlt: "628111@s.whatsapp.net" } },
    false
  );
  assert.deepEqual(participantActions.at(-1), {
    groupJid: "group@g.us",
    targets: ["777888999@lid"],
    action: "remove",
  });
  assert.match(messages.at(-1).text, /dikeluarkan: rusuh/);
});

test("group moderation resolves real admins across Baileys LID/PN mappings while rejecting non-admins", async (t) => {
  const originalDryRun = cfg.DRY_RUN;
  t.after(() => {
    cfg.DRY_RUN = originalDryRun;
  });
  cfg.DRY_RUN = false;

  const warnings = {};
  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup LID-PN" }),
    getWarningCount: (_jid, num) => warnings[num] || 0,
    addWarning: (_jid, num) => {
      warnings[num] = (warnings[num] || 0) + 1;
      return warnings[num];
    },
  });

  // 1. Admin mengirim dari PN (tanpa participantAlt), metadata hanya menyimpan LID (tanpa phoneNumber)
  const messages1 = [];
  const actions1 = [];
  const sockPnToLid = {
    user: { id: "628999@s.whatsapp.net" },
    signalRepository: {
      lidMapping: {
        getLIDForPN: async (pn) => (pn === "628111@s.whatsapp.net" ? "111222333@lid" : null),
        getPNForLID: async () => null,
      },
    },
    groupMetadata: async () => ({
      participants: [
        { id: "111222333@lid", admin: "admin" },
        { id: "444555666@lid", admin: null },
        { id: "777888999@lid", admin: null },
      ],
    }),
    sendMessage: async (jid, content) => messages1.push({ jid, ...content }),
    groupParticipantsUpdate: async (groupJid, targets, action) => {
      actions1.push({ groupJid, targets, action });
      return targets.map((jid) => ({ jid, status: "200" }));
    },
  };

  await handleGroupMessage(
    sockPnToLid,
    "group@g.us",
    "628111@s.whatsapp.net",
    ".kick @777888999",
    { key: { participant: "628111@s.whatsapp.net" } },
    false
  );
  assert.equal(actions1.length, 1);
  assert.match(messages1.at(-1).text, /dikeluarkan/);

  await handleGroupMessage(
    sockPnToLid,
    "group@g.us",
    "628444@s.whatsapp.net",
    ".kick @777888999",
    { key: { participant: "628444@s.whatsapp.net" } },
    false
  );
  assert.match(messages1.at(-1).text, /Akses ditolak/);
  assert.equal(actions1.length, 1);

  // 2. Admin mengirim dari LID (tanpa participantAlt), metadata hanya menyimpan PN,
  //    plus entri ganda dan suffix @hosted/@hosted.lid
  const messages2 = [];
  const actions2 = [];
  const sockLidToPn = {
    user: { id: "628999@s.whatsapp.net" },
    signalRepository: {
      lidMapping: {
        getLIDForPN: async () => null,
        getPNForLID: async (lid) => (lid === "111222333@lid" ? "628111:0@s.whatsapp.net" : null),
        getLIDsForPNs: async (pns) =>
          pns.includes("628555@s.whatsapp.net")
            ? [{ pn: "628555@s.whatsapp.net", lid: "555666777@lid" }]
            : null,
      },
    },
    groupMetadata: async () => ({
      participants: [
        { id: "628111@s.whatsapp.net", admin: "superadmin" },
        { id: "628111@s.whatsapp.net", admin: null }, // duplikat
        { id: "628555@s.whatsapp.net", admin: "admin" },
        { id: "628444@s.whatsapp.net", admin: null },
        { id: "628300@s.whatsapp.net", admin: null },
      ],
    }),
    sendMessage: async (jid, content) => messages2.push({ jid, ...content }),
    groupParticipantsUpdate: async (groupJid, targets, action) => {
      actions2.push({ groupJid, targets, action });
      return targets.map((jid) => ({ jid, status: "200" }));
    },
  };

  await handleGroupMessage(
    sockLidToPn,
    "group@g.us",
    "111222333:2@hosted.lid",
    ".warn @628300 tes",
    { key: { participant: "111222333:2@hosted.lid" } },
    false
  );
  assert.equal(warnings["628300"], 1);
  assert.match(messages2.at(-1).text, /peringatan 1\/3 \(tes\)/);

  // Admin ke-2 hanya bisa dicocokkan lewat batch getLIDsForPNs
  await handleGroupMessage(
    sockLidToPn,
    "group@g.us",
    "555666777@lid",
    ".kick @628300 rusuh",
    { key: { participant: "555666777@lid" } },
    false
  );
  assert.equal(actions2.length, 1);
  assert.match(messages2.at(-1).text, /dikeluarkan: rusuh/);

  // Anggota biasa tetap ditolak
  await handleGroupMessage(
    sockLidToPn,
    "group@g.us",
    "999000111@lid",
    ".ban @628300",
    { key: { participant: "999000111@lid" } },
    false
  );
  assert.match(messages2.at(-1).text, /Akses ditolak/);
  assert.equal(actions2.length, 1);
});

test(".serverinfo reports generic OS, CPU, RAM, storage, and runtime without leaking host/user identity", async (t) => {
  patchStore(t, {
    getGroup: () => ({ jid: "group@g.us", name: "Grup uji" }),
  });

  const directMessages = [];
  await handleServerInfoCommand({
    sendMessage: async (jid, content) => directMessages.push({ jid, ...content }),
  }, "chat@s.whatsapp.net", {
    platform: "linux",
    arch: "x64",
    readFileSync: (filePath) => {
      if (filePath === "/etc/os-release") return 'PRETTY_NAME="Arch Linux"\n';
      throw new Error("ENOENT");
    },
    readdirSync: () => ["nvme0n1", "loop0"],
    statfsSync: () => ({
      bsize: 4096,
      blocks: 268435456, // 1024 GiB
      bavail: 134217728, // 512 GiB free
    }),
    cpus: () => Array.from({ length: 8 }, () => ({ model: "AMD Ryzen 7 7840HS w/ Radeon 780M Graphics" })),
    totalmem: () => 16 * 1024 ** 3,
    freemem: () => 10 * 1024 ** 3,
    memoryUsage: () => ({ rss: 128 * 1024 ** 2 }),
    nodeVersion: "22.11.0",
    uptime: () => 3725,
  });

  const text = directMessages[0].text;
  assert.match(text, /INFO SERVER BOT/);
  assert.match(text, /Arch Linux \(x64\)/);
  assert.match(text, /AMD Ryzen 7 \(8 core\)/);
  assert.match(text, /6\.0 \/ 16\.0 GB \(38%\)/);
  assert.match(text, /NVMe SSD — 512\.0 \/ 1024\.0 GB \(50%\)/);
  assert.match(text, /Node\.js v22/);
  assert.match(text, /128 MB/);
  assert.match(text, /1 jam 2 menit/);

  // Uji handler grup & DM memakai environment nyata sekaligus memastikan data sensitif tidak bocor
  const handlerMessages = [];
  const sock = { sendMessage: async (jid, content) => handlerMessages.push({ jid, ...content }) };
  await handleGroupMessage(sock, "group@g.us", "628111@s.whatsapp.net", ".serverinfo", {}, false);
  await handlePrivateMessage(sock, {
    key: { remoteJid: "628111@s.whatsapp.net", fromMe: false },
    message: { conversation: ".serverinfo" },
  });

  assert.equal(handlerMessages.length, 2);
  const hostname = os.hostname();
  const username = os.userInfo().username;
  for (const msg of handlerMessages) {
    assert.match(msg.text, /INFO SERVER BOT/);
    assert.match(msg.text, /OS:/);
    assert.match(msg.text, /CPU:/);
    assert.match(msg.text, /RAM:/);
    assert.match(msg.text, /Penyimpanan:/);
    if (hostname) assert.equal(msg.text.includes(hostname), false);
    if (username) assert.equal(msg.text.includes(username), false);
    assert.doesNotMatch(msg.text, /\/home\/|\/dev\/nvme/);
  }

  // Fallback jika statfsSync tidak tersedia
  const noStatText = formatServerInfo({
    osName: "Linux",
    arch: "x64",
    cpu: { model: "Generic CPU", cores: 2 },
    ram: { totalBytes: 4 * 1024 ** 3, usedBytes: 2 * 1024 ** 3, usedPercent: 50 },
    storage: { type: "SSD", usage: null },
    nodeVersion: "Node.js v22",
    botRssBytes: 64 * 1024 ** 2,
    uptimeSeconds: 30,
  });
  assert.match(noStatText, /Penyimpanan:\* SSD\n/);
  assert.match(noStatText, /Uptime Bot:\* 30 detik/);
});

