/**
 * Where the repères of a linked window are drawn, in viewport pixels. Pure, so every rule
 * that keeps things inside the window and on screen is tested: a pin never leaves its
 * window, the card and the bar never leave the screen, whatever the window's size or place.
 */
export interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export type MarkKind = "win" | "line" | "zone" | "el";
export interface MarkLayout { readonly kind: MarkKind; readonly mark: Box | null; readonly pin: { readonly x: number; readonly y: number } | null; readonly edge: "up" | "down" | null }

export const PIN = 22, HEAD = 42, CARD_W = 300, GAP = 14, DOCK_H = 44, EDGE = 12;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** What kind of place it is, from its shape: the whole window, a line, a passage, or one element. */
export function markKind(isWin: boolean, r: Box, W: Box, field: boolean): MarkKind {
  if (isWin) return "win";
  if (field || r.w < W.w * 0.55) return "el";
  return r.h <= 34 ? "line" : "zone";
}

export function markLayout(kind: MarkKind, r: Box, W: Box, headOffset = HEAD): MarkLayout {
  const head = Math.max(HEAD, headOffset);
  const left = W.x + 4, right = W.x + W.w - PIN - 4, top = W.y + head + 2, bottom = W.y + W.h - PIN - 4;
  // The whole window: answered cleanly in the card without slapping a stray pin on the tab bar.
  if (kind === "win") return { kind, mark: null, pin: null, edge: null };
  // Scrolled out of the window: the pin waits at the edge it is beyond (one step in from the
  // column of line pins, so it never sits on a visible one); the mark is not drawn.
  const wait = Math.max(left, right - PIN - 8);
  if (r.y + r.h < top + 4) return { kind, mark: null, pin: { x: wait, y: top }, edge: "up" };
  if (r.y > W.y + W.h - 8) return { kind, mark: null, pin: { x: wait, y: bottom }, edge: "down" };
  const y0 = Math.max(r.y, W.y + head), y1 = Math.min(r.y + r.h, W.y + W.h);
  if (kind === "line") {
    const x0 = Math.max(r.x - 4, W.x + 2), x1 = Math.min(r.x + r.w + 4, W.x + W.w - 2);
    return { kind, mark: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, pin: { x: clamp(x1 + 6, left, right), y: clamp((y0 + y1) / 2 - PIN / 2, top, bottom) }, edge: null };
  }
  if (kind === "zone") {
    const bx = Math.max(r.x - 10, W.x + 5);
    return { kind, mark: { x: bx, y: y0, w: 3, h: y1 - y0 }, pin: { x: clamp(bx - PIN / 2 + 1, left, right), y: clamp(y0 - 8, top, bottom) }, edge: null };
  }
  const x0 = Math.max(r.x - 4, W.x + 2), x1 = Math.min(r.x + r.w + 4, W.x + W.w - 2);
  const e0 = Math.max(r.y - 3, W.y + head), e1 = Math.min(r.y + r.h + 3, W.y + W.h - 2);
  return { kind, mark: { x: x0, y: e0, w: x1 - x0, h: Math.max(0, e1 - e0) }, pin: { x: clamp(x1 - PIN / 2 - 2, left, right), y: clamp(e0 - PIN / 2 - 1, top, bottom) }, edge: null };
}

export interface Screen { readonly vw: number; readonly vh: number; readonly bottom: number }

/**
 * The linked prompt bar: stays attached right next to Trait (above its head when room allows,
 * otherwise beside Trait's body on the side with more space) instead of detaching to the bottom.
 * Scales smoothly with Trait's size (`bubbleScale`). Falls back to window-top if Trait is absent.
 */
