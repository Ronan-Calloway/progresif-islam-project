/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

/**
 * Penyimpanan berbasis file JSON lokal (data.json), tanpa perlu database.
 *
 * Struktur data:
 *   groups             : { [groupJid]: { name, addedAt } }               -> grup yang terdaftar dipantau
 *   sessions           : { [sessionId]: {...lihat index.js...} }         -> sesi verifikasi (aktif & menunggu review)
 *   activeSessionByNum : { [nomor]: sessionId }                          -> sesi yang SEDANG dijawab orang itu
 *   queueByNumber      : { [nomor]: [{ groupJid, groupName }, ...] }     -> grup lain yang antre untuk nomor itu
 *   seenRequests       : { [`${groupJid}:${nomor}`]: timestamp }         -> anti proses dobel
 *   nextId             : number                                          -> counter ID sesi verifikasi
 */

const fs = require("fs");
const path = require("path");

const DATA_FILE = path.resolve(__dirname, "../../data.json");

function defaultData() {
  return {
    groups: {},
    sessions: {},
    verificationStatuses: {},
    activeSessionByNumber: {},
    queueByNumber: {},
    seenRequests: {},
    nextId: 1,
    ownerJid: null,
    lastVerificationAt: 0,
    lastVerificationByNumber: {},
    groupGames: {},
    groupQuizCooldowns: {},
    groupModeration: {},
    groupScores: {},
    groupMemberCommandCooldowns: {},
    groupDailyCommandUsage: {},
    groupPolls: {},
    groupPollCooldowns: {},
    monitoringPaused: false,
    ollamaModerationEnabled: null,
    botAdmins: {},
    adminRequests: {},
    nextAdminRequestId: 1,
    groupNotes: {},
    groupAfk: {},
    reminders: [],
    economy: {},
    ghostSettings: {},
    chatXp: {},
  };
}

function loadData() {
  if (!fs.existsSync(DATA_FILE)) return defaultData();
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
    return { ...defaultData(), ...raw };
  } catch (e) {
    console.error("Gagal membaca data.json, mulai dari kosong.", e);
    return defaultData();
  }
}

function saveData() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf-8");
}

let data = loadData();

