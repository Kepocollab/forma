/**
 * Universal DOM capture for "Tracé" across web desktop windows (Explorer, Terminal, Notebook),
 * live OpenUI surfaces, and Monid cards. RAM-only crop, `>= 20%` intersection, strict privacy.
 */
import { stripIframeUrlSecrets } from "@/desktop/link/windowPrivacy";
import { rectIntersectionArea, rectIntersectionRatio } from "./lassoGeometry";
import {
  encodeCanvasUnderLimit, isPrivateElement, isSensitiveWindowMeta, maskPrivateRectsOnCanvas,
  normalizePlace, redactJoinedSegments, sanitizeLassoBlocks, stripInvisibleChars,
} from "./lassoPrivacy";
import {
  LASSO_MAX_IMAGE_BYTES, LASSO_MAX_IMAGE_SIDE, LASSO_MIN_INTERSECTION,
  type LassoCropImage, type LassoExtractedBlock, type LassoPoint, type LassoRect,
  type LassoRegionCapture, type LassoSourceKind, type LassoWindowMeta,
} from "./lassoTypes";

const SKIP_SELECTOR =
  '[data-lasso-chrome], [aria-hidden="true"], [hidden], [inert], script, style, noscript, template, .trait-draw-actor, .lasso-stage, .lasso-bar, .lasso-anchored-svg, .outil-toast';
const OWN_SELECTOR = "input, textarea, select, iframe, img[alt]";
const PRIVATE_CANDIDATE_SELECTOR = "input, textarea, [data-private], [data-private] canvas, [data-private] img, [autocomplete]";
const WINDOW_SELECTOR = ".wd-win, .ft-win, [data-window-path], [data-file-path], [data-doc-title]";
const CELL_ROLES = new Set(["cell", "columnheader", "rowheader", "gridcell"]);
const PEM_BEGIN_RE = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/i;
const PEM_END_RE = /-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/i;
const isClipOverflow = (v: string): boolean => v === "hidden" || v === "clip" || v === "auto" || v === "scroll" || v === "overlay";
const TAB_MARK = "\u001f";
const ROW_SEP = ` ${TAB_MARK} `;

interface RawCaptureEntry { readonly el: Element; readonly text: string; readonly rect: LassoRect; readonly role?: string }

export interface LassoDomCaptureOptions {
  readonly regionId?: string; readonly root?: Document | Element; readonly points?: readonly LassoPoint[];
  readonly includeImage?: boolean; readonly privatePaths?: readonly string[];
}

const toRect = (r: DOMRect): LassoRect => ({ x: r.left, y: r.top, w: r.width, h: r.height });
const isHiddenStyle = (cs: CSSStyleDeclaration | null): boolean =>
  Boolean(cs && (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse" || (cs.opacity !== "" && Number(cs.opacity) <= 0.05)));
const styleOf = (el: Element): CSSStyleDeclaration | null => (typeof getComputedStyle === "function" ? getComputedStyle(el) : null);

function isVisibleElement(el: Element, rootEl: Element): boolean {
  if (isHiddenStyle(styleOf(el))) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.matches(SKIP_SELECTOR)) return false;
    const pcs = styleOf(p);
    if (isHiddenStyle(pcs)) return false;
    const ox = pcs?.overflowX || pcs?.overflow || "", oy = pcs?.overflowY || pcs?.overflow || "";
    if (pcs?.display !== "contents" && (isClipOverflow(ox) || isClipOverflow(oy))) {
      const pr = p.getBoundingClientRect();
      if (isClipOverflow(ox) && (r.right <= pr.left || r.left >= pr.right)) return false;
      if (isClipOverflow(oy) && (r.bottom <= pr.top || r.top >= pr.bottom)) return false;
    }
    if (p === rootEl) break;
  }
  return true;
}

function nearestBlockElement(el: Element, rootEl: Element): Element {
  let cur: Element = el;
  while (cur !== rootEl && cur.parentElement && styleOf(cur)?.display === "inline" && !CELL_ROLES.has(cur.getAttribute("role") ?? "")) {
    cur = cur.parentElement;
  }
  return cur;
}

const isCellBlock = (el: Element, role?: string): boolean => {
  const tag = el.tagName.toLowerCase();
  return tag === "td" || tag === "th" || Boolean(role && CELL_ROLES.has(role));
};
const horizOverlap = (a: LassoRect, b: LassoRect): number => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
const sameRowBand = (a: LassoRect, b: LassoRect): boolean =>
  Math.min(Math.abs(a.y - b.y), Math.abs(a.y + a.h / 2 - (b.y + b.h / 2))) <= Math.max(10, Math.min(a.h, b.h) * 0.6);

