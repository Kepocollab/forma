/**
 * Universal DOM capture for "Tracé" across web desktop windows (Explorer, Terminal, Chrome, Notebook),
 * live OpenUI surfaces, and Monid cards. Foreground z-order scoped, RAM-only crop, strict privacy.
 */
import { rectIntersectionArea } from "./lassoGeometry";
import {
  blockMatchesLasso, collectPromotedTableRows, intersectRects, isHiddenStyle, isInsideElement,
  isTargetingChromePageContent, isVisibleInScope, LASSO_CONTENT_SKIP_SELECTOR, resolveCaptureRoot,
  selectForegroundScope, shouldTriggerPrivateHit, styleOf, toLassoRect, visibleAreaOutsideOccluders,
} from "./lassoDomScope";
import {
  encodeCanvasUnderLimit, isPrivateElement, isSensitiveWindowMeta, maskPrivateRectsOnCanvas,
  normalizePlace, redactJoinedSegments, sanitizeLassoBlocks, stripInvisibleChars,
} from "./lassoPrivacy";
import {
  LASSO_MAX_IMAGE_BYTES, LASSO_MAX_IMAGE_SIDE, type LassoCaptureReason, type LassoCropImage,
  type LassoExtractedBlock, type LassoPoint, type LassoRect, type LassoRegionCapture,
  type LassoSourceKind, type LassoWindowMeta,
} from "./lassoTypes";

const OWN_SELECTOR = "input, textarea, select, iframe, img[alt]";
const PRIVATE_CANDIDATE_SELECTOR = "input, textarea, [data-private], [data-private] canvas, [data-private] img, [autocomplete]";
const WINDOW_SELECTOR = ".wd-win, .ft-win, [data-window-path], [data-file-path], [data-doc-title]";
const OPENUI_SURFACE_SELECTOR = ".forma-surface, .outil-frame, .nb-board-box, .rich-draw-card";
const CELL_ROLES = new Set(["cell", "columnheader", "rowheader", "gridcell"]);
const PEM_BEGIN_RE = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/i;
const PEM_END_RE = /-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/i;
const TAB_MARK = "\u001f", ROW_SEP = ` ${TAB_MARK} `;

interface RawCaptureEntry { readonly el: Element; readonly text: string; readonly rect: LassoRect; readonly role?: string }
export interface LassoDomCaptureOptions {
  readonly regionId?: string; readonly root?: Document | Element; readonly points?: readonly LassoPoint[];
  readonly includeImage?: boolean; readonly privatePaths?: readonly string[];
}

function nearestBlockElement(el: Element, rootEl: Element): Element {
  let cur: Element = el;
  while (cur !== rootEl && cur.parentElement && styleOf(cur)?.display === "inline" && !CELL_ROLES.has(cur.getAttribute("role") ?? "")) cur = cur.parentElement;
  return cur;
}
const isCellBlock = (el: Element, role?: string): boolean => { const t = el.tagName.toLowerCase(); return t === "td" || t === "th" || Boolean(role && CELL_ROLES.has(role)); };
const horizOverlap = (a: LassoRect, b: LassoRect): number => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
const sameRowBand = (a: LassoRect, b: LassoRect): boolean =>
  Math.min(Math.abs(a.y - b.y), Math.abs(a.y + a.h / 2 - (b.y + b.h / 2))) <= Math.max(10, Math.min(a.h, b.h) * 0.6);

function unionRects(rects: readonly LassoRect[]): LassoRect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rects) { if (r.x < x0) x0 = r.x; if (r.y < y0) y0 = r.y; if (r.x + r.w > x1) x1 = r.x + r.w; if (r.y + r.h > y1) y1 = r.y + r.h; }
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

