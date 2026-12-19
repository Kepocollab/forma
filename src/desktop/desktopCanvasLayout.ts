import { useLayoutEffect, useRef, type RefObject } from "react";
import { readDesktopObstacles, readDesktopSafeRect, type DesktopRect } from "./desktopOverlayPlacement";

export type Rect = DesktopRect; export type SafeRect = DesktopRect;
type Size = { w: number; h: number }; type Point = { x: number; y: number };

const GAP = 24, MARGIN = 10, STEP = 56, DIAG_X = 44, DIAG_Y = 38, MIN_ORIGIN_SEP = 28, MIN_READY_DIM = 40;
let canvasZ = 20;

const clamp = (v: number, min: number, max: number): number => Math.min(Math.max(v, min), Math.max(min, max));
const clampPoint = (x: number, y: number, size: Size, safe: SafeRect): Point => ({
  x: clamp(Math.round(x), safe.left, Math.max(safe.left, safe.right - size.w)),
  y: clamp(Math.round(y), safe.top, Math.max(safe.top, safe.bottom - size.h)),
});

const overlapArea = (p: Point, size: Size, placed: readonly Rect[], pad = MARGIN): number => {
  let area = 0;
  const l = p.x - pad, t = p.y - pad, r = p.x + size.w + pad, b = p.y + size.h + pad;
  for (const q of placed) {
    const w = Math.min(r, q.right) - Math.max(l, q.left);
    const h = Math.min(b, q.bottom) - Math.max(t, q.top);
    if (w > 0 && h > 0) area += w * h * (q.weight ?? 1);
  }
  return area;
};

const heavyObstacleOverlap = (p: Point, size: Size, placed: readonly Rect[]): number => {
  let area = 0;
  for (const q of placed) {
    if ((q.weight ?? 1) < 100) continue;
    const pPad = q.pad ?? MARGIN;
    const w = Math.min(p.x + size.w + pPad, q.right) - Math.max(p.x - pPad, q.left);
    const h = Math.min(p.y + size.h + pPad, q.bottom) - Math.max(p.y - pPad, q.top);
    if (w > 0 && h > 0) area += w * h;
  }
  return area;
};

const distToCenter = (p: Point, size: Size, safe: SafeRect): number =>
  Math.hypot(p.x + size.w / 2 - (safe.left + safe.right) / 2, p.y + size.h / 2 - (safe.top + safe.bottom) / 2);

const minOriginDist = (p: Point, placed: readonly Rect[]): number =>
  placed.reduce((best, r) => Math.min(best, Math.hypot(p.x - r.left, p.y - r.top)), Number.POSITIVE_INFINITY);

const wrapCoord = (v: number, min: number, span: number): number =>
  span <= 0 ? min : min + (((v - min) % (span + 1)) + (span + 1)) % (span + 1);

const cascadeSlot = (size: Size, placed: readonly Rect[], safe: SafeRect, cascadeIndex: number): Point => {
  const maxX = Math.max(safe.left, safe.right - size.w), maxY = Math.max(safe.top, safe.bottom - size.h);
  const spanX = Math.max(0, maxX - safe.left), spanY = Math.max(0, maxY - safe.top);
  const canSeparate = spanX >= MIN_ORIGIN_SEP || spanY >= MIN_ORIGIN_SEP;
  const last = placed[placed.length - 1];
  const anchorX = last ? last.left : safe.left + Math.max(0, Math.trunc(cascadeIndex) * DIAG_X);
  const anchorY = last ? last.top : safe.top + Math.max(0, Math.trunc(cascadeIndex) * DIAG_Y);
  let firstSeparated: Point | null = null;
  for (let k = 1; k <= 64; k += 1) {
    const p = clampPoint(wrapCoord(anchorX + k * DIAG_X, safe.left, spanX), wrapCoord(anchorY + k * DIAG_Y, safe.top, spanY), size, safe);
    if (canSeparate && minOriginDist(p, placed) < MIN_ORIGIN_SEP) continue;
    if (heavyObstacleOverlap(p, size, placed) === 0) return p;
    if (!firstSeparated) firstSeparated = p;
  }
  if (firstSeparated) return firstSeparated;
  let bestSep: Point | null = null, bestSepScore = Number.POSITIVE_INFINITY;
  let bestAny = clampPoint(safe.left, safe.top, size, safe), bestAnyDist = -1;
  const scan = 14;
  for (let gy = safe.top; ; gy += scan) {
    const y = Math.min(gy, maxY);
    for (let gx = safe.left; ; gx += scan) {
      const p = clampPoint(Math.min(gx, maxX), y, size, safe);
      const d = minOriginDist(p, placed);
      if (d > bestAnyDist) { bestAnyDist = d; bestAny = p; }
      if (!canSeparate || d >= MIN_ORIGIN_SEP) {
        const s = heavyObstacleOverlap(p, size, placed) * 1000 + overlapArea(p, size, placed, 0);
        if (s < bestSepScore) { bestSepScore = s; bestSep = p; }
      }
      if (gx >= maxX) break;
    }
    if (gy >= maxY) break;
  }
  return bestSep ?? bestAny;
};