function unionRects(rects: readonly LassoRect[]): LassoRect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rects) {
    if (r.x < x0) x0 = r.x; if (r.y < y0) y0 = r.y;
    if (r.x + r.w > x1) x1 = r.x + r.w; if (r.y + r.h > y1) y1 = r.y + r.h;
  }
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

function mergeTableCellRows(entries: readonly RawCaptureEntry[]): LassoExtractedBlock[] {
  const out: LassoExtractedBlock[] = [], byRow = new Map<Element, RawCaptureEntry[]>(), loose: RawCaptureEntry[] = [];
  for (const e of entries) {
    if (!isCellBlock(e.el, e.role)) { out.push({ id: "", text: e.text, rect: e.rect, ...(e.role ? { role: e.role } : {}) }); continue; }
    const rowEl = e.el.closest('tr, [role="row"]');
    if (rowEl) { const list = byRow.get(rowEl); if (list) list.push(e); else byRow.set(rowEl, [e]); } else loose.push(e);
  }
  const pushRow = (cells: RawCaptureEntry[]): void => {
    cells.sort((a, b) => a.rect.x - b.rect.x || a.rect.y - b.rect.y);
    if (cells.length === 1) { const c = cells[0]!; out.push({ id: "", text: c.text, rect: c.rect, ...(c.role ? { role: c.role } : {}) }); return; }
    out.push({ id: "", text: cells.map((c) => c.text).join(ROW_SEP), rect: unionRects(cells.map((c) => c.rect)), role: "row" });
  };
  for (const cells of byRow.values()) pushRow(cells);
  loose.sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
  const bands: RawCaptureEntry[][] = [];
  for (const cell of loose) {
    const band = bands.find((b) => sameRowBand(b[0]!.rect, cell.rect) && b.every((m) => horizOverlap(m.rect, cell.rect) < Math.min(m.rect.w, cell.rect.w) * 0.25));
    if (band) band.push(cell); else bands.push([cell]);
  }
  for (const band of bands) pushRow(band);
  out.sort((a, b) => Math.round(a.rect.y / 8) - Math.round(b.rect.y / 8) || a.rect.x - b.rect.x);
  return out.map((b, i) => ({ ...b, id: `raw${i + 1}` }));
}

function roleOf(el: Element): string | undefined {
  const explicit = el.getAttribute("role");
  if (explicit) return explicit;
  const tag = el.tagName.toLowerCase();
  if (/^h[1-6]$/.test(tag)) return "heading";
  if (tag === "td" || tag === "th") return "cell";
  if (tag === "tr") return "row";
  if (tag === "li") return "listitem";
  if (tag === "code" || tag === "pre") return "code";
  if (tag === "img" || tag === "button" || tag === "a") return tag;
  return tag === "input" || tag === "textarea" ? "input" : undefined;
}

function readOwnFieldText(el: Element): string {
  const tag = el.tagName.toUpperCase();
  if (tag === "IFRAME") {
    const src = stripIframeUrlSecrets(el.getAttribute("src") ?? "");
    return src ? `Frame: ${el.getAttribute("title") || src}` : "";
  }
  if (tag === "IMG") return el.getAttribute("alt")?.trim() ?? "";
  const input = el as HTMLInputElement;
  const label = el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("name") || "";
  if (el.matches('input[type="checkbox"], input[type="radio"]')) {
    return `${label || "Option"}: ${input.checked ? "checked" : "unchecked"}`;
  }
  const value = typeof input.value === "string" ? input.value.trim() : "";
  return label && value ? `${label}: ${value}` : value || label;
}

