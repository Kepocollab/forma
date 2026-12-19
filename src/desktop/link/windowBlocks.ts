/**
 * A linked window, read the way a person reads it: block by block (a paragraph, a log line,
 * a price, a field, a file), each with an id the AI can point back to. Never read: password,
 * hidden, OTP, or payment fields, `[data-private]` content, hidden/offscreen text, or strings
 * matching credentials, keys, JWTs, or Bearer headers; those are redacted and counted, not sent.
 */
import {
  PRIVATE, isPrivateElement, neutralizeInlineDelimiters, redactJoinedSegments,
  redactSecrets, redactSecretsCount, stripIframeUrlSecrets, stripInvisibleChars,
} from "./windowPrivacy";

export { PRIVATE, redactSecrets } from "./windowPrivacy";
export { isPrivateElement, isPrivateLinkPath, neutralizeInlineDelimiters, normalizePlace } from "./windowPrivacy";

export interface WindowBlock {
  readonly id: string;
  readonly el: Element;
  readonly text: string;
  readonly private: boolean;
}
export interface WindowBlocks {
  readonly blocks: readonly WindowBlock[];
  /** `[b1] text` lines, ready for the AI. */
  readonly text: string;
  readonly masked: number;
  readonly truncated?: boolean;
}

const MAX_BLOCKS = 90, MAX_BLOCK_CHARS = 200, MAX_CHARS = 7000;
const OWN = "input, textarea, select, iframe, img[alt]";
const SKIP =
  "script, style, noscript, template, svg, [aria-hidden='true'], [hidden], [inert], dialog:not([open]), details:not([open]) > :not(summary), .wd-win-bar, .wd-ex-addr, .wd-ex-cmd, .wd-ch-toolbar, .wd-ch-tabstrip, .ft-bar";
const ZERO_CLIP_RE = /^rect\(\s*0(?:px)?[\s,]+(?:0(?:px)?[\s,]+){2}0(?:px)?\s*\)$/i;
const INSET_HIDE_RE = /inset\(\s*(?:5\d|[6-9]\d|\d{3,}(?:\.\d+)?)%/i;
const CIRCLE_HIDE_RE = /circle\(\s*0(?:px|%)?(?:\s|$|\))/i;
const CLIPPED_OVERFLOW_RE = /^(?:hidden|clip)$/;

function isZeroClip(cs: CSSStyleDeclaration): boolean {
  if (typeof cs.clip === "string" && ZERO_CLIP_RE.test(cs.clip.trim())) return true;
  if (typeof cs.clipPath === "string") {
    const cp = cs.clipPath.trim();
    if (INSET_HIDE_RE.test(cp) || CIRCLE_HIDE_RE.test(cp)) return true;
  }
  return false;
}

function isHiddenStyle(cs: CSSStyleDeclaration): boolean {
  if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return true;
  if (cs.opacity !== undefined && cs.opacity !== "" && Number(cs.opacity) <= 0.05) return true;
  return isZeroClip(cs);
}

function isTransparentColor(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (s === "transparent") return true;
  const rgba = /^rgba?\(([^)]+)\)$/.exec(s);
  if (!rgba) return false;
  const parts = rgba[1]!.split(/[,\s/]+/).filter(Boolean);
  if (parts.length < 4) return false;
  const alpha = parts[3]!.endsWith("%") ? parseFloat(parts[3]!) / 100 : parseFloat(parts[3]!);
  return Number.isFinite(alpha) && alpha <= 0.05;
}

function effectiveRect(el: Element, cs: CSSStyleDeclaration): DOMRect | null {
  const r = el.getBoundingClientRect();
  if (r.width >= 1 && r.height >= 1) return r;
  if (cs.display !== "contents") return null;
  if (typeof el.ownerDocument?.createRange === "function") {
    try {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(el);
      const rr = range.getBoundingClientRect();
      if (rr.width >= 1 && rr.height >= 1) return rr;
    } catch { /* fallback to parent */ }
  }
  return el.parentElement ? el.parentElement.getBoundingClientRect() : null;
}

