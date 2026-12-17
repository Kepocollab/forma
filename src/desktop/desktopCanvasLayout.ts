import { useLayoutEffect, useRef, type RefObject } from "react";

export type Rect = { left: number; top: number; right: number; bottom: number };
export type SafeRect = { left: number; top: number; right: number; bottom: number };
type Size = { w: number; h: number };
type Point = { x: number; y: number };

const GAP = 22, MARGIN = 10, STEP = 56, HEAVY_OVERLAP = 0.65;
let canvasZ = 20;

const clamp = (v: number, min: number, max: number): number => Math.min(Math.max(v, min), Math.max(min, max));

const clampPoint = (x: number, y: number, size: Size, safe: SafeRect): Point => ({
  x: clamp(Math.round(x), safe.left, Math.max(safe.left, safe.right - size.w)),
  y: clamp(Math.round(y), safe.top, Math.max(safe.top, safe.bottom - size.h)),
});

const overlapArea = (p: Point, size: Size, placed: readonly Rect[]): number => {
  let area = 0;
  const l = p.x - MARGIN, t = p.y - MARGIN, r = p.x + size.w + MARGIN, b = p.y + size.h + MARGIN;
  for (const q of placed) {
    const w = Math.min(r, q.right) - Math.max(l, q.left);
    const h = Math.min(b, q.bottom) - Math.max(t, q.top);
    if (w > 0 && h > 0) area += w * h;
  }
  return area;
};

const distToCenter = (p: Point, size: Size, safe: SafeRect): number =>
  Math.hypot(p.x + size.w / 2 - (safe.left + safe.right) / 2, p.y + size.h / 2 - (safe.top + safe.bottom) / 2);

const cascadeSlot = (size: Size, safe: SafeRect, cascadeIndex: number): Point => {
  const spanX = Math.max(1, Math.floor(safe.right - safe.left - size.w));
  const spanY = Math.max(1, Math.floor(safe.bottom - safe.top - size.h));
  const i = Math.max(0, Math.trunc(cascadeIndex));
  return clampPoint(safe.left + ((i * 34) % spanX), safe.top + ((i * 28) % spanY), size, safe);
};

export function computeDesktopSlot(size: Size, placed: readonly Rect[], safe: SafeRect, cascadeIndex: number): Point {
  const safeW = Math.max(0, safe.right - safe.left), safeH = Math.max(0, safe.bottom - safe.top);
  if (placed.length === 0) return clampPoint(safe.left + Math.max(0, (safeW - size.w) / 2), safe.top + Math.max(0, (safeH - size.h) / 2), size, safe);
  const candidates: Point[] = [];
  for (const r of placed) candidates.push({ x: r.right + GAP, y: r.top }, { x: r.left - GAP - size.w, y: r.top }, { x: r.left, y: r.bottom + GAP }, { x: r.left, y: r.top - GAP - size.h });
  const maxX = Math.max(safe.left, safe.right - size.w), maxY = Math.max(safe.top, safe.bottom - size.h);
  for (let gx = safe.left; ; gx += STEP) {
    const x = Math.min(gx, maxX);
    for (let gy = safe.top; ; gy += STEP) {
      candidates.push({ x, y: Math.min(gy, maxY) });
      if (gy >= maxY) break;
    }
    if (gx >= maxX) break;
  }
  let best: Point | null = null, bestScore = Number.POSITIVE_INFINITY, bestOverlap = 0;
  for (const raw of candidates) {
    const p = clampPoint(raw.x, raw.y, size, safe);
    const overlap = overlapArea(p, size, placed);
    const score = overlap * 1000 + distToCenter(p, size, safe) * 0.05;
    if (score < bestScore) { bestScore = score; bestOverlap = overlap; best = p; }
  }
  if (!best || bestOverlap > size.w * size.h * HEAVY_OVERLAP) return cascadeSlot(size, safe, cascadeIndex);
  return best;
}

const getSafeRect = (): SafeRect => {
  const vw = window.innerWidth, vh = window.innerHeight;
  return { left: vw >= 900 ? 108 : 14, top: 18, right: vw - 16, bottom: vh - 66 };
};

const toRect = (r: DOMRect): Rect => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });

const clampBatchInto = (blocks: readonly HTMLElement[], safe: SafeRect): Rect[] => {
  // Phase 1 — READ ONLY: collect all rects before touching inline styles.
  const entries = blocks.map((b) => ({ b, r: b.getBoundingClientRect(), left: Number.parseFloat(b.style.left) || 0, top: Number.parseFloat(b.style.top) || 0 }));
  const out: Rect[] = [];
  // Phase 2 — WRITE ONLY: apply clamped positions and track updated rects without re-reading.
  const minL = 12, maxR = safe.right, minT = 12, maxB = safe.bottom;
  for (const { b, r, left, top } of entries) {
    if (r.width <= 10) continue;
    const dx = r.left < minL ? minL - r.left : r.right > maxR ? Math.max(minL - r.left, maxR - r.right) : 0;
    const dy = r.top < minT ? minT - r.top : r.bottom > maxB ? Math.max(minT - r.top, maxB - r.bottom) : 0;
    if (dx || dy) {
      b.style.left = `${Math.round(left + dx)}px`;
      b.style.top = `${Math.round(top + dy)}px`;
    }
    out.push({ left: r.left + dx, top: r.top + dy, right: r.right + dx, bottom: r.bottom + dy });
  }
  return out;
};

const placeBlock = (block: HTMLElement, p: Point): void => {
  block.style.left = `${p.x}px`; block.style.top = `${p.y}px`;
  block.style.zIndex = String(++canvasZ); block.dataset.deskPlaced = "1";
};

