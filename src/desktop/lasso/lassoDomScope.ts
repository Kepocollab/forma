/**
 * Foreground z-order window scoping and portal isolation (`#forma-desktop-host`) for Forma "Tracé".
 */
import {
  blockMatchesLasso, intersectRects, measureInkRect, rectIntersectsLassoPolygon, shouldTriggerPrivateHit,
  styleOf, subtractRect, visibleAreaOutsideOccluders,
} from "./lassoDomBlockMatch";
import { LASSO_MIN_INTERSECTION, type LassoRect } from "./lassoTypes";

export {
  blockMatchesLasso, intersectRects, measureInkRect, rectIntersectsLassoPolygon, shouldTriggerPrivateHit,
  styleOf, subtractRect, visibleAreaOutsideOccluders,
};

export const SURFACE_CONTAINER_SELECTOR =
  ".wd-win, .ft-win, .forma-surface, .outil-frame, .nb-board-box, .rich-draw-card";
export const LASSO_SKIP_SELECTOR =
  '[data-lasso-chrome], [aria-hidden="true"], [hidden], [inert], script, style, noscript, template, .trait-draw-actor, .lasso-stage, .lasso-bar, .lasso-anchored-svg, .outil-toast';
export const LASSO_CONTENT_SKIP_SELECTOR =
  `${LASSO_SKIP_SELECTOR}, .wd-win-bar, .wd-ch-tabstrip, .wd-ch-toolbar, .wd-ch-live-boot, .ft-bar, .wd-ex-addr, .wd-ex-cmd, .wd-taskbar, .ns-root, .ns-pop, .rp-dock, .rp-card, .outil-action-bar, .outil-ctx-menu`;
const LIVE_BLOCK_SKIP_SELECTOR =
  '[data-lasso-chrome], [hidden], [inert], script, style, noscript, template, .trait-draw-actor, .lasso-stage, .lasso-bar, .lasso-anchored-svg, .outil-toast';
const isClipOverflow = (v: string): boolean =>
  v === "hidden" || v === "clip" || v === "auto" || v === "scroll" || v === "overlay";

export const toLassoRect = (r: DOMRect): LassoRect => ({ x: r.left, y: r.top, w: r.width, h: r.height });
export const isHiddenStyle = (cs: CSSStyleDeclaration | null): boolean => Boolean(
  cs && (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse"
    || (cs.opacity !== "" && cs.opacity !== undefined && Number(cs.opacity) <= 0.05)),
);

function isDescendantOf(node: Element, ancestor: Element): boolean {
  for (let cur: Element | null = node.parentElement; cur; cur = cur.parentElement) {
    if (cur === ancestor) return true;
  }
  return false;
}

const attr = (el: Element, name: string): string | null =>
  (typeof el.getAttribute === "function" ? el.getAttribute(name) : null);

const isInactiveWindowAttr = (el: Element): boolean =>
  attr(el, "data-closing") === "true" || attr(el, "data-minimized") === "true";