module.exports = {
  // ---- grup terdaftar ----
  addGroup(jid, name) {
    data.groups[jid] = { name, addedAt: Date.now() };
    saveData();
  },
  removeGroup(jid) {
    delete data.groups[jid];
    saveData();
  },
  getGroup(jid) {
    const group = data.groups[jid];
    return group ? { jid, ...group } : null;
  },
  listGroups() {
    // urutan stabil berdasarkan waktu ditambahkan
    return Object.entries(data.groups)
      .map(([jid, g]) => ({ jid, ...g }))
      .sort((a, b) => a.addedAt - b.addedAt);
  },

  // ---- sesi verifikasi ----
  nextSessionId() {
    const id = data.nextId;
    data.nextId += 1;
    saveData();
    return id;
  },
  setSession(id, session) {
    data.sessions[id] = session;
    saveData();
  },
  getSession(id) {
    return data.sessions[id] || null;
  },
  deleteSession(id) {
    delete data.sessions[id];
    saveData();
  },
  getSessionsByStatus(status) {
    return Object.values(data.sessions).filter((s) => s.status === status);
  },
  getAllSessions() {
    return Object.values(data.sessions);
  },
  setVerificationStatus(number, groupJid, status, sessionId, groupName) {
    if (!data.verificationStatuses[number]) data.verificationStatuses[number] = {};
    data.verificationStatuses[number][groupJid] = {
      groupJid,
      groupName,
      status,
      sessionId,
      updatedAt: Date.now(),
    };
    saveData();
  },
  getVerificationStatuses(number) {
    return Object.values(data.verificationStatuses[number] || {})
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
  listQueuedNumbers() {
    return Object.keys(data.queueByNumber);
  },
  hasQueuedGroup(number, groupJid) {
    return (data.queueByNumber[number] || []).some((item) => item.groupJid === groupJid);
  },
  getGroupGame(groupJid) {
    return data.groupGames[groupJid] || null;
  },
  setGroupGame(groupJid, game) {
    data.groupGames[groupJid] = game;
    saveData();
  },
  deleteGroupGame(groupJid) {
    delete data.groupGames[groupJid];
    saveData();
  },
  getGroupQuizLastStartedAt(groupJid) {
    return data.groupQuizCooldowns[groupJid] || 0;
  },
  markGroupQuizStarted(groupJid, timestamp) {
    data.groupQuizCooldowns[groupJid] = timestamp;
    saveData();
  },
  getGroupScore(groupJid, number) {
    return data.groupScores[groupJid]?.[number] || 0;
  },
  addGroupScore(groupJid, number) {
    if (!data.groupScores[groupJid]) data.groupScores[groupJid] = {};
    data.groupScores[groupJid][number] = (data.groupScores[groupJid][number] || 0) + 1;
    saveData();
    return data.groupScores[groupJid][number];
  },
  getGroupLeaderboard(groupJid, limit = 5) {
    return Object.entries(data.groupScores[groupJid] || {})
      .map(([number, score]) => ({ number, score }))
      .sort((a, b) => b.score - a.score || a.number.localeCompare(b.number))
      .slice(0, limit);
  },
  getGroupRank(groupJid, number) {
    const leaderboard = Object.entries(data.groupScores[groupJid] || {})
      .map(([memberNumber, score]) => ({ number: memberNumber, score }))
      .sort((a, b) => b.score - a.score || a.number.localeCompare(b.number));
    const index = leaderboard.findIndex((entry) => entry.number === number);
    return index < 0 ? null : { rank: index + 1, totalMembers: leaderboard.length };
  },
  getGroupMemberCommandLastUsedAt(groupJid, number, command) {
    return data.groupMemberCommandCooldowns[`${groupJid}:${number}:${command}`] || 0;
  },
  markGroupMemberCommandUsed(groupJid, number, command, timestamp) {
    data.groupMemberCommandCooldowns[`${groupJid}:${number}:${command}`] = timestamp;
    saveData();
  },
  getDailyCommandCount(chatJid, command, dateKey) {
    return data.groupDailyCommandUsage?.[`${chatJid}:${command}:${dateKey}`] || 0;
  },
  incrementDailyCommandCount(chatJid, command, dateKey) {
    if (!data.groupDailyCommandUsage) data.groupDailyCommandUsage = {};
    const key = `${chatJid}:${command}:${dateKey}`;
    data.groupDailyCommandUsage[key] = (data.groupDailyCommandUsage[key] || 0) + 1;
    saveData();
    return data.groupDailyCommandUsage[key];
  },
  getGroupPoll(groupJid) {
    return data.groupPolls[groupJid] || null;
  },
  setGroupPoll(groupJid, poll) {
    data.groupPolls[groupJid] = poll;
    saveData();
  },
  deleteGroupPoll(groupJid) {
    delete data.groupPolls[groupJid];
    saveData();
  },
  getGroupPollLastStartedAt(groupJid) {
    return data.groupPollCooldowns[groupJid] || 0;
  },
  markGroupPollStarted(groupJid, timestamp) {
    data.groupPollCooldowns[groupJid] = timestamp;
    saveData();
  },
  getWarningCount(groupJid, number) {
    return data.groupModeration[groupJid]?.warnings?.[number] || 0;
  },
  addWarning(groupJid, number) {
    if (!data.groupModeration[groupJid]) data.groupModeration[groupJid] = {};
    if (!data.groupModeration[groupJid].warnings) data.groupModeration[groupJid].warnings = {};
    data.groupModeration[groupJid].warnings[number] =
      (data.groupModeration[groupJid].warnings[number] || 0) + 1;
    saveData();
    return data.groupModeration[groupJid].warnings[number];
  },
  clearWarnings(groupJid, number) {
    const warnings = data.groupModeration[groupJid]?.warnings;
    if (!warnings) return;
    delete warnings[number];
    saveData();
  },
  getGroupBan(groupJid, number) {
    return data.groupModeration[groupJid]?.bans?.[number] || null;
  },
  setGroupBan(groupJid, number, record) {
    if (!data.groupModeration[groupJid]) data.groupModeration[groupJid] = {};
    if (!data.groupModeration[groupJid].bans) data.groupModeration[groupJid].bans = {};
    data.groupModeration[groupJid].bans[number] = record;
    saveData();
  },
  removeGroupBan(groupJid, number) {
    const bans = data.groupModeration[groupJid]?.bans;
    if (!bans || !bans[number]) return false;
    delete bans[number];
    saveData();
    return true;
  },
  getGroupBans(groupJid) {
    return Object.entries(data.groupModeration[groupJid]?.bans || {})
      .map(([number, record]) => ({ number, ...record }))
      .sort((a, b) => a.bannedAt - b.bannedAt);
  },
  isMonitoringPaused() {
    return data.monitoringPaused === true;
  },
  setMonitoringPaused(paused) {
    data.monitoringPaused = Boolean(paused);
    saveData();
  },
  getOllamaModerationEnabled(defaultValue = true) {
    return typeof data.ollamaModerationEnabled === "boolean"
      ? data.ollamaModerationEnabled
      : defaultValue;
  },
  setOllamaModerationEnabled(enabled) {
    data.ollamaModerationEnabled = Boolean(enabled);
    saveData();
  },
  resetOllamaModerationEnabled() {
    data.ollamaModerationEnabled = null;
    saveData();
  },

  // ---- sesi aktif per nomor (yang lagi dijawab) ----
  getActiveSessionId(number) {
    return data.activeSessionByNumber[number] || null;
  },
  setActiveSessionId(number, id) {
    data.activeSessionByNumber[number] = id;
    saveData();
  },
  clearActiveSessionId(number) {
    delete data.activeSessionByNumber[number];
    saveData();
  },

  // ---- antrean grup per nomor ----
  pushQueue(number, item) {
    if (!data.queueByNumber[number]) data.queueByNumber[number] = [];
    data.queueByNumber[number].push(item);
    saveData();
  },
  popQueue(number) {
    const q = data.queueByNumber[number];
    if (!q || q.length === 0) return null;
    const item = q.shift();
    if (q.length === 0) delete data.queueByNumber[number];
    saveData();
    return item;
  },
  canSendVerification(number, now, globalCooldownMs, numberCooldownMs) {
    const lastForNumber = data.lastVerificationByNumber[number] || 0;
    return (
      now - data.lastVerificationAt >= globalCooldownMs &&
      now - lastForNumber >= numberCooldownMs
    );
  },
  markVerificationSent(number, timestamp) {
    data.lastVerificationAt = timestamp;
    data.lastVerificationByNumber[number] = timestamp;
    saveData();
  },

  // ---- JID persis owner (nomor biasa ATAU LID, sesuai yang terakhir kedeteksi) ----
  setOwnerJid(jid) {
    data.ownerJid = jid;
    saveData();
  },
  getOwnerJid() {
    return data.ownerJid || null;
  },

  // ---- anti proses dobel untuk permintaan join ----
  hasSeenRequest(key) {
    return Boolean(data.seenRequests[key]);
  },
  markRequestSeen(key) {
    data.seenRequests[key] = Date.now();
    saveData();
  },
  clearSeenRequest(key) {
    delete data.seenRequests[key];
    saveData();
  },

  // ---- bot admin & pendaftaran admin ----
  isBotAdmin(number) {
    if (!number) return false;
    return Boolean(data.botAdmins?.[String(number)]);
  },
  getBotAdmin(number) {
    return data.botAdmins?.[String(number)] || null;
  },
  addBotAdmin(number, record) {
    if (!data.botAdmins) data.botAdmins = {};
    data.botAdmins[String(number)] = record;
    saveData();
  },
  removeBotAdmin(number) {
    if (!data.botAdmins?.[String(number)]) return false;
    delete data.botAdmins[String(number)];
    saveData();
    return true;
  },
  listBotAdmins() {
    return Object.values(data.botAdmins || {})
      .sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
  },
  nextAdminRequestId() {
    if (!Number.isInteger(data.nextAdminRequestId) || data.nextAdminRequestId < 1) {
      data.nextAdminRequestId = 1;
    }
    const id = data.nextAdminRequestId;
    data.nextAdminRequestId += 1;
    saveData();
    return id;
  },
  setAdminRequest(id, request) {
    if (!data.adminRequests) data.adminRequests = {};
    data.adminRequests[id] = request;
    saveData();
  },
  getAdminRequest(id) {
    return data.adminRequests?.[id] || null;
  },
  listPendingAdminRequests() {
    return Object.values(data.adminRequests || {})
      .filter((req) => req.status === "pending")
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  },
  getPendingAdminRequestByNumber(number) {
    return Object.values(data.adminRequests || {})
      .find((req) => req.status === "pending" && req.number === String(number)) || null;
  },

  // ---- catatan grup (.note / .addnote / .delnote / .listnote) ----
  getGroupNote(groupJid, key) {
    return data.groupNotes?.[groupJid]?.[key] || null;
  },
  setGroupNote(groupJid, key, note) {
    if (!data.groupNotes) data.groupNotes = {};
    if (!data.groupNotes[groupJid]) data.groupNotes[groupJid] = {};
    data.groupNotes[groupJid][key] = note;
    saveData();
  },
  deleteGroupNote(groupJid, key) {
    const notes = data.groupNotes?.[groupJid];
    if (!notes || !notes[key]) return false;
    delete notes[key];
    saveData();
    return true;
  },
  listGroupNotes(groupJid) {
    return Object.entries(data.groupNotes?.[groupJid] || {})
      .map(([key, note]) => ({ key, ...note }))
      .sort((a, b) => a.title.localeCompare(b.title));
  },

  // ---- status AFK per grup ----
  getGroupAfk(groupJid, number) {
    return data.groupAfk?.[groupJid]?.[String(number)] || null;
  },
  setGroupAfk(groupJid, number, record) {
    if (!data.groupAfk) data.groupAfk = {};
    if (!data.groupAfk[groupJid]) data.groupAfk[groupJid] = {};
    data.groupAfk[groupJid][String(number)] = record;
    saveData();
  },
  clearGroupAfk(groupJid, number) {
    const groupMap = data.groupAfk?.[groupJid];
    if (!groupMap || !groupMap[String(number)]) return false;
    delete groupMap[String(number)];
    saveData();
    return true;
  },

  // ---- pengingat terjadwal ----
  addReminder(record) {
    if (!Array.isArray(data.reminders)) data.reminders = [];
    data.reminders.push(record);
    saveData();
    return record;
  },
  listDueReminders(now = Date.now()) {
    if (!Array.isArray(data.reminders)) return [];
    return data.reminders.filter((item) => Number(item.dueAt) <= now);
  },
  removeReminder(id) {
    if (!Array.isArray(data.reminders)) return false;
    const before = data.reminders.length;
    data.reminders = data.reminders.filter((item) => item.id !== id);
    if (data.reminders.length === before) return false;
    saveData();
    return true;
  },
  listRemindersForChat(chatJid) {
    if (!Array.isArray(data.reminders)) return [];
    return data.reminders
      .filter((item) => item.chatJid === chatJid)
      .sort((a, b) => Number(a.dueAt) - Number(b.dueAt));
  },

  // ---- ekonomi & RPG mini ----
  getEconomyProfile(number) {
    if (!data.economy) data.economy = {};
    const key = String(number);
    if (!data.economy[key]) {
      data.economy[key] = {
        wallet: 100,
        bank: 0,
        items: {},
        cooldowns: {},
      };
    }
    return data.economy[key];
  },
  saveEconomyProfile(number, profile) {
    if (!data.economy) data.economy = {};
    data.economy[String(number)] = profile;
    saveData();
    return profile;
  },
  listTopEconomy(limit = 10) {
    return Object.entries(data.economy || {})
      .map(([number, profile]) => ({
        number,
        wallet: Number(profile.wallet || 0),
        bank: Number(profile.bank || 0),
        total: Number(profile.wallet || 0) + Number(profile.bank || 0),
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, limit);
  },

  // ---- setelan anti-delete (.ghost) ----
  isGroupGhostEnabled(groupJid, defaultEnabled = true) {
    const val = data.ghostSettings?.[groupJid];
    return typeof val === "boolean" ? val : defaultEnabled;
  },
  setGroupGhostEnabled(groupJid, enabled) {
    if (!data.ghostSettings) data.ghostSettings = {};
    data.ghostSettings[groupJid] = Boolean(enabled);
    saveData();
    return data.ghostSettings[groupJid];
  },

  // ---- XP & level aktivitas chat ----
  addChatXp(scopeKey, number, delta = 10) {
    if (!data.chatXp) data.chatXp = {};
    if (!data.chatXp[scopeKey]) data.chatXp[scopeKey] = {};
    const key = String(number);
    const cur = data.chatXp[scopeKey][key] || { xp: 0, messages: 0, lastXpAt: 0 };
    cur.xp += delta;
    cur.messages += 1;
    cur.lastXpAt = Date.now();
    data.chatXp[scopeKey][key] = cur;
    saveData();
    return cur;
  },
  getChatXp(scopeKey, number) {
    return data.chatXp?.[scopeKey]?.[String(number)] || { xp: 0, messages: 0, lastXpAt: 0 };
  },
  listTopChatXp(scopeKey, limit = 10) {
    return Object.entries(data.chatXp?.[scopeKey] || {})
      .map(([number, rec]) => ({ number, xp: Number(rec.xp || 0), messages: Number(rec.messages || 0) }))
      .sort((a, b) => b.xp - a.xp)
      .slice(0, limit);
  },
};

