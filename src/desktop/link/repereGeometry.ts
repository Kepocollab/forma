/**
 * Where the repères of a linked window are drawn, in viewport pixels. Pure, so every rule
 * that keeps things inside the window and on screen is tested: pins never cover text or
 * leave their window, the bar respects zoom at every width, and the card avoids the
 * anchor, Trait's bar, Trait itself, and pins whatever the window's size or place.
 */
export interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export type MarkKind = "win" | "line" | "zone" | "el";
export interface MarkLayout {
  readonly kind: MarkKind;
  readonly mark: Box | null;
  readonly pin: { readonly x: number; readonly y: number } | null;
  readonly edge: "up" | "down" | null;
}
export interface Screen { readonly vw: number; readonly vh: number; readonly bottom: number }
export interface CardPlaceOptions {
  readonly trait?: Box | null;
  readonly dockScale?: number;
  readonly headOffset?: number;
  readonly marks?: readonly Box[];
}
export interface CardPlacement {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly arrow: number | null;
  readonly side: "right" | "left" | "over" | "sheet";
}

export const PIN = 22, HEAD = 42, CARD_W = 300, GAP = 14, DOCK_H = 44, EDGE = 12;
const DOCK_MIN_SCALE = 0.76, DOCK_MAX_SCALE = 1.18;
const EDGE_UP_PAD = 8, EDGE_DOWN_PAD = 9;
const HANDLE_CLEAR = 74, FOOTER_PAD = 30;
const ARROW_MIN = 18, ARROW_MIN_TIGHT = 14, ARROW_BOTTOM_PAD = 26;
/** `.trait-hit` (r=62) extends 22.1% of diameter past `.trait-fill` (r=43) on each side. */
const HIT_PAD_RATIO = (62 / 43 - 1) / 2;
const traitHitGap = (trait: Box, base: number): number => Math.max(base, Math.max(trait.w, trait.h) * HIT_PAD_RATIO + 2);

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
const clampDockScale = (s: number) => (Number.isFinite(s) ? Math.min(DOCK_MAX_SCALE, Math.max(DOCK_MIN_SCALE, s)) : 1);
const rectsHit = (a: Box, b: Box): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const overlapArea = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const expandBox = (b: Box, px: number, py = px): Box => ({ x: b.x - px, y: b.y - py, w: b.w + px * 2, h: b.h + py * 2 });

/** Intersects `W` with the visible viewport `{ 0..vw, 0..bottom }`; returns `null` when `< 40px` remains. */
export function clipBoxToScreen(W: Box, s: Screen): Box | null {
  const x0 = Math.max(0, W.x), y0 = Math.max(0, W.y);
  const x1 = Math.min(s.vw, W.x + W.w), y1 = Math.min(s.bottom, W.y + W.h);
  const w = x1 - x0, h = y1 - y0;
  return w >= 40 && h >= 40 ? { x: x0, y: y0, w, h } : null;
}

/** Exact visual rect of `.rp-dock` under CSS `scale: var(--bubble-zoom)` with `transform-origin: 50% 50%`. */
export function dockVisualBox(dock: Box, bubbleScale = 1): Box {
  const sc = clampDockScale(bubbleScale);
  const visW = dock.w * sc, visH = dock.h * sc;
  return { x: dock.x - (visW - dock.w) / 2, y: dock.y - (visH - dock.h) / 2, w: visW, h: visH };
}

/** Safe `--rp-arrow` vertical offset on a side card; returns `null` while the card is too short (< 40px). */
export function arrowOffset(anchor: Box, cardY: number, cardH: number): number | null {
  if (!Number.isFinite(cardH) || cardH < 40) return null;
  const mid = anchor.y + Math.min(Math.max(0, anchor.h), 44) / 2;
  const lo = cardH >= 44 ? ARROW_MIN : ARROW_MIN_TIGHT;
  return clamp(mid - cardY - 6, lo, Math.max(lo, cardH - ARROW_BOTTOM_PAD));
}

/** What kind of place it is, from its visible shape: the whole window, a line, a passage, or one element. */
export function markKind(isWin: boolean, r: Box, W: Box, field: boolean): MarkKind {
  if (isWin || r.w <= 0 || r.h <= 0 || W.w <= 0 || W.h <= 0) return "win";
  if (field) return "el";
  const visW = Math.min(r.x + r.w, W.x + W.w) - Math.max(r.x, W.x);
  const w = visW > 0 ? visW : r.w;
  const spanMin = Math.min(260, W.w * 0.55);
  if (r.h <= 40 && w >= spanMin && w / r.h >= 4) return "line";
  if (r.h > 40 && w >= spanMin) return "zone";
  return "el";
}

