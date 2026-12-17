/**
 * Pure helpers shared by the repère hooks: stable page/folder identity across scrolling,
 * live-block re-matching for real Chrome pages, initial anchor ratios and the reply cache.
 */
import type { ReperesReply } from "./repereProtocol";

const TRANSIENT_PARAMS = new Set(["t", "si", "pp", "feature", "fbclid", "gclid"]);
const LOCAL_PATH = /^(?:[a-z]:[\\/]|\\\\|\/|\.{1,2}[\\/]|~[\\/])/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
function isTransient(key: string): boolean {
  const k = key.toLowerCase();
  return TRANSIENT_PARAMS.has(k) || k.startsWith("utm_");
}

/**
 * Stable key for a page or folder: drops `#fragment`, and for web addresses drops transient
 * media/tracking params and sorts the rest. Local paths and folder labels stay as-is.
 */
export function placeKey(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (LOCAL_PATH.test(s)) return s;
  const hash = s.indexOf("#");
  const base = (hash >= 0 ? s.slice(0, hash) : s).trim();
  if (!base) return "";
  const scheme = SCHEME.test(base);
  if (!scheme && !/[./]/.test(base)) return base;
  try {
    const url = new URL(scheme ? base : `https://${base}`);
    const params = Array.from(url.searchParams.entries())
      .filter(([key]) => !isTransient(key))
      .sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : av > bv ? 1 : 0) : a < b ? -1 : 1));
    const query = new URLSearchParams(params).toString();
    const path = url.pathname.replace(/\/+$/, "") || "/";
    return `${url.host.toLowerCase()}${path}${query ? `?${query}` : ""}`;
  } catch {
    return base;
  }
}

const normalizeText = (raw: string | null | undefined): string => (raw ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Re-finds the live `[data-link-block]` matching the text captured when the repère was made,
 * even after real Chrome renumbered its blocks on scroll. Null once it leaves the viewport.
 */
export function matchLiveBlock(blocks: readonly Element[], anchorText: string | undefined): Element | null {
  const want = normalizeText(anchorText);
  if (!want) return null;
  const texts = blocks.map((el) => normalizeText(el.getAttribute("data-link-text")));
  for (let i = 0; i < blocks.length; i++) if (texts[i] === want) return blocks[i] ?? null;
  const trimmed = want.endsWith("…") ? want.slice(0, -1).trim() : want;
  const keys = trimmed !== want && trimmed.length >= 12 ? [want, trimmed] : want.length >= 12 ? [want] : [];
  if (!keys.length) return null;
  for (let i = 0; i < blocks.length; i++) {
    const raw = texts[i] ?? "";
    if (raw.length >= 12 && keys.some((k) => raw.includes(k) || k.includes(raw))) return blocks[i] ?? null;
  }
  return null;
}

/** Relative vertical place (0..1) of an element inside its window, for initial anchoring. */
export function anchorRatioOf(el: Element, win: Element): number | undefined {
  const w = win.getBoundingClientRect(), r = el.getBoundingClientRect();
  if (!(w.height > 0)) return undefined;
  return Math.max(0, Math.min(1, (r.top - w.top) / w.height));
}

const CACHE_MAX = 24, CACHE_TTL = 5 * 60 * 1000;
const cache = new Map<string, { readonly reply: ReperesReply; readonly at: number }>();

export function cachedReply(key: string): ReperesReply | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL) { cache.delete(key); return null; }
  return hit.reply;
}

export function rememberReply(key: string, reply: ReperesReply): void {
  cache.delete(key);
  if (cache.size >= CACHE_MAX) { const oldest = cache.keys().next().value; if (oldest !== undefined) cache.delete(oldest); }
  cache.set(key, { reply, at: Date.now() });
}
