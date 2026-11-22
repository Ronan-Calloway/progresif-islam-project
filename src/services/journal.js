/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const cfg = require("../../config.js");

async function searchJournalArticles(
  query,
  fetchImpl = globalThis.fetch,
  maxResults = cfg.JOURNAL_SEARCH_MAX_RESULTS
) {
  const resultLimit = Math.min(100, Math.max(1, Number(maxResults) || 20));
  const endpoint = new URL("https://api.crossref.org/works");
  endpoint.searchParams.set("query.bibliographic", query);
  endpoint.searchParams.set("filter", "type:journal-article");
  endpoint.searchParams.set("rows", String(Math.min(100, Math.max(30, resultLimit * 3))));
  endpoint.searchParams.set("select", "DOI,title,URL,type,container-title");

  const userAgent = cfg.CROSSREF_CONTACT_EMAIL
    ? `Ronan-Calloway-Bot/1.0.0 (mailto:${cfg.CROSSREF_CONTACT_EMAIL})`
    : "Ronan-Calloway-Bot/1.0.0";
  const response = await fetchImpl(endpoint, {
    headers: { Accept: "application/json", "User-Agent": userAgent },
    signal: AbortSignal.timeout(cfg.JOURNAL_SEARCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Crossref HTTP ${response.status}`);

  const payload = await response.json();
  const items = payload?.message?.items;
  if (!Array.isArray(items)) throw new Error("Respons metadata Crossref tidak valid");

  const seen = new Set();
  const results = [];
  for (const item of items) {
    if (item.type !== "journal-article") continue;
    const title = String(item.title?.[0] || "").replace(/[\r\n]+/g, " ").trim().slice(0, 600);
    if (!title) continue;

    const doi = String(item.DOI || "").trim();
    const key = doi.toLowerCase() || title.toLowerCase();
    if (seen.has(key)) continue;

    let link = "";
    if (/^10\.\d{4,9}\/\S+$/i.test(doi)) {
      link = `https://doi.org/${encodeURI(doi)}`;
    } else if (item.URL) {
      try {
        const url = new URL(item.URL);
        if (url.protocol === "https:") link = url.toString();
      } catch {
        link = "";
      }
    }
    if (!link) continue;

    seen.add(key);
    results.push({ title, link });
    if (results.length === resultLimit) break;
  }
  return results;
}

function chunkJournalResults(results, maxChars = cfg.JOURNAL_SEARCH_OUTPUT_CHUNK_CHARS) {
  const chunks = [];
  let current = "";
  const limit = Math.max(500, Number(maxChars) || 3000);

  for (const result of results) {
    const entry = `${result.index}. ${result.title}\n${result.link}`;
    if (current && current.length + entry.length + 2 > limit) {
      chunks.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${entry}` : entry;
  }
  if (current) chunks.push(current);
  return chunks;
}

module.exports = {
  chunkJournalResults,
  searchJournalArticles,
};