export function markLayout(kind: MarkKind, r: Box, W: Box, headOffset = HEAD): MarkLayout {
  if (kind === "win") return { kind, mark: null, pin: null, edge: null };
  const head = Math.max(HEAD, headOffset);
  if (W.w < PIN + 8 || W.h < head + PIN + 6) return { kind, mark: null, pin: null, edge: null };
  const left = W.x + 4, right = W.x + W.w - PIN - 4;
  const top = W.y + head + 2, bottom = W.y + W.h - PIN - 4;
  const edgeTop = Math.min(bottom, W.y + head + EDGE_UP_PAD);
  const edgeBottom = Math.max(edgeTop, W.y + W.h - PIN - EDGE_DOWN_PAD);
  // Scrolled out of the window (or only a thin sliver left): wait cleanly at the edge with chevron room.
  const wait = Math.max(left, right - PIN - 8);
  const viewTop = W.y + head, viewBot = W.y + W.h;
  const minVisH = Math.min(18, Math.max(8, r.h * 0.45));
  if (r.y + r.h <= viewTop + minVisH) return { kind, mark: null, pin: { x: wait, y: edgeTop }, edge: "up" };
  if (r.y >= viewBot - minVisH) return { kind, mark: null, pin: { x: wait, y: edgeBottom }, edge: "down" };
  if (r.w <= 0 || r.h <= 0 || r.x + r.w <= W.x + 4 || r.x >= W.x + W.w - 4) return { kind, mark: null, pin: null, edge: null };

  const y0 = Math.max(r.y, viewTop), y1 = Math.min(r.y + r.h, viewBot);
  const mh = Math.max(0, y1 - y0);
  const x0 = Math.max(r.x - 4, W.x + 2), x1 = Math.min(r.x + r.w + 4, W.x + W.w - 2);
  const mw = Math.max(0, x1 - x0);
  const midPinY = clamp((y0 + y1) / 2 - PIN / 2, top, bottom);

  if (kind === "line") {
    const mark: Box = { x: x0, y: y0, w: mw, h: mh };
    if (x1 + 6 <= right) return { kind, mark, pin: { x: x1 + 6, y: midPinY }, edge: null };
    if (r.x - PIN - 6 >= left) return { kind, mark, pin: { x: r.x - PIN - 6, y: midPinY }, edge: null };
    if (y0 - PIN - 2 >= top) return { kind, mark, pin: { x: right, y: y0 - PIN - 2 }, edge: null };
    if (y1 + 2 <= bottom) return { kind, mark, pin: { x: right, y: y1 + 2 }, edge: null };
    return { kind, mark, pin: { x: right, y: midPinY }, edge: null };
  }
  if (kind === "zone") {
    const bx = clamp(r.x - 10, W.x + 5, Math.max(W.x + 5, W.x + W.w - 8));
    const mark: Box = { x: bx, y: y0, w: 3, h: mh };
    const topPinY = clamp(y0, top, bottom);
    if (r.x - W.x >= PIN + 8) return { kind, mark, pin: { x: clamp(bx - PIN / 2 + 1, left, r.x - PIN - 4), y: topPinY }, edge: null };
    if (r.x + r.w + 6 <= right) return { kind, mark, pin: { x: clamp(r.x + r.w + 6, left, right), y: topPinY }, edge: null };
    if (y0 - PIN - 3 >= top) return { kind, mark, pin: { x: clamp(x1 - PIN, left, right), y: y0 - PIN - 3 }, edge: null };
    if (y1 + 3 <= bottom) return { kind, mark, pin: { x: clamp(x1 - PIN, left, right), y: y1 + 3 }, edge: null };
    return { kind, mark, pin: { x: right, y: top }, edge: null };
  }
  const e0 = Math.max(r.y - 3, viewTop), e1 = Math.min(r.y + r.h + 3, viewBot);
  const mark: Box = { x: x0, y: e0, w: mw, h: Math.max(0, e1 - e0) };
  const elMidY = clamp((e0 + e1) / 2 - PIN / 2, top, bottom);
  // On narrow windows (<500px), put pins above compact grid/shortcut elements so side-right never covers neighbor labels.
  if (W.w < 500 && r.w <= 130 && r.h <= 100 && e0 - PIN - 3 >= top) {
    return { kind, mark, pin: { x: clamp(r.x + r.w - PIN, left, right), y: e0 - PIN - 3 }, edge: null };
  }
  // Prefer exterior spots around every element/button/checkbox so the pin never blocks clicks or text.
  if (x1 + 4 <= right) return { kind, mark, pin: { x: x1 + 4, y: elMidY }, edge: null };
  if (x0 - PIN - 4 >= left) return { kind, mark, pin: { x: x0 - PIN - 4, y: elMidY }, edge: null };
  if (e0 - PIN - 3 >= top) return { kind, mark, pin: { x: clamp(x1 - PIN, left, right), y: e0 - PIN - 3 }, edge: null };
  if (e1 + 3 <= bottom) return { kind, mark, pin: { x: clamp(x1 - PIN, left, right), y: e1 + 3 }, edge: null };
  return { kind, mark, pin: { x: clamp(x1 - PIN - 2, left, right), y: clamp(e0 + 2, top, bottom) }, edge: null };
}

