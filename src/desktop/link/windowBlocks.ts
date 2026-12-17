/**
 * A linked window, read the way a person reads it: block by block (a paragraph, a log line,
 * a price, a field, a file), each with an id the AI can point back to. This is what lets a
 * repère land on the exact place it talks about, in any window, present or future.
 * Never read: password and payment fields, anything marked `data-private`, and strings that
 * look like keys or tokens; those are counted, not sent.
 */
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
}

const MAX_BLOCKS = 90, MAX_BLOCK_CHARS = 200, MAX_CHARS = 7000;
export const PRIVATE = 'input[type="password"], [data-private], [autocomplete="current-password"], [autocomplete="new-password"], [autocomplete^="cc-"]';
const SECRET = /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{12,}|\bBearer\s+[A-Za-z0-9._~+\/-]{16,}\b|\bgh[pousr]_[A-Za-z0-9]{20,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abpr]-[A-Za-z0-9-]{10,}|\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|\b[A-Fa-f0-9]{40,}\b|\bmonid_(?:live|test)_[A-Za-z0-9_-]{12,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/gi;
const OWN = "input, textarea, select, iframe, img[alt]";
const SKIP = "script, style, noscript, template, svg, [aria-hidden='true'], [hidden], .wd-win-bar, .wd-ex-addr, .wd-ex-cmd, .wd-ch-toolbar, .wd-ch-tabstrip, .ft-bar";

/** Redacts credential-shaped strings (keys, tokens, Bearer headers) from text sent to the AI. */
export function redactSecrets(text: string): string { return text.replace(SECRET, "[secret masqué]"); }

function shown(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && Number(cs.opacity) > 0.05;
}

function labelOf(field: Element): string {
  const own = field.getAttribute("aria-label") || field.getAttribute("placeholder") || field.getAttribute("name");
  if (own) return own;
  const id = field.getAttribute("id");
  const label = field.closest("label") ?? (id ? field.ownerDocument.querySelector(`label[for="${CSS.escape(id)}"]`) : null);
  const text = label?.textContent?.replace(/\s+/g, " ").trim();
  if (text) return text;
  // A field drawn without a <label>: its caption is usually the text just before it.
  return field.parentElement?.firstChild?.textContent?.trim() || "champ";
}

/** The element a piece of text belongs to, as a reader would see it: its nearest block box. */
function blockOf(node: Element, root: Element, cache: Map<Element, Element>): Element {
  const hit = cache.get(node);
  if (hit) return hit;
  let el: Element = node;
  while (el !== root && el.parentElement && getComputedStyle(el).display.startsWith("inline")) el = el.parentElement;
  cache.set(node, el);
  return el;
}

function fieldText(f: Element): string {
  if (f.tagName === "IFRAME") return `Page web affichée : « ${f.getAttribute("title") || "sans titre"} » — ${f.getAttribute("src") ?? ""} (contenu non lisible)`;
  if (f.tagName === "IMG") return `Image : ${f.getAttribute("alt")}`;
  const value = (f as HTMLInputElement).value?.trim() ?? "";
  if (f.matches('input[type="checkbox"], input[type="radio"]')) return `Case « ${labelOf(f)} » : ${(f as HTMLInputElement).checked ? "cochée" : "non cochée"}`;
  return value ? `Champ « ${labelOf(f)} » : ${value}` : `Champ « ${labelOf(f)} » (vide)`;
}

/**
 * Real Chrome pages expose their visible semantic blocks as `[data-link-block]` spans layered
 * over the streamed frame: each span is the exact pixel anchor a repère should land on.
 */
function collectLiveBlocks(root: Element, isShown: (el: Element) => boolean): WindowBlocks {
  const blocks: WindowBlock[] = [];
  let masked = 0;
  for (const el of Array.from(root.querySelectorAll("[data-link-block]"))) {
    const raw = el.getAttribute("data-link-text")?.replace(/\s+/g, " ").trim() ?? "";
    if (!raw || !isShown(el)) continue;
    if (el.matches(PRIVATE) || el.closest(PRIVATE)) { masked += 1; continue; }
    let text = raw.replace(SECRET, () => { masked += 1; return "[secret masqué]"; });
    if (el.getAttribute("data-link-kind") === "media" && !text.startsWith("[Visuel]")) text = `[Visuel] ${text}`;
    if (text.length > MAX_BLOCK_CHARS) text = `${text.slice(0, MAX_BLOCK_CHARS - 1)}…`;
    if (!text) continue;
    blocks.push({ id: `b${blocks.length + 1}`, el, text, private: false });
    if (blocks.length >= MAX_BLOCKS) break;
  }
  return { blocks, masked, text: blocks.map((b) => `[${b.id}] ${b.text}`).join("\n") };
}

export function collectBlocks(root: Element, isShown: (el: Element) => boolean = shown): WindowBlocks {
  const live = collectLiveBlocks(root, isShown);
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
    acceptNode: (n) => (n.nodeType === 1 && (n as Element).matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let masked = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === 3) {
      const t = n.textContent?.replace(/\s+/g, " ").trim();
      const parent = n.parentElement;
      if (!t || !parent || parent.closest(PRIVATE) || !isShown(parent)) continue;
      add(blockOf(parent, root, cache), t);
    } else {
      const el = n as Element;
      if (!el.matches(OWN) || !isShown(el)) continue;
      if (el.matches(PRIVATE) || el.closest(PRIVATE)) { masked += 1; priv.add(el); add(el, `[champ privé : ${labelOf(el)}]`); continue; }
      if (el.tagName === "IMG" && !el.getAttribute("alt")?.trim()) continue;
      add(el, fieldText(el));
    }
  }
  let picked = order;
  if (picked.length > MAX_BLOCKS) {
    // Too much to send: keep what is on screen first, then what is closest to it.
    const view = root.getBoundingClientRect();
    const dist = (el: Element) => { const r = el.getBoundingClientRect(); return r.bottom < view.top ? view.top - r.bottom : r.top > view.bottom ? r.top - view.bottom : 0; };
    const keep = new Set([...order].sort((a, b) => dist(a) - dist(b)).slice(0, MAX_BLOCKS));
    picked = order.filter((el) => keep.has(el));
  }
  const blocks: WindowBlock[] = [];
  let total = 0;
  for (const el of picked) {
    let text = (texts.get(el) ?? []).join(" ").replace(/\s+/g, " ").trim();
    text = text.replace(SECRET, () => { masked += 1; return "[secret masqué]"; });
    if (text.length > MAX_BLOCK_CHARS) text = `${text.slice(0, MAX_BLOCK_CHARS - 1)}…`;
    if (!text || total + text.length > MAX_CHARS) continue;
    total += text.length;
    blocks.push({ id: `b${blocks.length + 1}`, el, text, private: priv.has(el) });
  }
  return { blocks, masked, text: blocks.map((b) => `[${b.id}] ${b.text}`).join("\n") };
}

/** Brings a place into view inside its own window only (never scrolls the desktop around it). */
export function reveal(el: Element, root: Element): void {
  for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
    if (!/(auto|scroll)/.test(getComputedStyle(p).overflowY) || p.scrollHeight <= p.clientHeight + 1) continue;
    const r = el.getBoundingClientRect(), box = p.getBoundingClientRect(), pad = 28;
    if (r.top < box.top + pad) p.scrollBy({ top: r.top - box.top - pad, behavior: "smooth" });
    else if (r.bottom > box.bottom - pad) p.scrollBy({ top: Math.min(r.top - box.top - pad, r.bottom - box.bottom + pad), behavior: "smooth" });
    return;
  }
}