export function dockPlace(W: Box, s: Screen, trait?: Box | null, bubbleScale = 1): Box {
  const narrow = s.vw < 640;
  const w = narrow ? s.vw - 2 * EDGE : clamp(Math.min(W.w, 420), 310, Math.min(430, s.vw - 2 * EDGE));
  const sc = narrow ? 1 : Math.max(0.76, Math.min(1.18, bubbleScale));
  const visW = w * sc, visH = DOCK_H * sc;
  if (trait && trait.w > 8 && trait.h > 8) {
    const cx = trait.x + trait.w / 2;
    const xCentered = clamp(cx - w / 2, EDGE + (visW - w) / 2, s.vw - w - EDGE - (visW - w) / 2);
    const aboveY = trait.y - visH - 10 - (DOCK_H - visH) / 2;
    if (aboveY >= EDGE) return { x: xCentered, y: aboveY, w, h: DOCK_H };
    const gapX = 12 + (visW - w) / 2;
    const leftX = trait.x - gapX - w;
    const rightX = trait.x + trait.w + gapX;
    const midY = clamp(trait.y + (trait.h - DOCK_H) / 2, EDGE, s.bottom - DOCK_H - 8);
    if (!narrow) {
      const fitsLeft = leftX - (visW - w) / 2 >= EDGE;
      const fitsRight = rightX + w + (visW - w) / 2 <= s.vw - EDGE;
      if (fitsLeft && (!fitsRight || trait.x >= s.vw - (trait.x + trait.w))) return { x: leftX, y: midY, w, h: DOCK_H };
      if (fitsRight) return { x: rightX, y: midY, w, h: DOCK_H };
    }
    const belowY = clamp(trait.y + trait.h + 10, EDGE, s.bottom - DOCK_H - 8);
    return { x: xCentered, y: belowY, w, h: DOCK_H };
  }
  const x = narrow ? EDGE : clamp(W.x + (W.w - w) / 2, EDGE, s.vw - w - EDGE);
  const y = clamp(W.y - DOCK_H - 10, EDGE, s.bottom - DOCK_H - 8);
  return { x, y, w, h: DOCK_H };
}

/**
 * The card beside the window, level with the place it talks about: right if there is room,
 * else left, else over the window, just above or below the place so it never hides it.
 * It never covers the bar and never leaves the screen. On a phone it is a sheet above the bar.
 */
export function cardPlace(W: Box, anchor: Box, h: number, dock: Box, s: Screen, pins?: readonly { readonly x: number; readonly y: number }[]): { x: number; y: number; w: number; arrow: number | null; side: "right" | "left" | "over" | "sheet" } {
  if (s.vw < 640) { const w = s.vw - 2 * EDGE; return { x: EDGE, y: clamp(s.bottom - h - 8, EDGE, s.bottom), w, arrow: null, side: "sheet" }; }
  const w = CARD_W, mid = anchor.y + Math.min(anchor.h, 44) / 2;
  const dockLow = dock.y > s.bottom / 2;
  const floor = (x: number) => (dockLow && x < dock.x + dock.w && x + w > dock.x ? Math.min(s.bottom, dock.y) : s.bottom) - h - 8;
  const level = (x: number) => clamp(mid - 26, EDGE, floor(x));
  const arrowAt = (y: number) => clamp(mid - y - 6, 14, h - 26);
  const rx = W.x + W.w + GAP, lx = W.x - GAP - w;
  if (rx + w <= s.vw - EDGE) { const y = level(rx); return { x: rx, y, w, arrow: arrowAt(y), side: "right" }; }
  if (lx >= EDGE) { const y = level(lx); return { x: lx, y, w, arrow: arrowAt(y), side: "left" }; }
  // Over a wide/maximized window: prefer a corner free of the anchor, Trait's dock, AND visible pins.
  const rightX = clamp(W.x + W.w - w - EDGE, EDGE, s.vw - w - EDGE);
  const leftX = clamp(W.x + EDGE, EDGE, s.vw - w - EDGE);
  const topY = Math.max(EDGE, W.y + HEAD + 8);
  const botLimit = dockLow ? Math.min(dock.y - h - 12, W.y + W.h - h - 12) : W.y + W.h - h - 12;
  const botY = (x: number) => clamp(botLimit, topY, floor(x));
  const hits = (x: number, y: number, b: Box) => x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y;
  const pinHits = (x: number, y: number) => (pins ?? []).reduce((n, p) => n + (hits(x, y, { x: p.x - 4, y: p.y - 4, w: PIN + 8, h: PIN + 8 }) ? 1 : 0), 0);
  const free = (x: number, y: number) => !hits(x, y, anchor) && !hits(x, y, dock);
  const candidates: ReadonlyArray<readonly [number, number]> = [
    [rightX, botY(rightX)],
    [leftX, botY(leftX)],
    [rightX, clamp(anchor.y - h - 10, EDGE, floor(rightX))],
    [leftX, clamp(anchor.y - h - 10, EDGE, floor(leftX))],
  ];
  const valid = candidates.filter(([cx, cy]) => free(cx, cy));
  if (valid.length) {
    let best = valid[0]!, bestHits = pinHits(best[0], best[1]);
    for (let i = 1; i < valid.length && bestHits > 0; i++) {
      const c = valid[i]!, hCount = pinHits(c[0], c[1]);
      if (hCount < bestHits) { best = c; bestHits = hCount; }
    }
    return { x: best[0], y: best[1], w, arrow: null, side: "over" };
  }
  return { x: rightX, y: botY(rightX), w, arrow: null, side: "over" };
}