/**
 * The linked prompt bar: stays attached right next to Trait (above its head when room allows,
 * otherwise beside Trait's body on the side with more space) instead of detaching to the bottom.
 * Scales safely with Trait's size (`bubbleScale`) and never overflows even at `< 640px`.
 */
export function dockPlace(W: Box, s: Screen, trait?: Box | null, bubbleScale = 1, headClear = 0): Box {
  const narrow = s.vw < 640;
  const sc = clampDockScale(bubbleScale);
  const effScale = narrow ? Math.max(1, sc) : sc;
  const maxVisW = Math.max(120, s.vw - 2 * EDGE);
  const w = narrow ? Math.floor(maxVisW / effScale) : clamp(Math.min(W.w, 420), 310, Math.min(430, maxVisW));
  const visW = w * effScale, visH = DOCK_H * effScale;
  const halfDX = (visW - w) / 2, halfDY = (visH - DOCK_H) / 2;
  const minX = EDGE + halfDX, maxX = Math.max(minX, s.vw - w - EDGE - halfDX);
  const minY = EDGE + halfDY, maxY = Math.max(minY, s.bottom - DOCK_H - 8 - halfDY);
  const handleMaxY = Math.max(minY, s.vh - HANDLE_CLEAR - DOCK_H - halfDY);
  const capY = (x: number): number => (x + w + halfDX > s.vw - HANDLE_CLEAR && s.vh > HANDLE_CLEAR + DOCK_H ? Math.min(maxY, handleMaxY) : maxY);
  if (trait && trait.w > 8 && trait.h > 8) {
    const cx = trait.x + trait.w / 2;
    const xCentered = clamp(cx - w / 2, minX, maxX);
    const baseGap = traitHitGap(trait, 10);
    const aboveGap = baseGap + Math.max(0, Number.isFinite(headClear) ? headClear : 0);
    const aboveY = trait.y - aboveGap - (DOCK_H + visH) / 2;
    if (aboveY - halfDY >= EDGE) return { x: xCentered, y: Math.min(aboveY, capY(xCentered)), w, h: DOCK_H };
    const gapX = traitHitGap(trait, 12) + halfDX;
    const leftX = trait.x - gapX - w;
    const rightX = trait.x + trait.w + gapX;
    if (!narrow) {
      const fitsLeft = leftX - halfDX >= EDGE;
      const fitsRight = rightX + w + halfDX <= s.vw - EDGE;
      if (fitsLeft && (!fitsRight || trait.x >= s.vw - (trait.x + trait.w))) return { x: leftX, y: clamp(trait.y + (trait.h - DOCK_H) / 2, minY, capY(leftX)), w, h: DOCK_H };
      if (fitsRight) return { x: rightX, y: clamp(trait.y + (trait.h - DOCK_H) / 2, minY, capY(rightX)), w, h: DOCK_H };
    }
    const belowY = clamp(trait.y + trait.h + baseGap + halfDY, minY, capY(xCentered));
    return { x: xCentered, y: belowY, w, h: DOCK_H };
  }
  const x = narrow ? clamp((s.vw - w) / 2, minX, maxX) : clamp(W.x + (W.w - w) / 2, minX, maxX);
  const y = clamp(W.y - visH - 10 + halfDY, minY, capY(x));
  return { x, y, w, h: DOCK_H };
}

/**
 * The card beside the window, level with the place it talks about: right if clear, else left,
 * else over the window avoiding the anchor, Trait's scaled bar, Trait itself, and pins.
 * On narrow screens (`< 640px`), it is a sheet clearing both the bar and the launcher pill.
 */