function shown(el: Element, root?: Element): boolean {
  const cs = getComputedStyle(el);
  if (isHiddenStyle(cs)) return false;
  const r = effectiveRect(el, cs);
  if (!r || r.width < 1 || r.height < 1) return false;
  const fs = cs.fontSize ? parseFloat(cs.fontSize) : NaN;
  if (Number.isFinite(fs) && fs < 1) return false;
  if (typeof cs.color === "string" && cs.color && isTransparentColor(cs.color)) return false;
  const fillColor = typeof cs.getPropertyValue === "function" ? cs.getPropertyValue("-webkit-text-fill-color") : "";
  if (fillColor && isTransparentColor(fillColor)) return false;
  const indent = cs.textIndent ? parseFloat(cs.textIndent) : NaN;
  if (Number.isFinite(indent) && indent <= -500) return false;
  const vw = typeof window !== "undefined" ? window.innerWidth || 1440 : 1440;
  let hasHScroll = false;
  for (let p = el.parentElement; p; p = p.parentElement) {
    const pcs = getComputedStyle(p);
    if (isHiddenStyle(pcs)) return false;
    const ox = pcs.overflowX ?? pcs.overflow ?? "";
    const oy = pcs.overflowY ?? pcs.overflow ?? "";
    if (/^(?:auto|scroll)$/.test(ox)) hasHScroll = true;
    if (CLIPPED_OVERFLOW_RE.test(ox) || CLIPPED_OVERFLOW_RE.test(oy)) {
      const pr = p.getBoundingClientRect();
      if (CLIPPED_OVERFLOW_RE.test(ox) && (pr.width < 1 || r.right <= pr.left || r.left >= pr.right)) return false;
      if (CLIPPED_OVERFLOW_RE.test(oy) && (pr.height < 1 || r.bottom <= pr.top || r.top >= pr.bottom)) return false;
    }
    if (p === root) break;
  }
  if (!hasHScroll && (r.right < -200 || r.left > vw + 200)) return false;
  return true;
}

