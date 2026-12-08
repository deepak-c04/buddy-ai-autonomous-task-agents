const MAX_RESPONSE_BYTES = 48_000;
const REQUEST_TIMEOUT_MS = 7_000;
const RETRY_DELAY_MS = 180;

export class IntegrationError extends Error {
  constructor(message, attempts = 1) {
    super(message);
    this.name = "IntegrationError";
    this.attempts = attempts;
  }
}

async function readResponseTextBounded(response, limitBytes) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > limitBytes) throw new IntegrationError("The tool returned more data than this task allows.");
  if (!response.body) throw new IntegrationError("The tool returned an empty response.");
  const reader = response.body.getReader();
  const parts = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limitBytes) {
      await reader.cancel();
      throw new IntegrationError("The tool returned more data than this task allows.");
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function getJson(url, allowedHost, provider, fetchImpl = fetch, limitBytes = MAX_RESPONSE_BYTES) {
  if (!(url instanceof URL) || url.protocol !== "https:" || url.hostname !== allowedHost || url.username || url.password) {
    throw new IntegrationError("The requested tool address is outside its allowlist.");
  }

  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        redirect: "error",
        signal: controller.signal,
        headers: {
          accept: "application/json",
          "user-agent": "Buddy-AI-Autonomous-Task-Agents/0.1 (non-commercial prototype)",
        },
      });

      const transient = response.status === 429 || response.status >= 500;
      if (transient && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        continue;
      }
      if (!response.ok) throw new IntegrationError(`${provider} returned HTTP ${response.status}.`, attempt);
      const text = await readResponseTextBounded(response, limitBytes);
      let data;
      try { data = JSON.parse(text); } catch { throw new IntegrationError(`${provider} returned unreadable data.`, attempt); }
      return { data, attempts: attempt };
    } catch (error) {
      if (error instanceof IntegrationError && error.message.includes("more data")) throw error;
      lastError = error;
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw new IntegrationError(`${provider} is unavailable after one retry. Try again or replan with another source.`, 2);
}

function cleanSnippet(value) {
  return String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

export async function searchWikipedia(query, fetchImpl = fetch) {
  const url = new URL("https://en.wikipedia.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query",
    list: "search",
    srsearch: query,
    srlimit: "3",
    format: "json",
    utf8: "1",
  }).toString();
  const { data, attempts } = await getJson(url, "en.wikipedia.org", "Wikipedia search", fetchImpl);
  const rows = data?.query?.search;
  if (!Array.isArray(rows)) throw new IntegrationError("Wikipedia returned an incomplete search result.", attempts);
  return {
    kind: "public_search",
    provider: "Wikipedia",
    query,
    attempts,
    license: "CC BY-SA",
    results: rows.slice(0, 3).map((row) => ({
      title: String(row.title || "Untitled").slice(0, 160),
      snippet: cleanSnippet(row.snippet),
      url: Number.isInteger(row.pageid) && row.pageid > 0 ? `https://en.wikipedia.org/?curid=${row.pageid}` : "https://en.wikipedia.org/",
    })),
    note: rows.length ? "Search snippets are context only; open the linked page to check the source." : "No matching articles. Add a specific topic or use another source.",
  };
}

function normalizePlaceName(value) {
  return String(value || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function weatherDescription(code) {
  const labels = {
    0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast",
    45: "Fog", 48: "Freezing fog", 51: "Light drizzle", 53: "Drizzle",
    55: "Heavy drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain",
    71: "Light snow", 73: "Snow", 75: "Heavy snow", 80: "Rain showers",
    81: "Rain showers", 82: "Heavy showers", 95: "Thunderstorms",
    96: "Thunderstorms with hail", 99: "Thunderstorms with hail",
  };
  return labels[code] || "Conditions not classified";
}

function boundedNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export async function lookupWeather({ location, date = null, days = 3 }, fetchImpl = fetch) {
  const geoUrl = new URL("https://geocoding-api.open-meteo.com/v1/search");
  geoUrl.search = new URLSearchParams({ name: location, count: "5", language: "en", format: "json" }).toString();
  const geocoding = await getJson(geoUrl, "geocoding-api.open-meteo.com", "Open-Meteo geocoding", fetchImpl);
  const matches = Array.isArray(geocoding.data?.results) ? geocoding.data.results.filter((place) =>
    typeof place.name === "string" && Number.isFinite(place.latitude) && Number.isFinite(place.longitude)
    && place.latitude >= -90 && place.latitude <= 90 && place.longitude >= -180 && place.longitude <= 180) : [];
  if (!matches.length) throw new IntegrationError("Open-Meteo could not match that location. Add a city, state, or country, then replan.", geocoding.attempts);

  const exact = matches.filter((place) => normalizePlaceName(place.name) === normalizePlaceName(location));
  if (exact.length > 1 || (!exact.length && matches.length > 1 && !location.includes(","))) {
    const choices = matches.slice(0, 3).map((place) => [place.name, place.admin1, place.country].filter(Boolean).join(", "));
    throw new IntegrationError(`Open-Meteo found several places: ${choices.join("; ")}. Add the state or country and replan.`, geocoding.attempts);
  }
  const place = (exact.length === 1 ? exact[0] : matches[0]);
  const placeLabel = [place.name, place.admin1, place.country].filter((part, index, all) => part && all.indexOf(part) === index).join(", ");

  const forecastUrl = new URL("https://api.open-meteo.com/v1/forecast");
  forecastUrl.search = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code",
    forecast_days: "7",
    timezone: "auto",
    temperature_unit: "celsius",
  }).toString();
  const forecast = await getJson(forecastUrl, "api.open-meteo.com", "Open-Meteo forecast", fetchImpl);
  const daily = forecast.data?.daily;
  if (!Array.isArray(daily?.time) || !Array.isArray(daily?.temperature_2m_min) || !Array.isArray(daily?.temperature_2m_max)) {
    throw new IntegrationError("Open-Meteo returned an incomplete forecast. Try again or choose a different date.", geocoding.attempts + forecast.attempts);
  }

  const rows = daily.time.map((forecastDate, index) => ({
    date: String(forecastDate),
    lowC: boundedNumber(daily.temperature_2m_min[index]),
    highC: boundedNumber(daily.temperature_2m_max[index]),
    precipitationChance: boundedNumber(daily.precipitation_probability_max?.[index]),
    condition: weatherDescription(daily.weather_code?.[index]),
  }));

  let selected = date ? rows.filter((row) => row.date === date) : rows.slice(0, Math.min(days, 3));
  let note = "Forecast conditions can change; check again near the event.";
  if (date && !selected.length) {
    selected = rows.slice(0, Math.min(days, 3));
    note = `The requested date is outside this 7-day forecast. Showing the next ${selected.length} available day(s) instead; use a nearer date for an event forecast.`;
  }

  return {
    kind: "weather",
    provider: "Open-Meteo",
    place: placeLabel,
    timezone: typeof forecast.data?.timezone === "string" ? forecast.data.timezone : (place.timezone || "local time unavailable"),
    requestedDate: date,
    forecast: selected,
    attempts: geocoding.attempts + forecast.attempts,
    note,
    attribution: "Weather forecast by Open-Meteo, CC BY 4.0",
    sourceUrls: ["https://open-meteo.com/en/docs/geocoding-api", "https://open-meteo.com/en/docs"],
  };
}