export function cardPlace(
  W: Box,
  anchor: Box,
  h: number,
  dock: Box,
  s: Screen,
  pins?: readonly { readonly x: number; readonly y: number }[],
  opts?: CardPlaceOptions,
): CardPlacement {
  const visDock = dockVisualBox(dock, opts?.dockScale ?? 1);
  const dockPad = expandBox(visDock, 6);
  const traitPad = opts?.trait && opts.trait.w > 8 && opts.trait.h > 8 ? expandBox(opts.trait, traitHitGap(opts.trait, 6)) : null;
  const pinBoxes: Box[] = (pins ?? []).map((p) => ({ x: p.x - 4, y: p.y - 4, w: PIN + 8, h: PIN + 8 }));
  const markBoxes: readonly Box[] = opts?.marks ?? [];
  const obsHit = (b: Box) => overlapArea(b, dockPad) + (traitPad ? overlapArea(b, traitPad) : 0);
  const marksHit = (b: Box) => markBoxes.reduce((a, m) => a + overlapArea(b, m), 0);
  const countPinHits = (b: Box) => pinBoxes.reduce((n, p) => n + (rectsHit(b, p) ? 1 : 0), 0);
  if (s.vw < 640) {
    const w = Math.max(120, s.vw - 2 * EDGE);
    const baseBot = Math.min(s.bottom - 8, s.vh > 140 ? s.vh - HANDLE_CLEAR : s.bottom - 8);
    const dockLow = visDock.y > s.bottom / 2;
    const maxY = dockLow ? Math.min(baseBot, visDock.y - 8) : baseBot;
    const minY = !dockLow ? Math.max(EDGE, visDock.y + visDock.h + 8) : EDGE;
    if (h > maxY - minY) return { x: EDGE, y: clamp(minY, EDGE, Math.max(EDGE, baseBot - h)), w, arrow: null, side: "sheet" };
    const prefY = clamp(maxY - h, minY, maxY - h);
    const ys = [prefY, minY];
    for (const p of pinBoxes) ys.push(clamp(p.y - h - 6, minY, maxY - h), clamp(p.y + p.h + 6, minY, maxY - h));
    let bestY = prefY, best = { obs: Infinity, pins: Infinity, anc: Infinity, dist: Infinity };
    for (const cy of ys) {
      const box: Box = { x: EDGE, y: cy, w, h };
      const cs = { obs: obsHit(box), pins: countPinHits(box), anc: overlapArea(box, anchor) + marksHit(box), dist: Math.abs(cy - prefY) };
      if (cs.obs < best.obs || (cs.obs === best.obs && cs.pins < best.pins) || (cs.obs === best.obs && cs.pins === best.pins && cs.anc < best.anc) || (cs.obs === best.obs && cs.pins === best.pins && cs.anc === best.anc && cs.dist < best.dist)) {
        bestY = cy; best = cs;
      }
    }
    return { x: EDGE, y: bestY, w, arrow: null, side: "sheet" };
  }
  const w = CARD_W, mid = anchor.y + Math.min(Math.max(0, anchor.h), 44) / 2;
  const maxScreenY = Math.max(EDGE, s.bottom - h - 8);
  const maxYFor = (x: number): number => (x + w > s.vw - HANDLE_CLEAR && s.vh > HANDLE_CLEAR + EDGE ? Math.min(maxScreenY, Math.max(EDGE, s.vh - HANDLE_CLEAR - h)) : maxScreenY);
  const head = Math.max(HEAD, opts?.headOffset ?? HEAD);
  const pickSideY = (x: number): { y: number; blocked: number } => {
    const capY = maxYFor(x), ideal = clamp(mid - 26, EDGE, capY);
    const ys = [ideal, dockPad.y - h - 8, dockPad.y + dockPad.h + 8];
    if (traitPad) ys.push(traitPad.y - h - 8, traitPad.y + traitPad.h + 8);
    let bestY = ideal, bestBlocked = Infinity, bestDist = Infinity;
    for (const rawY of ys) {
      const cy = clamp(rawY, EDGE, capY);
      const b = obsHit({ x, y: cy, w, h });
      const d = Math.abs(cy - ideal);
      if (b < bestBlocked || (b === bestBlocked && d < bestDist)) { bestY = cy; bestBlocked = b; bestDist = d; }
    }
    return { y: bestY, blocked: bestBlocked };
  };
  const rx = W.x + W.w + GAP, lx = W.x - GAP - w;
  const sides: Array<{ x: number; side: "right" | "left"; y: number; blocked: number }> = [];
  if (rx + w <= s.vw - EDGE) sides.push({ x: rx, side: "right", ...pickSideY(rx) });
  if (lx >= EDGE) sides.push({ x: lx, side: "left", ...pickSideY(lx) });
  const clearSide = sides.find((c) => c.blocked === 0);
  if (clearSide) return { x: clearSide.x, y: clearSide.y, w, arrow: arrowOffset(anchor, clearSide.y, h), side: clearSide.side };

  const rightX = clamp(W.x + W.w - w - EDGE, EDGE, s.vw - w - EDGE);
  const leftX = clamp(W.x + EDGE, EDGE, s.vw - w - EDGE);
  const topYFor = (x: number): number => Math.min(Math.max(EDGE, W.y + head + 8), maxYFor(x));
  const footerPad = W.h >= head + h + 46 ? FOOTER_PAD : 12;
  const botY = (x: number): number => {
    const capY = maxYFor(x), ty = topYFor(x);
    const overlapsDockX = x < visDock.x + visDock.w + 6 && x + w > visDock.x - 6;
    const dockFloor = overlapsDockX && visDock.y > s.bottom / 2 ? visDock.y - h - 12 : capY;
    return clamp(Math.min(W.y + W.h - h - footerPad, dockFloor, capY), ty, capY);
  };
  const raw: Array<readonly [number, number, 0 | 1 | 2]> = [
    [rightX, botY(rightX), 0], [leftX, botY(leftX), 0],
    [rightX, clamp(anchor.y - h - 10, topYFor(rightX), maxYFor(rightX)), 1], [leftX, clamp(anchor.y - h - 10, topYFor(leftX), maxYFor(leftX)), 1],
    [rightX, clamp(anchor.y + anchor.h + 10, topYFor(rightX), maxYFor(rightX)), 1], [leftX, clamp(anchor.y + anchor.h + 10, topYFor(leftX), maxYFor(leftX)), 1],
  ];
  for (const x of [rightX, leftX]) {
    const ty = topYFor(x), capY = maxYFor(x);
    for (const p of pinBoxes) {
      if (x < p.x + p.w && x + w > p.x) raw.push([x, clamp(p.y - h - 6, ty, capY), 1], [x, clamp(p.y + p.h + 6, ty, capY), 1]);
    }
  }
  const axL = anchor.x - w - 12, axR = anchor.x + anchor.w + 12;
  if (axL >= EDGE) raw.push([axL, clamp(mid - 26, topYFor(axL), maxYFor(axL)), 1]);
  if (axR + w <= s.vw - EDGE) raw.push([axR, clamp(mid - 26, topYFor(axR), maxYFor(axR)), 1]);
  raw.push([rightX, topYFor(rightX), 2], [leftX, topYFor(leftX), 2]);
  const seen = new Set<string>();
  const cands = raw.filter(([cx, cy]) => { const k = `${Math.round(cx)},${Math.round(cy)}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const score = (x: number, y: number, tier: 0 | 1 | 2) => {
    const box: Box = { x, y, w, h };
    const pinsHit = countPinHits(box);
    const anc = overlapArea(box, anchor) + marksHit(box);
    const effTier = tier === 0 ? 0 : y <= topYFor(x) + 1 ? 2 : 1;
    const dist = Math.hypot(x + w / 2 - (anchor.x + anchor.w / 2), y + h / 2 - (anchor.y + anchor.h / 2));
    return { obs: obsHit(box), anc, pinsHit, tier: effTier, dist };
  };
  let best = cands[0]!, bs = score(best[0], best[1], best[2]);
  for (let i = 1; i < cands.length; i++) {
    const c = cands[i]!, cs = score(c[0], c[1], c[2]);
    const better =
      cs.obs < bs.obs ||
      (cs.obs === bs.obs && cs.anc < bs.anc) ||
      (cs.obs === bs.obs && cs.anc === bs.anc && cs.pinsHit < bs.pinsHit) ||
      (cs.obs === bs.obs && cs.anc === bs.anc && cs.pinsHit === bs.pinsHit && cs.tier < bs.tier) ||
      (cs.obs === bs.obs && cs.anc === bs.anc && cs.pinsHit === bs.pinsHit && cs.tier === bs.tier && cs.dist < bs.dist);
    if (better) { best = c; bs = cs; }
  }
  if (sides.length && bs.obs > 0) {
    const fallbackSide = sides.reduce((a, b) => (b.blocked < a.blocked ? b : a));
    if (fallbackSide.blocked <= bs.obs) {
      return { x: fallbackSide.x, y: fallbackSide.y, w, arrow: arrowOffset(anchor, fallbackSide.y, h), side: fallbackSide.side };
    }
  }
  return { x: best[0], y: best[1], w, arrow: null, side: "over" };
}