function escapeId(id: string): string {
  return typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(id) : id.replace(/["\\]/g, "\\$&");
}

function labelOf(field: Element, isPriv: boolean): string {
  const own = field.getAttribute("aria-label") || field.getAttribute("placeholder") || field.getAttribute("name");
  if (own) return redactSecrets(stripInvisibleChars(own).replace(/\s+/g, " ").trim()).slice(0, 60) || "champ";
  const id = field.getAttribute("id");
  const label = field.closest("label") ?? (id ? field.ownerDocument.querySelector(`label[for="${escapeId(id)}"]`) : null);
  const text = label?.textContent ? redactSecrets(stripInvisibleChars(label.textContent).replace(/\s+/g, " ").trim()) : "";
  if (text) return text.slice(0, 60);
  // Never fall back to a parent's firstChild inside a private container (prevents sibling leaks).
  if (isPriv || (field.parentElement && isPrivateElement(field.parentElement))) return "champ privé";
  const first = field.parentElement?.firstChild;
  if (first && first.nodeType === 3) {
    const clean = redactSecrets(stripInvisibleChars(first.textContent ?? "").replace(/\s+/g, " ").trim());
    if (clean) return clean.slice(0, 60);
  }
  return "champ";
}

/** The element a piece of text belongs to, as a reader would see it: its nearest non-inline box. */
function blockOf(node: Element, root: Element, cache: Map<Element, Element>): Element {
  const hit = cache.get(node);
  if (hit) return hit;
  const visited: Element[] = [];
  let el: Element = node;
  while (el !== root && el.parentElement && getComputedStyle(el).display === "inline") {
    visited.push(el);
    const next = cache.get(el.parentElement);
    if (next) { el = next; break; }
    el = el.parentElement;
  }
  for (const v of visited) cache.set(v, el);
  cache.set(node, el);
  return el;
}

function fieldText(f: Element): string {
  if (f.tagName === "IFRAME") {
    const src = stripIframeUrlSecrets(f.getAttribute("src") ?? "");
    return `Page web affichée : « ${f.getAttribute("title") || "sans titre"} » — ${src} (contenu non lisible)`;
  }
  if (f.tagName === "IMG") return `Image : ${f.getAttribute("alt")}`;
  const value = (f as HTMLInputElement).value?.trim() ?? "";
  if (f.matches('input[type="checkbox"], input[type="radio"]')) return `Case « ${labelOf(f, false)} » : ${(f as HTMLInputElement).checked ? "cochée" : "non cochée"}`;
  return value ? `Champ « ${labelOf(f, false)} » : ${value}` : `Champ « ${labelOf(f, false)} » (vide)`;
}

function viewportRect(root: Element, sample: Element[]): DOMRect {
  const first = sample[0];
  if (first) {
    for (let p = first.parentElement; p && p !== root.parentElement; p = p.parentElement) {
      const pcs = getComputedStyle(p);
      if (/(?:auto|scroll)/.test(pcs.overflowY ?? pcs.overflow ?? "") && p.scrollHeight > p.clientHeight + 1) {
        return p.getBoundingClientRect();
      }
      if (p === root) break;
    }
  }
  return root.getBoundingClientRect();
}

interface Candidate { readonly el: Element; readonly segments: readonly string[]; readonly private: boolean; readonly media?: boolean }

function finalizeBlocks(candidates: Candidate[], root: Element, baseMasked: number): WindowBlocks {
  let truncated = false;
  let picked = candidates;
  if (picked.length > MAX_BLOCKS) {
    truncated = true;
    const view = viewportRect(root, picked.map((c) => c.el));
    const dist = (el: Element) => {
      const r = el.getBoundingClientRect();
      const dy = r.bottom < view.top ? view.top - r.bottom : r.top > view.bottom ? r.top - view.bottom : 0;
      const dx = r.right < view.left ? view.left - r.right : r.left > view.right ? r.left - view.right : 0;
      return dy + dx;
    };
    const keep = new Set([...picked].sort((a, b) => dist(a.el) - dist(b.el)).slice(0, MAX_BLOCKS));
    picked = picked.filter((c) => keep.has(c));
  }
  const blocks: WindowBlock[] = [];
  let masked = baseMasked;
  let total = 0;
  for (const c of picked) {
    const red = c.segments.length > 1 ? redactJoinedSegments(c.segments) : redactSecretsCount(c.segments[0] ?? "");
    let text = neutralizeInlineDelimiters(red.text.replace(/\s+/g, " ").trim());
    if (c.media && text && !text.startsWith("[Visuel]")) text = `[Visuel] ${text}`;
    if (text.length > MAX_BLOCK_CHARS) text = `${text.slice(0, MAX_BLOCK_CHARS - 1)}…`;
    if (!text) continue;
    const id = `b${blocks.length + 1}`;
    const lineLen = id.length + 3 + text.length + (blocks.length > 0 ? 1 : 0);
    if (total + lineLen > MAX_CHARS) { truncated = true; break; }
    masked += red.count;
    total += lineLen;
    blocks.push({ id, el: c.el, text, private: c.private });
  }
  return {
    blocks, masked, ...(truncated ? { truncated: true } : {}),
    text: blocks.map((b) => `[${b.id}] ${b.text}`).join("\n"),
  };
}

/** Real Chrome pages expose visible semantic blocks as `[data-link-block]` spans over the frame. */
function collectLiveBlocks(root: Element, isShown: (el: Element) => boolean): WindowBlocks {
  const candidates: Candidate[] = [];
  let baseMasked = 0;
  for (const el of Array.from(root.querySelectorAll("[data-link-block]"))) {
    const raw = stripInvisibleChars(el.getAttribute("data-link-text") ?? "").replace(/\s+/g, " ").trim();
    if (!raw || !isShown(el)) continue;
    if (isPrivateElement(el)) { baseMasked += 1; continue; }
    candidates.push({ el, segments: [raw], private: false, media: el.getAttribute("data-link-kind") === "media" });
  }
  return finalizeBlocks(candidates, root, baseMasked);
}

export function collectBlocks(root: Element, isShown?: (el: Element) => boolean): WindowBlocks {
  const visible = isShown ?? ((el: Element) => shown(el, root));
  const live = collectLiveBlocks(root, visible);
  if (live.blocks.length) return live;
  const cache = new Map<Element, Element>();
  const order: Element[] = [];
  const texts = new Map<Element, string[]>();
  const priv = new Set<Element>();
  const add = (el: Element, text: string) => {
    if (!texts.has(el)) { texts.set(el, []); order.push(el); }
    texts.get(el)?.push(text);
  };
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      if (n.nodeType !== 1) return NodeFilter.FILTER_ACCEPT;
      const el = n as Element;
      if (el.matches(SKIP) || isHiddenStyle(getComputedStyle(el))) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let baseMasked = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === 3) {
      const parent = n.parentElement;
      if (!parent || parent.closest(PRIVATE) || parent.closest("select") || !visible(parent)) continue;
      const t = stripInvisibleChars(n.textContent ?? "").replace(/\s+/g, " ").trim();
      if (!t) continue;
      add(blockOf(parent, root, cache), t);
    } else {
      const el = n as Element;
      if (!el.matches(OWN) || !visible(el)) continue;
      if (isPrivateElement(el)) {
        baseMasked += 1;
        priv.add(el);
        add(el, `[champ privé : ${labelOf(el, true)}]`);
        continue;
      }
      if (el.tagName === "IMG" && !el.getAttribute("alt")?.trim()) continue;
      add(el, fieldText(el));
    }
  }
  const candidates: Candidate[] = order.map((el) => ({ el, segments: texts.get(el) ?? [], private: priv.has(el) }));
  return finalizeBlocks(candidates, root, baseMasked);
}

/** Brings a place into view inside its own window containers only, respecting reduced motion. */
export function reveal(el: Element, root: Element): void {
  const reduced = typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  const behavior: ScrollBehavior = reduced ? "auto" : "smooth";
  for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
    if (!/(auto|scroll)/.test(getComputedStyle(p).overflowY) || p.scrollHeight <= p.clientHeight + 1) continue;
    const r = el.getBoundingClientRect(), box = p.getBoundingClientRect(), pad = 28;
    if (r.top < box.top + pad) p.scrollBy({ top: r.top - box.top - pad, behavior });
    else if (r.bottom > box.bottom - pad) p.scrollBy({ top: Math.min(r.top - box.top - pad, r.bottom - box.bottom + pad), behavior });
  }
}
