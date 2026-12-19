/** Public web photo search for MediaBoard — Wikimedia Commons only, no API key, no user data. */
import { isNativeWebview } from "@/utils/nativeFetch";
export const WEB_IMAGE_HOST = "https://upload.wikimedia.org/";
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const COMMONS_FILE_PAGE = "https://commons.wikimedia.org/wiki/";
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const CACHE_MAX = 48;
const MAX_QUERY = 120;
export interface WebImageResult { id: string; title: string; thumbUrl: string; url: string; sourceUrl: string; credit: string; license: string; width: number; height: number }
const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };
export function plainText(value: unknown, max = 120): string {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e] ?? " ").replace(/\s+/g, " ").trim().slice(0, max);
}
export function cleanQuery(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\bhttps?:\/\/\S+/gi, " ").replace(/\S+@\S+\.\S+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY);
}
export function isAllowedWebImageUrl(url: string): boolean {
  if (typeof url !== "string" || url.length < 32 || url.length > 2048) return false;
  if (!url.startsWith(WEB_IMAGE_HOST) || /[\s\\<>"']/.test(url)) return false;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return false; }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return false;
  return parsed.hostname === "upload.wikimedia.org" && parsed.pathname.startsWith("/wikipedia/") && /\.(?:jpe?g|png|webp)$/i.test(parsed.pathname);
}
/** Normalize new/legacy Wikimedia thumbnail hosts to the single allowlisted upload host, without tracking query. */
function cleanUploadUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    const parsed = new URL(value.trim().replace(/^https:\/\/thumb\.wikimedia\.org\//i, WEB_IMAGE_HOST));
    return isAllowedWebImageUrl(`${parsed.origin}${parsed.pathname}`) ? `${parsed.origin}${parsed.pathname}` : "";
  } catch { return ""; }
}
export function commonsSearchUrl(query: string, limit: number, origin: boolean): string {
  const params = new URLSearchParams({
    action: "query", format: "json", generator: "search", gsrnamespace: "6", gsrsearch: `${cleanQuery(query)} filetype:bitmap`,
    gsrlimit: String(Math.min(8, Math.max(1, Math.round(limit))) * 2), prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: "960",
  });
  if (origin) params.set("origin", "*");
  return `${COMMONS_API}?${params.toString()}`;
}

type Row = Record<string, unknown>;
function toResult(row: Row, thumbUrl: string): WebImageResult {
  return { id: plainText(row.id, 40) || thumbUrl.slice(-32), title: plainText(row.title, 90) || "Wikimedia photo", thumbUrl,
    url: cleanUploadUrl(row.url) || thumbUrl,
    sourceUrl: typeof row.sourceUrl === "string" && row.sourceUrl.startsWith(COMMONS_FILE_PAGE) ? row.sourceUrl : "",
    credit: plainText(row.credit, 90), license: plainText(row.license, 40), width: Math.round(Number(row.width)) || 0, height: Math.round(Number(row.height)) || 0 };
}
export function parseCommonsImageSearch(payload: unknown, limit: number): WebImageResult[] {
  const pages = (payload as { query?: { pages?: Record<string, unknown> } } | null)?.query?.pages;
  if (!pages || typeof pages !== "object") return [];
  const max = Math.min(8, Math.max(1, Math.round(limit))), out: WebImageResult[] = [], seen = new Set<string>();
  for (const value of Object.values(pages)) {
    if (out.length >= max) break;
    if (!value || typeof value !== "object") continue;
    const page = value as Row, infoRaw = Array.isArray(page.imageinfo) ? page.imageinfo[0] : null;
    if (!infoRaw || typeof infoRaw !== "object") continue;
    const info = infoRaw as Row;
    const mime = typeof info.mime === "string" ? info.mime.toLowerCase() : "";
    const width = Math.round(Number(info.width)), height = Math.round(Number(info.height));
    if (!ALLOWED_MIME.has(mime) || !Number.isFinite(width) || !Number.isFinite(height) || width < 320 || height < 220) continue;
    const original = cleanUploadUrl(info.url);
    const thumbRaw = typeof info.thumburl === "string" ? info.thumburl : "";
    const thumbUrl = cleanUploadUrl(thumbRaw) || original;
    if (!thumbUrl || seen.has(thumbUrl)) continue;
    seen.add(thumbUrl);
    const meta = (info.extmetadata ?? {}) as Record<string, { value?: unknown } | undefined>;
    const pageUrl = typeof info.descriptionurl === "string" ? info.descriptionurl : "";
    const title = typeof page.title === "string" ? page.title : "";
    out.push(toResult({ id: typeof page.pageid === "number" ? `commons-${page.pageid}` : "",
      title: plainText(meta.ObjectName?.value, 90) || plainText(title, 90).replace(/^File:/u, ""),
      url: original || thumbUrl, credit: meta.Artist?.value, license: meta.LicenseShortName?.value,
      sourceUrl: pageUrl || `${COMMONS_FILE_PAGE}${encodeURIComponent(title)}`, width, height }, thumbUrl));
  }
  return out;
}

export function sanitizeWebImages(raw: unknown, limit: number): WebImageResult[] {
  if (!Array.isArray(raw)) return [];
  const max = Math.min(8, Math.max(1, Math.round(limit))), out: WebImageResult[] = [], seen = new Set<string>();
  for (const value of raw) {
    if (out.length >= max || !value || typeof value !== "object") continue;
    const row = value as Row;
    const thumbUrl = cleanUploadUrl(row.thumbUrl);
    if (!thumbUrl || seen.has(thumbUrl)) continue;
    seen.add(thumbUrl);
    out.push(toResult(row, thumbUrl));
  }
  return out;
}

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
