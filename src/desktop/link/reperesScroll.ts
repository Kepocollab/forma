/**
 * Pure helpers shared by the repère hooks: stable page/folder identity across scrolling,
 * live-block re-matching for real Chrome pages (stripping `[Visuel]` prefixes, avoiding
 * duplicate-label collapse and greedy stealing), and initial anchor ratios.
 */
const ALWAYS_TRANSIENT = new Set([
  "si", "pp", "feature", "fbclid", "gclid", "igshid", "yclid", "msclkid",
  "mc_cid", "mc_eid", "ref", "ref_src", "srsltid", "_ga", "_gl",
]);
const VIDEO_HOSTS = /(?:^|\.)(?:youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|dailymotion\.com)$/i;
const LOCAL_PATH = /^(?:[a-z]:[\\/]|\\\\|\/|\.{1,2}[\\/]|~[\\/])/i;
const BREADCRUMB = /\s\/\s/;
const SCHEME = /^([a-z][a-z0-9+.-]*):\/\//i;
const LOOKS_LIKE_HOST = /^(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|(?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d{1,5})?(?:[/?#]|$)/i;
const VISUAL_PREFIX = /^\[visuel\]\s+/i;
const HASH_ROUTE = /^#!?\//;

function isTransient(key: string, host: string): boolean {
  const k = key.toLowerCase();
  return ALWAYS_TRANSIENT.has(k) || k.startsWith("utm_") || (k === "t" && VIDEO_HOSTS.test(host));
}

/**
 * Stable key for a page or folder: preserves local paths, Explorer breadcrumbs (including `.`,
 * `/`, and `#`), non-http schemes (`chrome://`, `file://`), and SPA hash routes (`#/`, `#!/`).
 * For web addresses, strips plain `#fragments`, drops tracking params (and `?t=` on video hosts),
 * lowercases the host, sorts remaining query params, and trims trailing slashes.
 */
export function placeKey(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (LOCAL_PATH.test(s) || BREADCRUMB.test(s)) return s;
  const schemeMatch = SCHEME.exec(s);
  const scheme = schemeMatch ? schemeMatch[1]!.toLowerCase() : "";
  if (!scheme && (/\s/.test(s) || !LOOKS_LIKE_HOST.test(s))) return s;
  try {
    const url = new URL(scheme ? s : `https://${s}`);
    const host = url.host.toLowerCase();
    const keepHash = HASH_ROUTE.test(url.hash) ? url.hash : "";
    const params = Array.from(url.searchParams.entries())
      .filter(([key]) => !isTransient(key, host))
      .sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : av > bv ? 1 : 0) : a < b ? -1 : 1));
    const query = new URLSearchParams(params).toString();
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const prefix = scheme && scheme !== "http" && scheme !== "https" ? `${scheme}://` : "";
    return `${prefix}${host}${path}${query ? `?${query}` : ""}${keepHash}`;
  } catch {
    return s;
  }
}

