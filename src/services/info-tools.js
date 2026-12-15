/*
 * Progresif Islam Project - WhatsApp Verification & Moderation Bot
 * Copyright (C) 2026 Ronan Calloway / Kaelan Silvercrest
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

const WMO_WEATHER_LABELS = {
  0: "Cerah",
  1: "Sebagian besar cerah",
  2: "Berawan sebagian",
  3: "Mendung",
  45: "Berkabut",
  48: "Kabut embun",
  51: "Gerimis ringan",
  53: "Gerimis sedang",
  55: "Gerimis lebat",
  61: "Hujan ringan",
  63: "Hujan sedang",
  65: "Hujan lebat",
  71: "Salju ringan",
  73: "Salju sedang",
  75: "Salju lebat",
  80: "Hujan lokal ringan",
  81: "Hujan lokal sedang",
  82: "Hujan lokal deras",
  95: "Badai petir",
  96: "Badai petir & hujan es ringan",
  99: "Badai petir & hujan es lebat",
};

function isPrivateOrLocalHostname(hostname) {
  const host = String(hostname || "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local")) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|::1$|fc00:|fe80:|\[::1\]$)/i.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  return false;
}

async function fetchWeatherForecast(cityQuery, timeoutMs = 10_000, fetchImpl = globalThis.fetch) {
  const city = String(cityQuery || "").trim();
  if (!city) throw new Error("Nama kota tidak boleh kosong.");

  const geoUrl = new URL("https://geocoding-api.open-meteo.com/v1/search");
  geoUrl.searchParams.set("name", city);
  geoUrl.searchParams.set("count", "1");
  geoUrl.searchParams.set("language", "id");
  geoUrl.searchParams.set("format", "json");

  const geoResp = await fetchImpl(geoUrl, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!geoResp.ok) throw new Error(`Geocoding HTTP ${geoResp.status}`);
  const geoData = await geoResp.json();
  const place = geoData?.results?.[0];
  if (!place) return null;

  const forecastUrl = new URL("https://api.open-meteo.com/v1/forecast");
  forecastUrl.searchParams.set("latitude", String(place.latitude));
  forecastUrl.searchParams.set("longitude", String(place.longitude));
  forecastUrl.searchParams.set("current", "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m");
  forecastUrl.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,precipitation_probability_max");
  forecastUrl.searchParams.set("timezone", "auto");
  forecastUrl.searchParams.set("forecast_days", "1");

  const wxResp = await fetchImpl(forecastUrl, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!wxResp.ok) throw new Error(`Open-Meteo HTTP ${wxResp.status}`);
  const wxData = await wxResp.json();
  const cur = wxData?.current;
  const daily = wxData?.daily;
  if (!cur) throw new Error("Data cuaca tidak tersedia.");

  return {
    name: place.name,
    admin1: place.admin1 || "",
    country: place.country || "",
    condition: WMO_WEATHER_LABELS[cur.weather_code] || `Kode cuaca ${cur.weather_code}`,
    temperature: cur.temperature_2m,
    feelsLike: cur.apparent_temperature,
    humidity: cur.relative_humidity_2m,
    windSpeed: cur.wind_speed_10m,
    minTemp: daily?.temperature_2m_min?.[0] ?? null,
    maxTemp: daily?.temperature_2m_max?.[0] ?? null,
    rainChance: daily?.precipitation_probability_max?.[0] ?? null,
  };
}

function parseCurrencyArgs(rawArgs) {
  const tokens = String(rawArgs || "").trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 2 && /^[a-z]{3}$/i.test(tokens[0]) && /^[a-z]{3}$/i.test(tokens[1])) {
    return { amount: 1, from: tokens[0].toUpperCase(), to: tokens[1].toUpperCase() };
  }
  if (tokens.length >= 3) {
    const amount = Number(tokens[0].replace(",", "."));
    const cleaned = tokens.filter((t) => !/^(ke|to|->|=)$/i.test(t));
    if (cleaned.length >= 3 && Number.isFinite(amount) && amount > 0) {
      const from = cleaned[1].toUpperCase();
      const to = cleaned[2].toUpperCase();
      if (/^[A-Z]{3}$/.test(from) && /^[A-Z]{3}$/.test(to)) {
        return { amount, from, to };
      }
    }
  }
  return null;
}

async function convertCurrency(amount, from, to, timeoutMs = 10_000, fetchImpl = globalThis.fetch) {
  if (from === to) {
    return { amount, from, to, rate: 1, result: amount, updatedAt: new Date().toISOString().slice(0, 10) };
  }

  try {
    const resp = await fetchImpl(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (resp.ok) {
      const payload = await resp.json();
      const rate = Number(payload?.rates?.[to]);
      if (Number.isFinite(rate) && rate > 0) {
        return {
          amount,
          from,
          to,
          rate,
          result: amount * rate,
          updatedAt: String(payload.time_last_update_utc || "").slice(0, 16) || "terbaru",
        };
      }
    }
  } catch {
    // Fallback ke Frankfurter ECB API.
  }

  const fallbackUrl = new URL("https://api.frankfurter.app/latest");
  fallbackUrl.searchParams.set("amount", String(amount));
  fallbackUrl.searchParams.set("from", from);
  fallbackUrl.searchParams.set("to", to);
  const fbResp = await fetchImpl(fallbackUrl, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!fbResp.ok) throw new Error(`Kurs HTTP ${fbResp.status}`);
  const fbPayload = await fbResp.json();
  const result = Number(fbPayload?.rates?.[to]);
  if (!Number.isFinite(result)) throw new Error(`Mata uang ${from} atau ${to} tidak ditemukan.`);
  return {
    amount,
    from,
    to,
    rate: result / amount,
    result,
    updatedAt: fbPayload.date || "terbaru",
  };
}

async function expandShortUrl(rawUrl, timeoutMs = 10_000, fetchImpl = globalThis.fetch) {
  let currentUrl;
  try {
    currentUrl = new URL(String(rawUrl || "").trim());
  } catch {
    throw new Error("URL tidak valid.");
  }
  if (!["http:", "https:"].includes(currentUrl.protocol) || isPrivateOrLocalHostname(currentUrl.hostname)) {
    throw new Error("URL harus menggunakan http/https publik (bukan alamat lokal/privat).");
  }

  const hops = [currentUrl.toString()];
  for (let hop = 0; hop < 6; hop += 1) {
    const response = await fetchImpl(currentUrl.toString(), {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": "Ronan-Calloway-Bot/1.0.0" },
    }).catch(() => null);

    if (!response) break;
    const status = response.status;
    const location = response.headers?.get?.("location");
    if (status >= 300 && status < 400 && location) {
      const nextUrl = new URL(location, currentUrl);
      if (!["http:", "https:"].includes(nextUrl.protocol) || isPrivateOrLocalHostname(nextUrl.hostname)) {
        throw new Error("Redirect mengarah ke protokol atau alamat lokal yang diblokir.");
      }
      const nextStr = nextUrl.toString();
      if (hops.includes(nextStr)) break;
      hops.push(nextStr);
      currentUrl = nextUrl;
      continue;
    }
    break;
  }

  return {
    originalUrl: hops[0],
    finalUrl: hops.at(-1),
    finalHost: currentUrl.hostname,
    redirectCount: hops.length - 1,
    hops,
  };
}

module.exports = {
  convertCurrency,
  expandShortUrl,
  fetchWeatherForecast,
  isPrivateOrLocalHostname,
  parseCurrencyArgs,
};