export function useDesktopCanvasLayout(hostRef: RefObject<HTMLDivElement | null>, active: boolean, code: string): void {
  const cascadeRef = useRef(0);
  useLayoutEffect(() => {
    if (!active || !hostRef.current) return;
    const host = hostRef.current, safe = getSafeRect();
    const safeW = Math.max(0, safe.right - safe.left), safeH = Math.max(0, safe.bottom - safe.top);
    const blocks = Array.from(host.querySelectorAll<HTMLElement>(".forma-surface > .forma-tool-block"));
    const alreadyPlaced = blocks.filter((b) => b.dataset.deskPlaced === "1");
    const fresh = blocks.filter((b) => b.dataset.deskPlaced !== "1");
    const clampPlaced = () => {
      const next = getSafeRect();
      clampBatchInto(Array.from(host.querySelectorAll<HTMLElement>('.forma-tool-block[data-desk-placed="1"]')), next);
    };
    const placedRects = clampBatchInto(alreadyPlaced, safe);
    const measure = (b: HTMLElement): Size => ({ w: Math.min(b.offsetWidth || 340, safeW), h: Math.min(b.offsetHeight || 300, safeH) });
    const newlyPlaced: HTMLElement[] = [];
    const remaining = [...fresh];
    if (alreadyPlaced.length === 0 && fresh.length >= 2 && fresh.length <= 3) {
      const sizes = fresh.map(measure);
      const totalW = sizes.reduce((sum, s) => sum + s.w, 0) + GAP * (fresh.length - 1);
      if (totalW <= safeW) {
        const maxH = Math.max(...sizes.map((s) => s.h));
        const y = safe.top + Math.max(0, (safeH - maxH) / 2);
        let cursor = safe.left + Math.max(0, (safeW - totalW) / 2);
        fresh.forEach((b, i) => {
          const s = sizes[i]!;
          const p = clampPoint(cursor, y, s, safe);
          placeBlock(b, p);
          placedRects.push({ left: p.x, top: p.y, right: p.x + s.w, bottom: p.y + s.h });
          newlyPlaced.push(b);
          cursor += s.w + GAP;
        });
        remaining.length = 0;
      }
    }
    const resolveNonOverlapping = (size: Size, othersEls: readonly HTMLElement[], othersRects: Rect[], safeBox: SafeRect): Point => {
      let p = computeDesktopSlot(size, othersRects, safeBox, cascadeRef.current++);
      const sW = Math.max(0, safeBox.right - safeBox.left), sH = Math.max(0, safeBox.bottom - safeBox.top);
      if (othersEls.length === 1 && othersRects.length === 1 && overlapArea(p, size, othersRects) > 0) {
        const first = othersEls[0]!, firstSize = { w: Math.min(first.offsetWidth || 340, sW), h: Math.min(first.offsetHeight || 300, sH) };
        const totalW = firstSize.w + GAP + size.w;
        if (totalW <= sW) {
          const leftX = safeBox.left + Math.max(0, Math.round((sW - totalW) / 2));
          const y = safeBox.top + Math.max(0, Math.round((sH - Math.max(firstSize.h, size.h)) / 2));
          const p0 = clampPoint(leftX, y, firstSize, safeBox);
          placeBlock(first, p0);
          othersRects[0] = { left: p0.x, top: p0.y, right: p0.x + firstSize.w, bottom: p0.y + firstSize.h };
          p = clampPoint(p0.x + firstSize.w + GAP, y, size, safeBox);
        }
      }
      return p;
    };
    for (const b of remaining) {
      const size = measure(b);
      const p = resolveNonOverlapping(size, alreadyPlaced, placedRects, safe);
      placeBlock(b, p);
      placedRects.push({ left: p.x, top: p.y, right: p.x + size.w, bottom: p.y + size.h });
      newlyPlaced.push(b);
    }
    let timer = 0;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && newlyPlaced.length > 0) {
      const tracked = new Map<HTMLElement, { w: number; h: number }>();
      ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (!(entry.target instanceof HTMLElement)) continue;
          const b = entry.target, prev = tracked.get(b) ?? { w: 0, h: 0 }, w = b.offsetWidth, h = b.offsetHeight, next = getSafeRect();
          const grew = (prev.w < 40 && w > 100) || w - prev.w > 32 || h - prev.h > 48;
          if (grew) {
            const otherEls: HTMLElement[] = [], others: Rect[] = [];
            for (const el of host.querySelectorAll<HTMLElement>('.forma-tool-block[data-desk-placed="1"]')) {
              if (el === b) continue;
              const r = el.getBoundingClientRect();
              if (r.width > 10) { otherEls.push(el); others.push(toRect(r)); }
            }
            const cur = toRect(b.getBoundingClientRect());
            const size: Size = { w: Math.min(w || 340, Math.max(0, next.right - next.left)), h: Math.min(h || 300, Math.max(0, next.bottom - next.top)) };
            if (prev.w < 40 || overlapArea({ x: cur.left, y: cur.top }, size, others) > 0) {
              placeBlock(b, resolveNonOverlapping(size, otherEls, others, next));
            } else clampBatchInto([b], next);
          } else clampBatchInto([b], next);
          tracked.set(b, { w, h });
        }
      });
      for (const b of newlyPlaced) { tracked.set(b, { w: b.offsetWidth, h: b.offsetHeight }); ro.observe(b); }
      timer = window.setTimeout(() => { ro?.disconnect(); ro = null; }, 1600);
    }
    window.addEventListener("resize", clampPlaced);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const block = target.closest<HTMLElement>(".forma-tool-block");
      if (block) block.style.zIndex = String(++canvasZ);
    };
    host.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.clearTimeout(timer); ro?.disconnect();
      window.removeEventListener("resize", clampPlaced);
      host.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [active, code, hostRef]);
}