const normalizeText = (raw: string | null | undefined): string => (raw ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const stripEllipsis = (raw: string): string => (raw.endsWith("…") ? raw.slice(0, -1).trim() : raw);

function parseAnchor(raw: string | undefined): { text: string; base: string; isMedia: boolean } | null {
  const norm = normalizeText(raw);
  if (!norm) return null;
  const isMedia = VISUAL_PREFIX.test(norm);
  const text = isMedia ? norm.replace(VISUAL_PREFIX, "").trim() : norm;
  if (!text) return null;
  return { text, base: stripEllipsis(text), isMedia };
}

export interface MatchLiveOptions {
  readonly used?: ReadonlySet<Element>;
  readonly hintX?: number;
  readonly hintY?: number;
  readonly winRect?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly wheelDy?: number;
  readonly kind?: string;
}

export interface LiveMatchQuery {
  readonly anchorText?: string;
  readonly hintX?: number;
  readonly hintY?: number;
  readonly kind?: string;
  readonly stale?: boolean;
}

function kindScore(el: Element, wantMedia: boolean, wantKind?: string): number {
  const elKind = el.getAttribute("data-link-kind");
  if (!elKind) return 0;
  if (wantMedia) return elKind === "media" ? 0 : 2;
  if (wantKind) return elKind === wantKind ? 0 : 1;
  return elKind === "media" ? 1 : 0;
}

function spatialDist(el: Element, opts?: MatchLiveOptions): number {
  if (!opts?.winRect || !(opts.winRect.w > 0) || !(opts.winRect.h > 0)) return 0;
  if (opts.hintX === undefined && opts.hintY === undefined) return 0;
  if (typeof el.getBoundingClientRect !== "function") return 0;
  const r = el.getBoundingClientRect();
  const dy = opts.wheelDy ?? 0;
  const rx = (r.left - opts.winRect.x) / opts.winRect.w;
  const ry = (r.top - dy - opts.winRect.y) / opts.winRect.h;
  const hx = opts.hintX ?? 0.5, hy = opts.hintY ?? 0.5;
  return Math.hypot((rx - hx) * 1.4, (ry - hy) * 0.8);
}

function pickBestCandidate(
  candidates: readonly Element[],
  opts: MatchLiveOptions | undefined,
  wantLen: number,
  wantMedia: boolean,
  fuzzy: boolean,
): Element | null {
  if (!candidates.length) return null;
  const used = opts?.used;
  const fresh = used ? candidates.filter((el) => !used.has(el)) : candidates;
  if (used && fresh.length === 0) return null;
  const pool = fresh.filter((el) => kindScore(el, wantMedia, opts?.kind) < 2);
  if (!pool.length) return null;
  if (pool.length === 1 && !opts?.winRect) return pool[0] ?? null;
  let best = pool[0]!, bestKind = Infinity, bestLen = Infinity, bestDist = Infinity;
  for (const el of pool) {
    const ks = kindScore(el, wantMedia, opts?.kind);
    const elLen = stripEllipsis(normalizeText(el.getAttribute("data-link-text"))).length;
    const lenPen = fuzzy ? Math.abs(elLen - wantLen) / Math.max(elLen, wantLen, 1) : 0;
    const dist = spatialDist(el, opts);
    if (ks < bestKind || (ks === bestKind && (dist < bestDist - 1e-4 || (Math.abs(dist - bestDist) <= 1e-4 && lenPen < bestLen)))) {
      best = el; bestKind = ks; bestLen = lenPen; bestDist = dist;
    }
  }
  return best;
}

/**
 * Re-finds the live `[data-link-block]` matching the text captured when the repère was made,
 * even after real Chrome renumbered its blocks on scroll. Strips `[Visuel] ` prefixes, never
 * reuses an already-claimed element, and prefers matching kind + spatial proximity.
 */
export function matchLiveBlock(blocks: readonly Element[], anchorText: string | undefined, opts?: MatchLiveOptions): Element | null {
  const parsed = parseAnchor(anchorText);
  if (!parsed) return null;
  const texts = blocks.map((el) => normalizeText(el.getAttribute("data-link-text")));
  const exact: Element[] = [];
  for (let i = 0; i < blocks.length; i++) if (texts[i] === parsed.text && blocks[i]) exact.push(blocks[i]!);
  if (exact.length) return pickBestCandidate(exact, opts, parsed.text.length, parsed.isMedia, false);
  const keys = parsed.base !== parsed.text && parsed.base.length >= 12 ? [parsed.text, parsed.base] : parsed.text.length >= 12 ? [parsed.text] : [];
  if (!keys.length) return null;
  const fuzzy: Element[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const raw = texts[i] ?? "", rawBase = stripEllipsis(raw);
    if (rawBase.length >= 12 && keys.some((k) => raw.includes(k) || k.includes(raw) || rawBase.includes(k) || k.includes(rawBase)) && blocks[i]) fuzzy.push(blocks[i]!);
  }
  return pickBestCandidate(fuzzy, opts, parsed.base.length, parsed.isMedia, true);
}

/**
 * Assigns live blocks to a batch of marks without greedy order-dependent stealing: non-stale
 * marks run before stale ones, exact matches globally beat fuzzy matches, and pairs are chosen
 * in ascending `(kindPenalty, distance, lengthPenalty)` order.
 */
export function matchLiveBlocksBatch(
  blocks: readonly Element[],
  queries: readonly (LiveMatchQuery | null)[],
  winRect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  wheelDy = 0,
): (Element | null)[] {
  const out: (Element | null)[] = new Array<Element | null>(queries.length).fill(null);
  const used = new Set<Element>();
  const texts = blocks.map((el) => {
    const norm = normalizeText(el.getAttribute("data-link-text"));
    return { norm, base: stripEllipsis(norm) };
  });
  const assignPass = (staleOnly: boolean, fuzzy: boolean) => {
    interface Edge { qi: number; el: Element; k: number; d: number; lp: number }
    const edges: Edge[] = [];
    for (let qi = 0; qi < queries.length; qi++) {
      const q = queries[qi];
      if (!q || out[qi] || Boolean(q.stale) !== staleOnly) continue;
      const parsed = parseAnchor(q.anchorText);
      if (!parsed) continue;
      const keys = fuzzy ? (parsed.base !== parsed.text && parsed.base.length >= 12 ? [parsed.text, parsed.base] : parsed.text.length >= 12 ? [parsed.text] : []) : [];
      if (fuzzy && !keys.length) continue;
      const opts: MatchLiveOptions = { used, hintX: q.hintX, hintY: q.hintY, winRect, wheelDy, kind: q.kind };
      for (let bi = 0; bi < blocks.length; bi++) {
        const el = blocks[bi]!;
        if (used.has(el)) continue;
        const { norm, base } = texts[bi]!;
        const hit = fuzzy
          ? base.length >= 12 && keys.some((k) => norm.includes(k) || k.includes(norm) || base.includes(k) || k.includes(base))
          : norm === parsed.text;
        if (!hit) continue;
        const k = kindScore(el, parsed.isMedia, q.kind);
        if (k >= 2) continue;
        const lp = fuzzy ? Math.abs(base.length - parsed.base.length) / Math.max(base.length, parsed.base.length, 1) : 0;
        edges.push({ qi, el, k, d: spatialDist(el, opts), lp });
      }
    }
    edges.sort((a, b) => a.k - b.k || a.d - b.d || a.lp - b.lp || a.qi - b.qi);
    for (const e of edges) {
      if (out[e.qi] || used.has(e.el)) continue;
      out[e.qi] = e.el;
      used.add(e.el);
    }
  };
  assignPass(false, false);
  assignPass(false, true);
  assignPass(true, false);
  assignPass(true, true);
  return out;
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