/** Computes a centered side-by-side row for 2-3 undragged widgets when widths + gaps fit inside `safe`. */
export function computeReflowRow(sizes: readonly Size[], safe: SafeRect, extObstacles: readonly Rect[] = []): Point[] | null {
  if (sizes.length < 2 || sizes.length > 3) return null;
  const safeW = Math.max(0, safe.right - safe.left), safeH = Math.max(0, safe.bottom - safe.top);
  const totalW = sizes.reduce((sum, s) => sum + s.w, 0) + GAP * (sizes.length - 1);
  if (totalW > safeW) return null;
  const maxH = Math.max(...sizes.map((s) => s.h));
  const rowLeft = safe.left + Math.max(0, Math.round((safeW - totalW) / 2));
  const rowTop = safe.top + Math.max(0, Math.round((safeH - maxH) / 2));
  if (extObstacles.length > 0 && overlapArea({ x: rowLeft, y: rowTop }, { w: totalW, h: maxH }, extObstacles) > 0) return null;
  const points: Point[] = [];
  let cursor = rowLeft;
  for (const s of sizes) { points.push(clampPoint(cursor, rowTop, s, safe)); cursor += s.w + GAP; }
  return points;
}

export function computeDesktopSlot(size: Size, placed: readonly Rect[], safe: SafeRect, cascadeIndex: number): Point {
  const safeW = Math.max(0, safe.right - safe.left), safeH = Math.max(0, safe.bottom - safe.top);
  if (placed.length === 0) return clampPoint(safe.left + Math.max(0, (safeW - size.w) / 2), safe.top + Math.max(0, (safeH - size.h) / 2), size, safe);
  const maxX = Math.max(safe.left, safe.right - size.w), maxY = Math.max(safe.top, safe.bottom - size.h);
  const sideCandidates: Point[] = [];
  for (const r of placed) {
    if (r.right + GAP <= maxX) sideCandidates.push({ x: r.right + GAP, y: r.top });
    if (r.left - GAP - size.w >= safe.left) sideCandidates.push({ x: r.left - GAP - size.w, y: r.top });
  }
  const pickZeroOverlap = (list: readonly Point[], pad: number): Point | null => {
    let best: Point | null = null, bestDist = Number.POSITIVE_INFINITY;
    for (const raw of list) {
      const p = clampPoint(raw.x, raw.y, size, safe);
      if (overlapArea(p, size, placed, pad) !== 0) continue;
      const d = distToCenter(p, size, safe);
      if (d < bestDist) { bestDist = d; best = p; }
    }
    return best;
  };
  const sidePadded = pickZeroOverlap(sideCandidates, MARGIN);
  if (sidePadded) return sidePadded;
  const otherCandidates: Point[] = [
    ...placed.flatMap((r) => [{ x: r.left, y: r.bottom + GAP }, { x: r.left, y: r.top - GAP - size.h }]),
    { x: safe.left + Math.max(0, (safeW - size.w) / 2), y: safe.top + Math.max(0, (safeH - size.h) / 2) },
  ];
  for (let gy = safe.top; ; gy += STEP) {
    const y = Math.min(gy, maxY);
    for (let gx = safe.left; ; gx += STEP) { otherCandidates.push({ x: Math.min(gx, maxX), y }); if (gx >= maxX) break; }
    if (gy >= maxY) break;
  }
  return pickZeroOverlap(otherCandidates, MARGIN) ?? pickZeroOverlap(sideCandidates, 0)
    ?? pickZeroOverlap(otherCandidates, 0) ?? cascadeSlot(size, placed, safe, cascadeIndex);
}

