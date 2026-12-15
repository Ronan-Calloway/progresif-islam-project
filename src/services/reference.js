/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const USER_AGENT = "Ronan-Calloway-Bot/1.0.0 (https://github.com/Kaelan-Silvercrest/progresif-islam-project)";

function decodeHtmlEntities(text) {
  return String(text || "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&nbsp;", " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function stripHtmlTags(html) {
  return decodeHtmlEntities(String(html || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

async function searchWikipedia(rawQuery, timeoutMs = 10_000, fetchImpl = globalThis.fetch) {
  const trimmed = String(rawQuery || "").trim();
  const langMatch = trimmed.match(/^([a-z]{2}):\s*([\s\S]+)$/i);
  const lang = langMatch ? langMatch[1].toLowerCase() : "id";
  const query = (langMatch ? langMatch[2] : trimmed).trim();
  if (!query) throw new Error("Kata kunci Wikipedia tidak boleh kosong.");

  const fetchSummary = async (title) => {
    const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s+/g, "_"))}`;
    const response = await fetchImpl(url, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Wikipedia HTTP ${response.status}`);
    return response.json();
  };

  let data = await fetchSummary(query);
  if (!data || data.type === "disambiguation") {
    const searchUrl = new URL(`https://${lang}.wikipedia.org/w/api.php`);
    searchUrl.searchParams.set("action", "opensearch");
    searchUrl.searchParams.set("search", query);
    searchUrl.searchParams.set("limit", "1");
    searchUrl.searchParams.set("namespace", "0");
    searchUrl.searchParams.set("format", "json");

    const searchResp = await fetchImpl(searchUrl, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (searchResp.ok) {
      const searchPayload = await searchResp.json();
      const matchedTitle = searchPayload?.[1]?.[0];
      if (matchedTitle) {
        const matchedData = await fetchSummary(matchedTitle);
        if (matchedData) data = matchedData;
      }
    }
  }

  if (!data || !data.extract) {
    return null;
  }

  return {
    title: data.title || query,
    description: data.description || "",
    extract: String(data.extract).trim(),
    url: data.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(data.title || query)}`,
    lang,
  };
}

function parseKbbiHtml(html, word) {
  const definitions = [];
  const listMatches = String(html || "").matchAll(/<ol[^>]*>([\s\S]*?)<\/ol>|<ul[^>]*class="[^"]*adjusted-par[^"]*"[^>]*>([\s\S]*?)<\/ul>/gi);
  for (const block of listMatches) {
    const inner = block[1] || block[2] || "";
    const items = inner.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi);
    for (const item of items) {
      const cleaned = stripHtmlTags(item[1])
        .replace(/^(?:[a-z]+\s+)?\d+\s+/i, "")
        .trim();
      if (cleaned && cleaned.length > 2) {
        definitions.push(cleaned);
      }
      if (definitions.length >= 6) break;
    }
    if (definitions.length >= 6) break;
  }

  if (!definitions.length) return null;
  const lemmaMatch = String(html || "").match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
  const lemma = lemmaMatch ? stripHtmlTags(lemmaMatch[1]).replace(/\s*\d+\s*$/, "").trim() : word;
  return {
    word: lemma || word,
    definitions,
    source: "KBBI Kemdikbud",
    url: `https://kbbi.kemdikbud.go.id/entri/${encodeURIComponent(word)}`,
  };
}

async function lookupWiktionaryFallback(word, timeoutMs, fetchImpl) {
  const url = new URL("https://id.wiktionary.org/w/api.php");
  url.searchParams.set("action", "query");
  url.searchParams.set("prop", "extracts");
  url.searchParams.set("explaintext", "1");
  url.searchParams.set("titles", word.toLowerCase());
  url.searchParams.set("format", "json");

  const response = await fetchImpl(url, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) return null;
  const payload = await response.json();
  const pages = payload?.query?.pages || {};
  const page = Object.values(pages)[0];
  if (!page || page.missing !== undefined || !page.extract) return null;

  const lines = String(page.extract)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("=") && line.length > 3)
    .slice(0, 5);
  if (!lines.length) return null;

  return {
    word: page.title || word,
    definitions: lines,
    source: "Wiktionary Indonesia",
    url: `https://id.wiktionary.org/wiki/${encodeURIComponent(page.title || word)}`,
  };
}

async function lookupKbbi(rawWord, timeoutMs = 10_000, fetchImpl = globalThis.fetch) {
  const word = String(rawWord || "").trim().toLowerCase();
  if (!word) throw new Error("Kata KBBI tidak boleh kosong.");

  try {
    const response = await fetchImpl(`https://kbbi.kemdikbud.go.id/entri/${encodeURIComponent(word)}`, {
      headers: { Accept: "text/html", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) {
      const html = await response.text();
      if (!/Entri tidak ditemukan/i.test(html)) {
        const parsed = parseKbbiHtml(html, word);
        if (parsed) return parsed;
      }
    }
  } catch {
    // Fallback ke Wiktionary Indonesia bila endpoint KBBI tidak merespons.
  }

  return lookupWiktionaryFallback(word, timeoutMs, fetchImpl);
}

module.exports = {
  lookupKbbi,
  parseKbbiHtml,
  searchWikipedia,
};