function detectContextMeta(
  rootEl: Element, lassoRect: LassoRect, privatePaths: readonly string[],
): { meta: LassoWindowMeta; pathPrivate: boolean; sourceKind: LassoSourceKind } {
  const defaultApp = typeof document !== "undefined" && document.title ? document.title : "Forma";
  let app = defaultApp, title = "", place = "", pathPrivate = isSensitiveWindowMeta("", "", defaultApp, privatePaths), bestOverlap = 0;
  for (const win of Array.from(rootEl.querySelectorAll(WINDOW_SELECTOR))) {
    if (win.matches(SKIP_SELECTOR) || !isVisibleElement(win, rootEl)) continue;
    const ov = rectIntersectionArea(toRect(win.getBoundingClientRect()), lassoRect);
    if (ov <= bestOverlap) continue;
    bestOverlap = ov;
    const candidatePath = win.getAttribute("data-file-path") || win.getAttribute("data-window-path") || win.querySelector(".wd-ex-addr")?.textContent?.trim() || "";
    const winTitle = win.getAttribute("data-doc-title") || win.querySelector(".wd-win-title, .ft-title")?.textContent?.trim() || "";
    const winApp = win.getAttribute("data-app")?.trim()
      || (win.classList.contains("ft-win") ? "Terminal" : win.classList.contains("wd-win") ? (winTitle || "Explorer") : defaultApp);
    title = winTitle; place = candidatePath; app = winApp;
    pathPrivate = isSensitiveWindowMeta(candidatePath, winTitle, winApp, privatePaths);
  }
  let onOpenUi = false;
  for (const surf of Array.from(rootEl.querySelectorAll(".forma-surface, .outil-frame"))) {
    if (!surf.matches(SKIP_SELECTOR) && isVisibleElement(surf, rootEl) && rectIntersectionArea(toRect(surf.getBoundingClientRect()), lassoRect) > 0) { onOpenUi = true; break; }
  }
  const cleanApp = normalizePlace(app, 80) || "Forma", cleanTitle = normalizePlace(title, 100), cleanPlace = normalizePlace(place, 140);
  return { meta: { app: cleanApp, ...(cleanTitle ? { title: cleanTitle } : {}), ...(cleanPlace ? { place: cleanPlace } : {}) }, pathPrivate, sourceKind: onOpenUi ? "openui-surface" : "dom" };
}

function renderRamDomCrop(rootEl: Element, lassoRect: LassoRect, privateRects: readonly LassoRect[], omitImage: boolean): LassoCropImage | undefined {
  if (omitImage || typeof document === "undefined" || lassoRect.w < 4 || lassoRect.h < 4) return undefined;
  const longest = Math.max(lassoRect.w, lassoRect.h), scale = longest > LASSO_MAX_IMAGE_SIDE ? LASSO_MAX_IMAGE_SIDE / longest : 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(lassoRect.w * scale));
  canvas.height = Math.max(1, Math.round(lassoRect.h * scale));
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.fillStyle = "#FAF7F2";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let drewVisual = false;
    for (const media of Array.from(rootEl.querySelectorAll<HTMLCanvasElement | HTMLImageElement>("canvas, img"))) {
      if (media.matches(SKIP_SELECTOR) || isPrivateElement(media) || !isVisibleElement(media, rootEl)) continue;
      const mr = toRect(media.getBoundingClientRect());
      if (rectIntersectionArea(mr, lassoRect) <= 0) continue;
      if (media.tagName.toUpperCase() === "IMG") { const img = media as HTMLImageElement; if (!img.complete || img.naturalWidth === 0) continue; }
      try { ctx.drawImage(media, (mr.x - lassoRect.x) * scale, (mr.y - lassoRect.y) * scale, mr.w * scale, mr.h * scale); drewVisual = true; }
      catch { if (privateRects.length > 0) return undefined; }
    }
    if (!drewVisual) return undefined;
    if (privateRects.length > 0) maskPrivateRectsOnCanvas(ctx, lassoRect, privateRects, scale, scale);
    const encoded = encodeCanvasUnderLimit(canvas, LASSO_MAX_IMAGE_BYTES, LASSO_MAX_IMAGE_SIDE);
    return encoded ? (privateRects.length > 0 ? { ...encoded, redacted: true } : encoded) : undefined;
  } catch { return undefined; }
  finally { canvas.width = 0; canvas.height = 0; }
}

/**
 * Synchronously extracts visible DOM blocks intersecting `lassoRect` by `>= 20%`, detects private
 * fields/paths, and returns a redacted `LassoRegionCapture` with optional RAM-only visual crop.
 */
