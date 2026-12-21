/** Public web photo search for MediaBoard — Wikimedia Commons only, no API key, no user data. */
import { isNativeWebview } from "@/utils/nativeFetch";
import {
  cleanQuery, commonsSearchUrl, isAllowedWebImageUrl, parseCommonsImageSearch,
  plainText, sanitizeWebImages, WEB_IMAGE_HOST, type WebImageResult,
} from "./webImageSearchPure";

export {
  cleanQuery, commonsSearchUrl, isAllowedWebImageUrl, parseCommonsImageSearch,
  plainText, sanitizeWebImages, WEB_IMAGE_HOST, type WebImageResult,
};

const CACHE_MAX = 48;

const cache = new Map<string, Promise<WebImageResult[]>>();
const isAbort = (error: unknown): boolean => error instanceof Error && error.name === "AbortError";
function remember(key: string, request: Promise<WebImageResult[]>): void {
  cache.set(key, request);
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

async function fromApi(query: string, limit: number, signal?: AbortSignal): Promise<WebImageResult[] | null> {
  try {
    const response = await fetch(`/api/images?q=${encodeURIComponent(query)}&limit=${limit}`, { signal, headers: { Accept: "application/json" } });
    if (!response.ok || !(response.headers.get("content-type") ?? "").includes("application/json")) return null;
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object" || (payload as { ok?: unknown }).ok !== true) return null;
    const items = (payload as { items?: unknown }).items;
    return Array.isArray(items) ? sanitizeWebImages(items, limit) : null;
  } catch (error) {
    if (isAbort(error)) throw error;
    return null;
  }
}

async function fromCommons(query: string, limit: number, signal?: AbortSignal): Promise<WebImageResult[]> {
  try {
    const response = await fetch(commonsSearchUrl(query, limit, true), { signal, headers: { Accept: "application/json" } });
    return response.ok ? parseCommonsImageSearch(await response.json(), limit) : [];
  } catch (error) {
    if (isAbort(error)) throw error;
    return [];
  }
}

function shouldSkipImagesApi(): boolean {
  if (isNativeWebview()) return true;
  return typeof location !== "undefined" && location.port === "4319"
    && (location.hostname === "127.0.0.1" || location.hostname === "localhost" || location.hostname === "[::1]");
}

/** Verified photos for one short query. LRU-cached; `/api/images` first, CORS Commons fallback. */
export function searchWebImages(query: string, limit = 4, signal?: AbortSignal): Promise<WebImageResult[]> {
  const q = cleanQuery(query);
  if (q.length < 2) return Promise.resolve([]);
  const size = Math.min(8, Math.max(1, Math.round(limit)));
  if (signal?.aborted) return Promise.reject(new DOMException("Image search cancelled", "AbortError"));
  const key = `${q.toLowerCase()}|${size}`;
  const cached = cache.get(key);
  if (cached) { cache.delete(key); cache.set(key, cached); return cached; }
  const request = (async () => (shouldSkipImagesApi() ? null : await fromApi(q, size, signal)) ?? fromCommons(q, size, signal))()
    .catch((error: unknown) => { cache.delete(key); throw error; });
  if (!signal) remember(key, request);
  else request.then((items) => { if (!signal.aborted) remember(key, Promise.resolve(items)); }, () => undefined);
  return request;
}
