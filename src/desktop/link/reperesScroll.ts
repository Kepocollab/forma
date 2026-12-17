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

export interface MatchLiveOptions {
  readonly used?: ReadonlySet<Element>;
  readonly hintX?: number;
  readonly hintY?: number;
  readonly winRect?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

function pickBestCandidate(candidates: readonly Element[], opts?: MatchLiveOptions): Element | null {
  if (!candidates.length) return null;
  const used = opts?.used;
  const fresh = used ? candidates.filter((el) => !used.has(el)) : candidates;
  const pool = fresh.length ? fresh : candidates;
  if (pool.length === 1 || !opts?.winRect || !(opts.winRect.w > 0) || !(opts.winRect.h > 0) || (opts.hintX === undefined && opts.hintY === undefined)) {
    return pool[0] ?? null;
  }
  const { x: wx, y: wy, w: ww, h: wh } = opts.winRect;
  const hx = opts.hintX ?? 0.5, hy = opts.hintY ?? 0.5;
  let best = pool[0]!, bestDist = Infinity;
  for (const el of pool) {
    if (typeof el.getBoundingClientRect !== "function") continue;
    const r = el.getBoundingClientRect();
    const rx = (r.left - wx) / ww, ry = (r.top - wy) / wh;
    const d = Math.hypot(rx - hx, ry - hy);
    if (d < bestDist) { bestDist = d; best = el; }
  }
  return best;
}

/**
 * Re-finds the live `[data-link-block]` matching the text captured when the repère was made,
 * even after real Chrome renumbered its blocks on scroll. Uses spatial proximity and an
 * already-claimed set so duplicate-label visuals never collapse onto the first match.
 */
export function matchLiveBlock(blocks: readonly Element[], anchorText: string | undefined, opts?: MatchLiveOptions): Element | null {
  const want = normalizeText(anchorText);
  if (!want) return null;
  const texts = blocks.map((el) => normalizeText(el.getAttribute("data-link-text")));
  const exact: Element[] = [];
  for (let i = 0; i < blocks.length; i++) if (texts[i] === want && blocks[i]) exact.push(blocks[i]!);
  if (exact.length) return pickBestCandidate(exact, opts);
  const trimmed = want.endsWith("…") ? want.slice(0, -1).trim() : want;
  const keys = trimmed !== want && trimmed.length >= 12 ? [want, trimmed] : want.length >= 12 ? [want] : [];
  if (!keys.length) return null;
  const fuzzy: Element[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const raw = texts[i] ?? "";
    if (raw.length >= 12 && keys.some((k) => raw.includes(k) || k.includes(raw)) && blocks[i]) fuzzy.push(blocks[i]!);
  }
  return pickBestCandidate(fuzzy, opts);
}

/** Relative horizontal/vertical place (0..1) of an element inside its window, for disambiguation. */
export function anchorRatioXOf(el: Element, win: Element): number | undefined {
  const w = win.getBoundingClientRect(), r = el.getBoundingClientRect();
  if (!(w.width > 0)) return undefined;
  return Math.max(0, Math.min(1, (r.left - w.left) / w.width));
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
