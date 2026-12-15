/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

/** Shared mutable runtime state & locks across command modules. */
module.exports = {
  botGeneratedMessageIds: new Set(),
  aiRequestInFlight: false,
  imageToSkinInFlight: false,
  sttInFlight: false,
  audioStickerInFlight: false,
  mediaEditInFlight: false,
  audioEffectInFlight: false,
  ttsInFlight: false,
  lastOllamaFailureLogAt: 0,
  mp3DownloadInFlight: false,
  broadcastInFlight: false,
  isPollingGroups: false,
  dryRunSeenRequests: new Set(),
  aiConversations: new Map(),
  img2pdfSessions: new Map(),
  groupMessageHistory: new Map(),
  afkReplyCooldowns: new Map(),
};