export function extractDomBlocksInRect(lassoRect: LassoRect, opts: LassoDomCaptureOptions = {}): LassoRegionCapture {
  const rootArg = opts.root;
  const isDocNode = Boolean(rootArg && "createTreeWalker" in rootArg && "body" in rootArg);
  const doc = isDocNode
    ? (rootArg as Document)
    : ((rootArg as Element | undefined)?.ownerDocument ?? (typeof document !== "undefined" ? document : null));
  const rootEl = !isDocNode && rootArg ? (rootArg as Element) : doc?.body ?? null;
  const regionId = opts.regionId ?? "r1";
  const points = opts.points ?? [];
  if (!doc || !rootEl) {
    return { id: regionId, rect: lassoRect, points, textBlocks: [], textSummary: "", maskedCount: 0, privateHit: false, sourceKind: "dom" };
  }

  const { meta, pathPrivate, sourceKind } = detectContextMeta(rootEl, lassoRect, opts.privatePaths ?? []);
  const privateRects: LassoRect[] = [];
  let privateHit = pathPrivate, extraMasked = 0;

  for (const el of Array.from(rootEl.querySelectorAll(PRIVATE_CANDIDATE_SELECTOR))) {
    if (el.matches(SKIP_SELECTOR) || !isPrivateElement(el) || !isVisibleElement(el, rootEl)) continue;
    const rect = toRect(el.getBoundingClientRect());
    if (rectIntersectionArea(rect, lassoRect) > 0) { privateRects.push(rect); privateHit = true; extraMasked += 1; }
  }
  const blockTexts = new Map<Element, string[]>(), blockOrder: Element[] = [];
  const pushText = (el: Element, piece: string) => {
    if (!blockTexts.has(el)) { blockTexts.set(el, []); blockOrder.push(el); }
    blockTexts.get(el)?.push(piece);
  };
  const showMask = typeof NodeFilter !== "undefined" ? NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT : 5;
  const accept = typeof NodeFilter !== "undefined" ? NodeFilter.FILTER_ACCEPT : 1;
  const reject = typeof NodeFilter !== "undefined" ? NodeFilter.FILTER_REJECT : 2;
  const walker = doc.createTreeWalker(rootEl, showMask, {
    acceptNode: (node) => (node.nodeType === 1 && ((node as Element).matches(SKIP_SELECTOR) || isHiddenStyle(styleOf(node as Element))) ? reject : accept),
  });

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 3) {
      const parent = node.parentElement;
      if (!parent || isPrivateElement(parent) || parent.closest("select, textarea") || !isVisibleElement(parent, rootEl)) continue;
      const text = stripInvisibleChars(node.textContent ?? "").replace(/\s+/g, " ").trim();
      if (text) pushText(nearestBlockElement(parent, rootEl), text);
    } else {
      const el = node as Element;
      if (!el.matches(OWN_SELECTOR) || !isVisibleElement(el, rootEl) || isPrivateElement(el)) continue;
      const text = readOwnFieldText(el);
      if (text) pushText(el, text);
    }
  }

  const rawEntries: RawCaptureEntry[] = [];
  for (const el of blockOrder) {
    if (isPrivateElement(el)) continue;
    const rect = toRect(el.getBoundingClientRect());
    if (rectIntersectionRatio(rect, lassoRect) + 1e-9 < LASSO_MIN_INTERSECTION) continue;
    const pieces = blockTexts.get(el) ?? [];
    const rawSpaced = pieces.join(" "), rawCompact = pieces.join("");
    const unclosedPem = (PEM_BEGIN_RE.test(rawSpaced) || PEM_BEGIN_RE.test(rawCompact)) && !PEM_END_RE.test(rawSpaced) && !PEM_END_RE.test(rawCompact);
    let blockText: string;
    if (unclosedPem) { blockText = PEM_BEGIN_RE.test(rawSpaced) ? rawSpaced : rawCompact; }
    else if (pieces.length > 1) { const red = redactJoinedSegments(pieces); extraMasked += red.count; blockText = red.text; }
    else { blockText = pieces[0] ?? ""; }
    const joined = blockText.replace(/\u001f/g, "").replace(/\s+/g, " ").trim();
    const role = roleOf(el);
    if (joined) rawEntries.push({ el, text: joined, rect, ...(role ? { role } : {}) });
  }
  const sanitized = sanitizeLassoBlocks(mergeTableCellRows(rawEntries), meta.app ?? "Forma", meta.place, regionId);
  const restoreTabs = (s: string): string => s.replace(/ *\u001f */g, "\t").replace(/\t+…$/, "…");
  const textBlocks = sanitized.blocks.map((b) => (b.text.includes(TAB_MARK) ? { ...b, text: restoreTabs(b.text) } : b));
  const textSummary = sanitized.summary.includes(TAB_MARK) ? restoreTabs(sanitized.summary) : sanitized.summary;
  const image = renderRamDomCrop(rootEl, lassoRect, privateRects, opts.includeImage === false || pathPrivate);
  return {
    id: regionId, rect: lassoRect, points, textBlocks, textSummary,
    maskedCount: sanitized.maskedCount + extraMasked, privateHit,
    ...(privateRects.length > 0 ? { privateRects } : {}),
    ...(image ? { image, imageDataUrl: image.dataUrl } : {}),
    sourceKind, windowMeta: meta,
  };
}

/** Async DOM capture entrypoint matching the native capture contract for Wave 2 orchestration. */
export async function captureLassoDomRegion(lassoRect: LassoRect, opts: LassoDomCaptureOptions = {}): Promise<LassoRegionCapture> {
  return extractDomBlocksInRect(lassoRect, opts);
}
