/* Monid live fetch: real endpoint calls through the proxy, 15-minute cache, strict honest empty/error results. */
import { MonidClientError, fetchMonidStatus, runMonidEndpoint } from "./monidClient";
import { isDeicticMonidSubject, resolveMonidSubject, shortenMonidQuery } from "./monidContext";
import {
  buildMonidReviewProgram, buildMonidSignalProgram, buildMonidTrendProgram, MONID_META,
  extractMonidPlatform, type MonidToolId,
} from "./monidIntent";
import type { MonidTrendMomentum } from "./monidNormalize";
import {
  normalizeNewsSignal, normalizeShoppingReview, normalizeTikTokTrends, normalizeXTrends, normalizeYouTubeTrends,
} from "./monidNormalize";

export type MonidFetchResult =
  | { ok: true; code: string; cached: boolean }
  | { ok: false; reason: "unconfigured" | "auth" | "quota" | "error" | "empty"; message: string };

interface CacheEntry { readonly at: number; readonly code: string }
const TTL_MS = 15 * 60_000;
const cache = new Map<string, CacheEntry>();

export function clearMonidLiveCache(): void {
  cache.clear();
}

if (typeof window !== "undefined") window.addEventListener("forma:monid-status-changed", clearMonidLiveCache);

const cleanPrompt = (prompt: string): string => prompt.replace(/[|;~]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

async function call(provider: string, endpoint: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  const res = await runMonidEndpoint({ provider, endpoint, input }, signal);
  if (res.ok === false) throw new MonidClientError(typeof res.error === "string" ? res.error : "monid_error", 502);
  return res.output;
}

function topicQuery(prompt: string, extraContext?: string): string | null {
  const stripped = prompt
    .replace(/(?:sur|on|top|tendances?|buzz|hype|posts?)\s+x\b|\bx\s+(?:trends?|trending)\b/gi, " ")
    .replace(/\b(?:monid|c'?est|qu'?est|what'?s?|what|quoi|est|ce|qui|neuf|new|montre|moi|show|me|fais|trace|dessine|donne|avec|via|tiktok|youtube|yt|twitter|tendances?|trends?|trending|viral|buzz\w*|cartonne\w*|hype|top|tourne\w*|fait|parler|reseaux|sociaux|social|media|vidéos?|videos?|du|de|des|le|la|les|un|une|en|sur|on|the|a|an|pour|about|in|right|now|today|cette|semaine|week|moment|maintenant)\b/gi, " ")
    .replace(/[?!.,:;|~]/g, " ").replace(/\s+/g, " ").trim();
  if (stripped.length >= 2 && !isDeicticMonidSubject(stripped)) return stripped.slice(0, 60);
  const linked = resolveMonidSubject(prompt, "monid-trend", extraContext);
  return linked.length >= 2 ? linked.slice(0, 60) : null;
}

/** Renders the normalised 6-cell trend rows as-is so real volume/growth/curve/videos survive the builder. */
function trendProgram(data: MonidTrendMomentum, lang: "fr" | "en"): string {
  const entries = data.topics.filter((row) => row.split("|").length >= 6);
  if (entries.length === 0) return buildMonidTrendProgram(data, lang);
  const meta = MONID_META["monid-trend"], topic = data.topic.replace(/[\r\n]+/g, " ").slice(0, 80);
  const call = `MonidTrendPulse(${JSON.stringify(topic)}, ${JSON.stringify(data.platform)}, ${JSON.stringify(entries)}, ${JSON.stringify(data.sourceNote ?? "")}, ${meta.stateVar}, ${JSON.stringify(lang)})`;
  return [`root = Surface([${meta.stmtId}])`, `${meta.stateVar} = ""`, `${meta.stmtId} = ${call}`].join("\n");
}

async function trendCode(prompt: string, lang: "fr" | "en", signal?: AbortSignal, extraContext?: string): Promise<string | null> {
  const platform = extractMonidPlatform(prompt), specific = topicQuery(prompt, extraContext);
  if (platform === "TikTok") {
    if (specific) {
      try {
        const searched = await call("scrapecreators", "/tiktok/search-top", {
          queryParams: { query: specific, sort_by: "most-liked", region: lang === "fr" ? "FR" : "US", trim: true },
        }, signal);
        const data = normalizeTikTokTrends(searched, lang, specific);
        if (data) return trendProgram(data, lang);
      } catch (error) {
        if (signal?.aborted || (error instanceof MonidClientError && (error.status === 401 || error.status === 403 || error.status === 429))) throw error;
      }
    }
    const trending = await call("litescrape", "/tiktok/trending-feed", { queryParams: { count: 15 } }, signal);
    const data = normalizeTikTokTrends(trending, lang, specific ?? undefined);
    return data ? trendProgram(data, lang) : null;
  }
  const q = specific ?? (lang === "fr" ? "tendances" : "trending");
  const ytQuery = lang === "fr" && /^ia$/i.test(q) ? "intelligence artificielle" : q;
  if (platform === "YouTube") {
    try {
      const localized = await call("litescrape", "/youtube/search", {
        queryParams: { q: ytQuery, hl: lang, gl: lang === "fr" ? "FR" : "US", sort_by: "popularity", upload_date: "this_month" },
      }, signal);
      const data = normalizeYouTubeTrends(localized, lang, specific ?? undefined);
      if (data) return trendProgram(data, lang);
    } catch (error) {
      if (signal?.aborted || (error instanceof MonidClientError && (error.status === 401 || error.status === 403 || error.status === 429))) throw error;
    }
    const output = await call("sft", "/free/youtube/search", { query: ytQuery, limit: 10 }, signal);
    const data = normalizeYouTubeTrends(output, lang, specific ?? undefined);
    return data ? trendProgram(data, lang) : null;
  }
  const output = await call("sft", "/free/x/search", { query: q, limit: 10 }, signal);
  const data = normalizeXTrends(output, lang, specific ?? undefined);
  return data ? trendProgram(data, lang) : null;
}

async function runReviewQuery(query: string, lang: "fr" | "en", signal?: AbortSignal): Promise<string | null> {
  const shopping = await call("litescrape", "/google/shopping", {
    queryParams: { q: query, num: 15, hl: lang, gl: lang === "fr" ? "fr" : "us" },
  }, signal);
  const data = normalizeShoppingReview(shopping, query, lang);
  return data ? buildMonidReviewProgram(data, lang) : null;
}

async function reviewCode(prompt: string, lang: "fr" | "en", signal?: AbortSignal, extraContext?: string): Promise<string | null> {
  const query = cleanPrompt(resolveMonidSubject(prompt, "monid-review", extraContext));
  if (query.length < 2) return null;
  if (query === "Sony WH-1000XM5" && !/sony/i.test(`${prompt} ${extraContext ?? ""}`)) return null;
  const first = await runReviewQuery(query, lang, signal);
  if (first || signal?.aborted) return first;
  const shorter = shortenMonidQuery(query);
  return shorter ? runReviewQuery(shorter, lang, signal) : null;
}

async function runSignalQuery(query: string, lang: "fr" | "en", signal?: AbortSignal): Promise<string | null> {
  const output = await call("crawl4ai", "/google/news", {
    query, lang: lang === "fr" ? "fr-FR" : "en-US", country: lang === "fr" ? "FR" : "US", limit: 12,
  }, signal);
  const data = normalizeNewsSignal(output, query, lang);
  return data ? buildMonidSignalProgram(data, lang) : null;
}

async function signalCode(prompt: string, lang: "fr" | "en", signal?: AbortSignal, extraContext?: string): Promise<string | null> {
  const query = cleanPrompt(resolveMonidSubject(prompt, "monid-signal", extraContext)) || (lang === "fr" ? "IA" : "AI");
  const first = await runSignalQuery(query, lang, signal);
  if (first || signal?.aborted) return first;
  const shorter = shortenMonidQuery(query);
  return shorter ? runSignalQuery(shorter, lang, signal) : null;
}

async function loadProgram(toolId: MonidToolId, prompt: string, lang: "fr" | "en", signal?: AbortSignal, extraContext?: string): Promise<string | null> {
  if (toolId === "monid-trend") return trendCode(prompt, lang, signal, extraContext);
  if (toolId === "monid-review") return reviewCode(prompt, lang, signal, extraContext);
  return signalCode(prompt, lang, signal, extraContext);
}

const unconfigured = (lang: "fr" | "en"): MonidFetchResult => ({
  ok: false,
  reason: "unconfigured",
  message: lang === "fr" ? "Monid non activé" : "Monid not enabled",
});
const quota = (lang: "fr" | "en"): MonidFetchResult => ({
  ok: false, reason: "quota", message: lang === "fr" ? "Quota Monid atteint" : "Monid daily limit reached",
});
const unavailable = (lang: "fr" | "en"): MonidFetchResult => ({
  ok: false, reason: "error", message: lang === "fr" ? "Monid indisponible" : "Monid unavailable",
});

export async function fetchMonidToolProgram(
  toolId: MonidToolId, prompt: string, lang: "fr" | "en", signal?: AbortSignal, extraContext?: string,
): Promise<MonidFetchResult> {
  if (signal?.aborted) return unavailable(lang);
  const status = await fetchMonidStatus(signal, true);
  if (!status.ok) return unavailable(lang);
  if (!status.configured) return unconfigured(lang);
  const platform = toolId === "monid-trend" ? extractMonidPlatform(prompt) : "";
  const query = toolId === "monid-trend"
    ? (topicQuery(prompt, extraContext) ?? "__trending__")
    : (cleanPrompt(resolveMonidSubject(prompt, toolId, extraContext)) || "__empty__");
  const key = `${toolId}|${platform}|${query.toLowerCase()}|${lang}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return { ok: true, code: hit.code, cached: true };
  try {
    const code = await loadProgram(toolId, prompt, lang, signal, extraContext);
    if (!code) {
      return {
        ok: false, reason: "empty",
        message: lang === "fr" ? "Précise le nom du produit ou du sujet, puis réessaie." : "Specify the exact product or topic name, then retry.",
      };
    }
    if (!cache.has(key) && cache.size >= 64) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, { at: Date.now(), code });
    return { ok: true, code, cached: false };
  } catch (error) {
    if (signal?.aborted) return unavailable(lang);
    if (error instanceof MonidClientError && (error.status === 401 || error.status === 403 || error.code === "invalid_api_key")) {
      return { ok: false, reason: "auth", message: lang === "fr" ? "Clé API Monid refusée. Vérifie ou remplace ta clé." : "Monid API key rejected. Check or replace your key." };
    }
    if (error instanceof MonidClientError) {
      if (error.code === "monid_unconfigured") return unconfigured(lang);
      if (error.code === "monid_daily_limit" || error.code === "monid_quota") return quota(lang);
    }
    return unavailable(lang);
  }
}