export function isVisibleInScope(el: Element, rootEl: Element, allowLiveAriaHidden = false, skipContentChrome = false): boolean {
  const skipSel = allowLiveAriaHidden ? LIVE_BLOCK_SKIP_SELECTOR : (skipContentChrome ? LASSO_CONTENT_SKIP_SELECTOR : LASSO_SKIP_SELECTOR);
  if (isInactiveWindowAttr(el) || isHiddenStyle(styleOf(el))) return false;
  if (el.matches(skipSel)) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (isInactiveWindowAttr(p)) return false;
    if (allowLiveAriaHidden) {
      if (p.matches(LIVE_BLOCK_SKIP_SELECTOR)) return false;
      if (attr(p, "aria-hidden") === "true" && !p.classList?.contains("wd-ch-live-blocks")) return false;
    } else if (p.matches(skipSel)) {
      return false;
    }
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

function parseZIndex(el: Element): number | null {
  const raw = styleOf(el)?.zIndex ?? (el as HTMLElement).style?.zIndex;
  if (raw === undefined || raw === null || raw === "" || raw === "auto") return null;
  const n = Number.parseInt(String(raw), 10);
  return Number.isFinite(n) ? n : null;
}

function ancestorChain(el: Element, rootEl: Element): Element[] {
  const chain: Element[] = [];
  for (let cur: Element | null = el; cur && cur !== rootEl; cur = cur.parentElement) chain.push(cur);
  chain.reverse();
  return chain;
}

function createsAutoStackingContext(el: Element): boolean {
  const cs = styleOf(el);
  if (!cs) return false;
  if (cs.isolation === "isolate") return true;
  if (cs.transform && cs.transform !== "none") return true;
  if (cs.filter && cs.filter !== "none") return true;
  if (cs.opacity !== undefined && cs.opacity !== "" && Number(cs.opacity) < 1) return true;
  return false;
}

function compareStackingOrder(a: Element, b: Element, rootEl: Element, domIndex: ReadonlyMap<Element, number>): number {
  const pa = ancestorChain(a, rootEl), pb = ancestorChain(b, rootEl);
  let k = 0;
  while (k < pa.length && k < pb.length && pa[k] === pb[k]) k += 1;
  const firstZ = (chain: readonly Element[], from: number): number => {
    for (let i = from; i < chain.length; i += 1) {
      const node = chain[i]!;
      const z = parseZIndex(node);
      if (z !== null) return z;
      if (createsAutoStackingContext(node)) return 0;
    }
    return 0;
  };
  const za = firstZ(pa, k), zb = firstZ(pb, k);
  return za !== zb ? za - zb : (domIndex.get(a) ?? 0) - (domIndex.get(b) ?? 0);
}

/** Scopes desktop captures strictly to `#forma-desktop-host` when `.wd-stage[data-phase="ready"]` is mounted. */
export function resolveCaptureRoot(doc: Document, rootEl: Element, explicitElement: boolean): Element {
  if (explicitElement) return rootEl;
  const stages = [
    ...(typeof doc.querySelectorAll === "function" ? Array.from(doc.querySelectorAll(".wd-stage")) : []),
    ...Array.from(rootEl.querySelectorAll(".wd-stage")),
  ];
  const ready = stages.some((el) => el.getAttribute("data-phase") === "ready" && el.getAttribute("data-exiting") !== "true");
  if (!ready) return rootEl;
  const host = (typeof doc.getElementById === "function" ? doc.getElementById("forma-desktop-host") : null)
    ?? rootEl.querySelectorAll('[id="forma-desktop-host"]')[0] ?? null;
  return host ?? rootEl;
}

export interface SurfaceContainerInfo {
  readonly el: Element;
  readonly rect: LassoRect;
  readonly visibleOverlap: number;
}

/** Returns visible top-level window/surface containers sorted topmost-first by CSS stacking order + DOM order. */
export function collectSurfaceContainers(rootEl: Element, lassoRect: LassoRect): SurfaceContainerInfo[] {
  const raw = Array.from(rootEl.querySelectorAll(SURFACE_CONTAINER_SELECTOR));
  if (raw.length === 0) return [];
  const domIndex = new Map<Element, number>(), visible: Element[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const el = raw[i]!;
    domIndex.set(el, i);
    if (isVisibleInScope(el, rootEl)) visible.push(el);
  }
  const visSet = new Set(visible);
  const hasOwningParent = (el: Element): boolean => {
    for (let p = el.parentElement; p && p !== rootEl; p = p.parentElement) {
      if (visSet.has(p) && (p.classList.contains("rich-draw-card") || p.classList.contains("wd-win") || p.classList.contains("ft-win"))) return true;
    }
    return false;
  };
  const topLevel = visible.filter((el) => {
    if (el.classList.contains("forma-surface")) {
      if (hasOwningParent(el)) return false;
      if (visible.some((c) => c !== el && (c.classList.contains("outil-frame") || c.classList.contains("nb-board-box")) && isDescendantOf(c, el))) return false;
    } else if ((el.classList.contains("outil-frame") || el.classList.contains("nb-board-box")) && hasOwningParent(el)) {
      return false;
    }
    return true;
  });
  topLevel.sort((a, b) => compareStackingOrder(b, a, rootEl, domIndex));
  const out: SurfaceContainerInfo[] = [], higherRects: LassoRect[] = [];
  for (const el of topLevel) {
    const rect = toLassoRect(el.getBoundingClientRect());
    const clip = intersectRects(rect, lassoRect);
    out.push({ el, rect, visibleOverlap: clip ? visibleAreaOutsideOccluders(clip, higherRects) : 0 });
    higherRects.push(rect);
  }
  return out;
}

export interface DomScopeSelection {
  readonly scanRoot: Element;
  readonly selectedContainer: Element | null;
  readonly occludersAbove: readonly LassoRect[];
}

/** Selects the foreground window/surface owning `lassoRect` and returns all strictly higher occluder rects. */
export function selectForegroundScope(rootEl: Element, lassoRect: LassoRect): DomScopeSelection {
  const containers = collectSurfaceContainers(rootEl, lassoRect);
  const lassoArea = Math.max(1, lassoRect.w * lassoRect.h);
  let chosenIdx = -1, bestScore = 0, sawOverlapping = false;
  for (let i = 0; i < containers.length; i += 1) {
    const c = containers[i]!;
    if (c.visibleOverlap <= 0) continue;
    const winArea = Math.max(1, c.rect.w * c.rect.h);
    if (!sawOverlapping) {
      sawOverlapping = true;
      if (c.visibleOverlap / winArea >= 0.6 && c.visibleOverlap / lassoArea >= 0.15) { chosenIdx = i; break; }
    }
    if (c.visibleOverlap > bestScore) { bestScore = c.visibleOverlap; chosenIdx = i; }
  }
  if (chosenIdx < 0) return { scanRoot: rootEl, selectedContainer: null, occludersAbove: containers.map((c) => c.rect) };
  return { scanRoot: containers[chosenIdx]!.el, selectedContainer: containers[chosenIdx]!.el, occludersAbove: containers.slice(0, chosenIdx).map((c) => c.rect) };
}

/** True in native overlay mode when `lassoRect` overlaps (`>= 20%`) an interactive Forma overlay surface/window. */
export function hasInteractiveOverlaySurfaceInRect(lassoRect: LassoRect, root?: Document | Element): boolean {
  const doc = root && "body" in root ? (root as Document) : (typeof document !== "undefined" ? document : null);
  const baseEl = root && !("body" in root) ? (root as Element) : doc?.body ?? null;
  if (!doc || !baseEl) return false;
  const host = resolveCaptureRoot(doc, baseEl, Boolean(root && !("body" in root)));
  const lassoArea = lassoRect.w * lassoRect.h;
  if (lassoArea <= 0) return false;
  const maxVisible = collectSurfaceContainers(host, lassoRect).reduce((best, c) => Math.max(best, c.visibleOverlap), 0);
  return maxVisible / lassoArea + 1e-9 >= LASSO_MIN_INTERSECTION;
}