const getSafeRect = (): SafeRect => readDesktopSafeRect(window.innerWidth, window.innerHeight);
const frameOf = (b: HTMLElement): HTMLElement => b.querySelector<HTMLElement>(".outil-frame") ?? b;
const boxOf = (b: HTMLElement): { left: number; top: number; right: number; bottom: number; width: number; height: number } => {
  const frame = frameOf(b), r = frame.getBoundingClientRect(), ow = frame.offsetWidth, oh = frame.offsetHeight;
  const anim = Boolean(frame.getAnimations?.().some((a) => a.playState === "running") || b.getAnimations?.().some((a) => a.playState === "running"));
  if (anim && ow > 10 && oh > 10) {
    const left = r.left + (r.width - ow) / 2, top = r.top + (r.height - oh) / 2;
    return { left, top, right: left + ow, bottom: top + oh, width: ow, height: oh };
  }
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
};
const toRect = (r: { left: number; top: number; right: number; bottom: number }): Rect => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, weight: 8 });
const visualRectOf = (b: HTMLElement) => boxOf(b);
const visualSizeOf = (b: HTMLElement): Size => { const r = boxOf(b); return { w: r.width || b.offsetWidth, h: r.height || b.offsetHeight }; };
const isMobileViewport = (): boolean => window.innerWidth < 640;
const mobileCenterX = (visualW: number, safe: SafeRect): number => safe.left + Math.max(0, (Math.max(0, safe.right - safe.left) - visualW) / 2);
const mobileCenterY = (visualH: number, safe: SafeRect): number => clamp(safe.top + Math.max(16, Math.round((Math.max(0, safe.bottom - safe.top) - visualH) * 0.42)), safe.top, Math.max(safe.top, safe.bottom - visualH));
const isBlockReady = (b: HTMLElement): boolean => { const { w, h } = visualSizeOf(b); return w >= MIN_READY_DIM && h >= MIN_READY_DIM; };
const isDrawingBlock = (b: HTMLElement): boolean =>
  b.dataset.drawing === "true" || Boolean(b.querySelector('.outil-frame[data-draw-state="pending"], .outil-frame[data-draw-state="drawing"], [data-drawing="true"]'));
const isDraggedBlock = (b: HTMLElement): boolean => {
  const frame = b.querySelector<HTMLElement>(".outil-frame");
  return Boolean(frame && (frame.dataset.dragging === "true" || (frame.style.translate && frame.style.translate !== "none")));
};

const clampBatchInto = (blocks: readonly HTMLElement[], safe: SafeRect, centerSingleMobile = false): Rect[] => {
  const centerSingle = centerSingleMobile && isMobileViewport() && blocks.length === 1;
  const out: Rect[] = [];
  for (const b of blocks) {
    const r = boxOf(b);
    if (r.width <= 10) continue;
    const dx = centerSingle
      ? mobileCenterX(r.width, safe) - r.left
      : r.left < safe.left ? safe.left - r.left : r.right > safe.right ? Math.max(safe.left - r.left, safe.right - r.right) : 0;
    const dy = centerSingle
      ? mobileCenterY(r.height, safe) - r.top
      : r.top < safe.top ? safe.top - r.top : r.bottom > safe.bottom ? Math.max(safe.top - r.top, safe.bottom - r.bottom) : 0;
    const locked = isDraggedBlock(b) || isDrawingBlock(b);
    const applyDx = !locked && (centerSingle ? Math.abs(dx) > 0.5 : dx !== 0);
    const applyDy = !locked && (centerSingle ? Math.abs(dy) > 0.5 : dy !== 0);
    if (applyDx || applyDy) { const cur = readPose(b); writePose(b, cur.x + (applyDx ? dx : 0), cur.y + (applyDy ? dy : 0)); }
    const adx = applyDx ? dx : 0, ady = applyDy ? dy : 0;
    out.push({ left: r.left + adx, top: r.top + ady, right: r.right + adx, bottom: r.bottom + ady, weight: 8 });
  }
  return out;
};