function tryReadSameOriginIframe(el: Element): { readonly text: string; readonly crossOrigin: boolean } {
  try {
    const idoc = (el as HTMLIFrameElement).contentDocument;
    if (idoc?.body) {
      const clean = stripInvisibleChars((idoc.body as HTMLElement).innerText ?? idoc.body.textContent ?? "").replace(/\s+/g, " ").trim();
      if (clean.length > 0) return { text: clean, crossOrigin: false };
    }
  } catch { return { text: "", crossOrigin: true }; }
  const src = (el.getAttribute("src") ?? "").trim();
  return { text: "", crossOrigin: !el.getAttribute("srcdoc") && /^(?:https?:)?\/\//i.test(src) };
}

function readOwnFieldText(el: Element): string {
  const tag = el.tagName.toUpperCase();
  if (tag === "IMG") return el.getAttribute("alt")?.trim() ?? "";
  const input = el as HTMLInputElement;
  const label = el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("name") || "";
  if (el.matches('input[type="checkbox"], input[type="radio"]')) return `${label || "Option"}: ${input.checked ? "checked" : "unchecked"}`;
  const value = typeof input.value === "string" ? stripInvisibleChars(input.value).trim() : "";
  if (!value) return "";
  if (tag === "TEXTAREA" && value.includes("\n")) return value;
  return label ? `${label}: ${value}` : value;
}

function detectContextMeta(
  metaRoot: Element, scanRoot: Element, previewPane: Element | null, lassoRect: LassoRect,
  occluders: readonly LassoRect[], privatePaths: readonly string[],
): { meta: LassoWindowMeta; pathPrivate: boolean; sourceKind: LassoSourceKind } {
  const defaultApp = typeof document !== "undefined" && document.title ? document.title : "TRAIT";
  let app = defaultApp, title = "", place = "", pathPrivate = isSensitiveWindowMeta("", "", defaultApp, privatePaths), bestOverlap = 0;
  const candidates = [...(metaRoot.matches(WINDOW_SELECTOR) ? [metaRoot] : []), ...Array.from(metaRoot.querySelectorAll(WINDOW_SELECTOR))];
  for (const win of candidates) {
    if (!isVisibleInScope(win, metaRoot)) continue;
    const inter = intersectRects(toLassoRect(win.getBoundingClientRect()), lassoRect);
    const ov = inter ? visibleAreaOutsideOccluders(inter, occluders) : 0;
    if (ov <= bestOverlap) continue;
    bestOverlap = ov;
    const excludeChromeBar = isTargetingChromePageContent(win, lassoRect, occluders);
    const omnibox = excludeChromeBar ? null : (win.querySelector(".wd-ch-omnibox input") as HTMLInputElement | null);
    const candidatePath = win.getAttribute("data-file-path") || win.getAttribute("data-window-path")
      || win.querySelector(".wd-ex-addr")?.textContent?.trim() || (typeof omnibox?.value === "string" ? omnibox.value.trim() : "") || "";
    const activeTabTitle = Array.from(win.querySelectorAll(".wd-ch-tab"))
      .find((t) => t.getAttribute("data-active") === "true")
      ?.querySelector(".wd-ch-tab-title")?.textContent?.trim() ?? "";
    const pvTitle = previewPane && scanRoot === previewPane && !isPrivateElement(previewPane)
      ? (previewPane.querySelector(".wd-ex-pv-name")?.textContent?.trim() ?? "") : "";
    const winTitle = pvTitle || win.getAttribute("data-doc-title") || activeTabTitle
      || win.querySelector(".wd-win-title, .ft-title, .ft-tab span, .wd-ch-tab-title")?.textContent?.trim()
      || win.getAttribute("data-link-title") || "";
    const isChrome = Boolean(win.querySelector(".wd-ch, .wd-ch-viewport, .wd-ch-newtab-page, .wd-ch-blocked-card"));
    const winApp = win.getAttribute("data-app")?.trim()
      || (win.classList.contains("ft-win") ? "Terminal" : isChrome ? "Chrome" : win.classList.contains("wd-win") ? (winTitle || "Explorer") : defaultApp);
    title = winTitle; place = candidatePath; app = winApp;
    pathPrivate = isSensitiveWindowMeta(candidatePath, winTitle, winApp, privatePaths);
  }
  const surfNodes = [...(scanRoot.matches(OPENUI_SURFACE_SELECTOR) ? [scanRoot] : []), ...Array.from(scanRoot.querySelectorAll(OPENUI_SURFACE_SELECTOR))];
  const onOpenUi = surfNodes.some((s) => isVisibleInScope(s, scanRoot) && rectIntersectionArea(toLassoRect(s.getBoundingClientRect()), lassoRect) > 0);
  const cleanApp = normalizePlace(app, 80) || "TRAIT", cleanTitle = normalizePlace(title, 100), cleanPlace = normalizePlace(place, 140);
  return { meta: { app: cleanApp, ...(cleanTitle ? { title: cleanTitle } : {}), ...(cleanPlace ? { place: cleanPlace } : {}) }, pathPrivate, sourceKind: onOpenUi ? "openui-surface" : "dom" };
}

function renderRamDomCrop(
  scanRoot: Element, lassoRect: LassoRect, occludersFor: (el: Element) => readonly LassoRect[], privateRects: readonly LassoRect[], omitImage: boolean,
): LassoCropImage | undefined {
  if (omitImage || typeof document === "undefined" || lassoRect.w < 4 || lassoRect.h < 4) return undefined;
  const longest = Math.max(lassoRect.w, lassoRect.h), scale = longest > LASSO_MAX_IMAGE_SIDE ? LASSO_MAX_IMAGE_SIDE / longest : 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(lassoRect.w * scale)); canvas.height = Math.max(1, Math.round(lassoRect.h * scale));
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.fillStyle = "#FAF7F2"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    let drewVisual = false;
    const liveBooting = Boolean(scanRoot.querySelector('.wd-ch-live-boot[data-visible="true"]'));
    for (const media of Array.from(scanRoot.querySelectorAll<HTMLCanvasElement | HTMLImageElement>("canvas, img"))) {
      if (liveBooting && media.classList?.contains("wd-ch-live-canvas")) continue;
      if (isPrivateElement(media) || !isVisibleInScope(media, scanRoot)) continue;
      const mr = toLassoRect(media.getBoundingClientRect()), inter = intersectRects(mr, lassoRect);
      if (!inter || visibleAreaOutsideOccluders(inter, occludersFor(media)) <= 0) continue;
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

/** Synchronously extracts foreground visible DOM blocks intersecting `lassoRect`, with z-order & privacy isolation. */
export function extractDomBlocksInRect(lassoRect: LassoRect, opts: LassoDomCaptureOptions = {}): LassoRegionCapture {
  const rootArg = opts.root, isDocNode = Boolean(rootArg && "createTreeWalker" in rootArg && "body" in rootArg);
  const doc = isDocNode ? (rootArg as Document) : ((rootArg as Element | undefined)?.ownerDocument ?? (typeof document !== "undefined" ? document : null));
  const rawRootEl = !isDocNode && rootArg ? (rootArg as Element) : doc?.body ?? null;
  const regionId = opts.regionId ?? "r1", points = opts.points ?? [];
  if (!doc || !rawRootEl) return { id: regionId, rect: lassoRect, points, textBlocks: [], textSummary: "", maskedCount: 0, privateHit: false, sourceKind: "dom", captureReason: "empty" };
  const effectiveRoot = resolveCaptureRoot(doc, rawRootEl, Boolean(rootArg && !isDocNode));
  const { scanRoot, metaRoot, occludersAbove, previewPane, previewOccluderRect } = selectForegroundScope(effectiveRoot, lassoRect);
  const occludersWithPane = previewOccluderRect ? [...occludersAbove, previewOccluderRect] : occludersAbove;
  const occludersFor = (el: Element): readonly LassoRect[] => (previewOccluderRect && previewPane && !isInsideElement(el, previewPane) ? occludersWithPane : occludersAbove);
  const { meta, pathPrivate, sourceKind } = detectContextMeta(metaRoot, scanRoot, previewPane, lassoRect, occludersAbove, opts.privatePaths ?? []);
  const privateRects: LassoRect[] = [];
  let privateHit = pathPrivate, extraMasked = 0, sawCrossOriginIframe = false;

  const privCandidates = [...(scanRoot.matches(PRIVATE_CANDIDATE_SELECTOR) ? [scanRoot] : []), ...Array.from(scanRoot.querySelectorAll(PRIVATE_CANDIDATE_SELECTOR))];
  for (const el of privCandidates) {
    if (!isPrivateElement(el) || !isVisibleInScope(el, scanRoot)) continue;
    const rect = toLassoRect(el.getBoundingClientRect()), inter = intersectRects(rect, lassoRect);
    if (!inter || visibleAreaOutsideOccluders(inter, occludersFor(el)) <= 0) continue;
    privateRects.push(rect);
    if (shouldTriggerPrivateHit(el)) { privateHit = true; extraMasked += 1; }
  }

  const rawEntries: RawCaptureEntry[] = [];
  for (const el of Array.from(scanRoot.querySelectorAll("[data-link-block]"))) {
    const raw = stripInvisibleChars(el.getAttribute("data-link-text") ?? "").replace(/\s+/g, " ").trim();
    if (!raw || !isVisibleInScope(el, scanRoot, true)) continue;
    const rect = toLassoRect(el.getBoundingClientRect()), occ = occludersFor(el);
    if (isPrivateElement(el)) {
      const inter = intersectRects(rect, lassoRect);
      if (inter && visibleAreaOutsideOccluders(inter, occ) > 0) { privateRects.push(rect); privateHit = true; extraMasked += 1; }
      continue;
    }
    if (blockMatchesLasso(el, rect, lassoRect, points, occ, doc, true)) {
      rawEntries.push({ el, text: raw, rect, role: el.getAttribute("data-link-kind") ?? "zone" });
    }
  }

  const blockTexts = new Map<Element, string[]>(), blockOrder: Element[] = [];
  const pushText = (el: Element, piece: string) => { if (!blockTexts.has(el)) { blockTexts.set(el, []); blockOrder.push(el); } blockTexts.get(el)?.push(piece); };
  const showMask = typeof NodeFilter !== "undefined" ? NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT : 5;
  const accept = typeof NodeFilter !== "undefined" ? NodeFilter.FILTER_ACCEPT : 1, reject = typeof NodeFilter !== "undefined" ? NodeFilter.FILTER_REJECT : 2;
  const walker = doc.createTreeWalker(scanRoot, showMask, {
    acceptNode: (node) => (node.nodeType === 1 && ((node as Element).matches(LASSO_CONTENT_SKIP_SELECTOR) || isHiddenStyle(styleOf(node as Element))) ? reject : accept),
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 3) {
      const parent = node.parentElement;
      if (!parent || isPrivateElement(parent) || parent.closest("select, textarea") || !isVisibleInScope(parent, scanRoot, false, true)) continue;
      const text = stripInvisibleChars(node.textContent ?? "").replace(/\s+/g, " ").trim();
      if (text) pushText(nearestBlockElement(parent, scanRoot), text);
    } else {
      const el = node as Element;
      if (!el.matches(OWN_SELECTOR) || !isVisibleInScope(el, scanRoot, false, true) || isPrivateElement(el)) continue;
      if (el.tagName.toUpperCase() === "IFRAME") {
        const rect = toLassoRect(el.getBoundingClientRect());
        if (!blockMatchesLasso(el, rect, lassoRect, points, occludersFor(el), doc)) continue;
        const { text, crossOrigin } = tryReadSameOriginIframe(el);
        if (text) pushText(el, text); else if (crossOrigin) sawCrossOriginIframe = true;
        continue;
      }
      const text = readOwnFieldText(el);
      if (text) pushText(el, text);
    }
  }

  const rowRects = new Map<Element, LassoRect[]>();
  for (const el of blockOrder) {
    if (isPrivateElement(el) || !isCellBlock(el, roleOf(el))) continue;
    const rowEl = el.closest('tr, [role="row"]');
    if (!rowEl) continue;
    const r = toLassoRect(el.getBoundingClientRect()), list = rowRects.get(rowEl);
    if (list) list.push(r); else rowRects.set(rowEl, [r]);
  }
  const promotedRows = collectPromotedTableRows(rowRects, lassoRect, points, occludersFor);

  for (const el of blockOrder) {
    if (isPrivateElement(el)) continue;
    const rect = toLassoRect(el.getBoundingClientRect()), occ = occludersFor(el), role = roleOf(el);
    const rowEl = isCellBlock(el, role) ? el.closest('tr, [role="row"]') : null;
    const rowHit = Boolean(rowEl && promotedRows.has(rowEl) && (occ.length === 0 || visibleAreaOutsideOccluders(rect, occ) >= rect.w * rect.h * 0.5));
    if (!rowHit && !blockMatchesLasso(el, rect, lassoRect, points, occ, doc)) continue;
    const pieces = blockTexts.get(el) ?? [];
    if (el.tagName.toUpperCase() === "TEXTAREA" && pieces.length === 1 && pieces[0]!.includes("\n")) {
      for (const line of pieces[0]!.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 40)) rawEntries.push({ el, text: line, rect, role: "input" });
      continue;
    }
    const rawSpaced = pieces.join(" "), rawCompact = pieces.join("");
    const unclosedPem = (PEM_BEGIN_RE.test(rawSpaced) || PEM_BEGIN_RE.test(rawCompact)) && !PEM_END_RE.test(rawSpaced) && !PEM_END_RE.test(rawCompact);
    let blockText: string;
    if (unclosedPem) blockText = PEM_BEGIN_RE.test(rawSpaced) ? rawSpaced : rawCompact;
    else if (pieces.length > 1) { const red = redactJoinedSegments(pieces); extraMasked += red.count; blockText = red.text; }
    else blockText = pieces[0] ?? "";
    const joined = blockText.replace(/\u001f/g, "").replace(/\s+/g, " ").trim();
    if (joined) rawEntries.push({ el, text: joined, rect, ...(role ? { role } : {}) });
  }

  const sanitized = sanitizeLassoBlocks(mergeTableCellRows(rawEntries), meta.app ?? "TRAIT", meta.place, regionId);
  const restoreTabs = (s: string): string => s.replace(/ *\u001f */g, "\t").replace(/\t+…$/, "…");
  const textBlocks = sanitized.blocks.map((b) => (b.text.includes(TAB_MARK) ? { ...b, text: restoreTabs(b.text) } : b));
  const textSummary = sanitized.summary.includes(TAB_MARK) ? restoreTabs(sanitized.summary) : sanitized.summary;
  const image = renderRamDomCrop(scanRoot, lassoRect, occludersFor, privateRects, opts.includeImage === false || pathPrivate);
  const captureReason: LassoCaptureReason | undefined = textBlocks.length === 0 && !image
    ? (sawCrossOriginIframe ? "cross_origin_iframe" : privateHit ? "private_region" : "empty")
    : undefined;
  return {
    id: regionId, rect: lassoRect, points, textBlocks, textSummary, maskedCount: sanitized.maskedCount + extraMasked, privateHit,
    ...(privateRects.length > 0 ? { privateRects } : {}), ...(image ? { image, imageDataUrl: image.dataUrl } : {}),
    ...(captureReason ? { captureReason } : {}), sourceKind, windowMeta: meta,
  };
}

/** Async DOM capture entrypoint matching the native capture contract for Wave 2 orchestration. */
export async function captureLassoDomRegion(lassoRect: LassoRect, opts: LassoDomCaptureOptions = {}): Promise<LassoRegionCapture> {
  return extractDomBlocksInRect(lassoRect, opts);
}