const readPose = (b: HTMLElement): Point => ({ x: Number(b.dataset.deskX) || 0, y: Number(b.dataset.deskY) || 0 });
const writePose = (b: HTMLElement, x: number, y: number): void => {
  const rx = Math.round(x), ry = Math.round(y);
  b.dataset.deskX = String(rx); b.dataset.deskY = String(ry); b.style.translate = `${rx}px ${ry}px 0px`;
};

const structureKeyOf = (code: string): string =>
  code.split("\n").map((l) => /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Z][A-Za-z0-9_]*)\s*\(/.exec(l)).filter(Boolean).map((m) => `${m?.[1] ?? ""}:${m?.[2] ?? ""}`).join("|");

const placeBlock = (block: HTMLElement, p: Point): void => {
  const r = visualRectOf(block), cur = readPose(block);
  writePose(block, r.width > 0 ? cur.x + (p.x - r.left) : p.x, r.height > 0 ? cur.y + (p.y - r.top) : p.y);
  block.style.zIndex = String(++canvasZ); block.dataset.deskPlaced = "1";
};

export function useDesktopCanvasLayout(hostRef: RefObject<HTMLDivElement | null>, active: boolean, code: string): void {
  const cascadeRef = useRef(0);
  const structureKey = structureKeyOf(code);
  useLayoutEffect(() => {
    if (!active || !hostRef.current) return;
    const host = hostRef.current;
    const tracked = new Map<HTMLElement, Size>();
    const observed = new WeakSet<HTMLElement>();
    const pendingResize = new Set<HTMLElement>();
    let roRaf = 0, moRaf = 0;
    const measure = (b: HTMLElement, safeW: number, safeH: number): Size => ({ w: Math.min(visualSizeOf(b).w || 340, safeW), h: Math.min(visualSizeOf(b).h || 300, safeH) });
    const queryBlocks = () => Array.from(host.querySelectorAll<HTMLElement>(".forma-surface > .forma-tool-block"));
    const observeEl = (ro: ResizeObserver | null, el: HTMLElement) => { if (ro && !observed.has(el)) { observed.add(el); ro.observe(el); } };
    const reflowIfFits = (els: readonly HTMLElement[], safe: SafeRect, ext: readonly Rect[]): Rect[] | null => {
      if (els.length < 2 || els.length > 3 || els.some(isDraggedBlock) || els.some(isDrawingBlock)) return null;
      const safeW = Math.max(0, safe.right - safe.left), safeH = Math.max(0, safe.bottom - safe.top);
      const sizes = els.map((el) => measure(el, safeW, safeH));
      const pts = computeReflowRow(sizes, safe, ext);
      if (!pts) return null;
      const rects: Rect[] = [];
      els.forEach((el, i) => {
        const pt = pts[i], sz = sizes[i];
        if (!pt || !sz) return;
        placeBlock(el, pt); tracked.set(el, visualSizeOf(el));
        rects.push({ left: pt.x, top: pt.y, right: pt.x + sz.w, bottom: pt.y + sz.h, weight: 8 });
      });
      return rects;
    };
    const reconcile = (ro: ResizeObserver | null) => {
      const safe = getSafeRect(), safeW = Math.max(0, safe.right - safe.left), safeH = Math.max(0, safe.bottom - safe.top);
      const blocks = queryBlocks();
      const placed = blocks.filter((b) => b.dataset.deskPlaced === "1");
      const unplaced = blocks.filter((b) => b.dataset.deskPlaced !== "1");
      for (const b of unplaced) observeEl(ro, b);
      const freshReady = unplaced.filter(isBlockReady);
      if (freshReady.length === 0) { if (isMobileViewport() && placed.length === 1) clampBatchInto(placed, safe, true); return; }
      const extObstacles = readDesktopObstacles(host);
      const placedRects = clampBatchInto(placed, safe);
      if (reflowIfFits([...placed, ...freshReady], safe, extObstacles)) {
        for (const b of freshReady) observeEl(ro, b);
        return;
      }
      const singleMobileFresh = isMobileViewport() && placed.length === 0 && freshReady.length === 1;
      for (const b of freshReady) {
        const size = measure(b, safeW, safeH);
        const p = singleMobileFresh && !isDraggedBlock(b)
          ? clampPoint(mobileCenterX(size.w, safe), mobileCenterY(size.h, safe), size, safe)
          : computeDesktopSlot(size, [...extObstacles, ...placedRects], safe, cascadeRef.current++);
        placeBlock(b, p); tracked.set(b, visualSizeOf(b)); observeEl(ro, b);
        const rect = visualRectOf(b);
        placedRects.push(rect.width > 0 ? toRect(rect) : { left: p.x, top: p.y, right: p.x + size.w, bottom: p.y + size.h, weight: 8 });
      }
    };
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver((entries) => {
      for (const e of entries) if (e.target instanceof HTMLElement) pendingResize.add(e.target);
      if (!roRaf) roRaf = window.requestAnimationFrame(() => {
        roRaf = 0;
        const list = Array.from(pendingResize); pendingResize.clear();
        let needsReconcile = false;
        const safe = getSafeRect(), safeW = Math.max(0, safe.right - safe.left), safeH = Math.max(0, safe.bottom - safe.top);
        const allPlaced = queryBlocks().filter((el) => el.dataset.deskPlaced === "1");
        const isSingleMobile = isMobileViewport() && allPlaced.length === 1;
        for (const b of list) {
          if (!b.isConnected || isDraggedBlock(b) || (b.dataset.deskPlaced === "1" && isDrawingBlock(b))) continue;
          if (b.dataset.deskPlaced !== "1") { if (isBlockReady(b)) needsReconcile = true; continue; }
          const prev = tracked.get(b) ?? { w: 0, h: 0 }, { w, h } = visualSizeOf(b);
          if (isSingleMobile) clampBatchInto([b], safe, true);
          else if (w - prev.w > 32 || h - prev.h > 48) {
            const ext = readDesktopObstacles(host);
            if (!reflowIfFits(allPlaced, safe, ext)) {
              const others = allPlaced.filter((el) => el !== b).map((el) => toRect(visualRectOf(el)));
              const cur = visualRectOf(b), size = { w: Math.min(w || 340, safeW), h: Math.min(h || 300, safeH) };
              if (overlapArea({ x: cur.left, y: cur.top }, size, others, 0) > 0) placeBlock(b, computeDesktopSlot(size, [...ext, ...others], safe, cascadeRef.current++));
              else clampBatchInto([b], safe);
            }
          } else clampBatchInto([b], safe);
          tracked.set(b, { w, h });
        }
        if (needsReconcile) reconcile(ro);
      });
    }) : null;
    const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(() => {
      if (!moRaf) moRaf = window.requestAnimationFrame(() => { moRaf = 0; reconcile(ro); });
    }) : null;
    reconcile(ro);
    for (const b of queryBlocks()) { observeEl(ro, b); if (b.dataset.deskPlaced === "1") tracked.set(b, visualSizeOf(b)); }
    mo?.observe(host, { childList: true, subtree: true });
    const clampPlaced = () => clampBatchInto(queryBlocks().filter((b) => b.dataset.deskPlaced === "1"), getSafeRect(), true);
    const onDrawDone = () => { if (!moRaf) moRaf = window.requestAnimationFrame(() => { moRaf = 0; reconcile(ro); clampPlaced(); }); };
    const onPointerDown = (event: PointerEvent) => {
      const block = event.target instanceof Element ? event.target.closest<HTMLElement>(".forma-tool-block") : null;
      if (block) block.style.zIndex = String(++canvasZ);
    };
    window.addEventListener("resize", clampPlaced); window.addEventListener("forma:draw-handoff-done", onDrawDone);
    host.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      if (roRaf) window.cancelAnimationFrame(roRaf); if (moRaf) window.cancelAnimationFrame(moRaf);
      ro?.disconnect(); mo?.disconnect();
      window.removeEventListener("resize", clampPlaced); window.removeEventListener("forma:draw-handoff-done", onDrawDone);
      host.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [active, structureKey, hostRef]);
}
