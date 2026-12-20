import { describe, expect, it } from "vitest";
import { ZOOM_STEPS, bubbleScaleForZoom } from "@/components/companion/trait/avatarZoom";
import { arrowOffset, cardPlace, clipBoxToScreen, dockPlace, dockVisualBox, EDGE, HEAD, markKind, markLayout, PIN, type Box } from "./repereGeometry";

const W: Box = { x: 100, y: 100, w: 500, h: 360 };
const screen = { vw: 1440, vh: 900, bottom: 852 };
const inside = (p: { x: number; y: number }, win: Box = W) =>
  p.x >= win.x && p.x + PIN <= win.x + win.w && p.y >= win.y && p.y + PIN <= win.y + win.h;
const hits = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const pinBox = (p: { x: number; y: number }): Box => ({ x: p.x, y: p.y, w: PIN, h: PIN });
const traitHitBox = (t: Box): Box => {
  const r = (Math.max(t.w, t.h) / 2) * (62 / 43), cx = t.x + t.w / 2, cy = t.y + t.h / 2;
  return { x: cx - r, y: cy - r, w: r * 2, h: r * 2 };
};

describe("repère geometry", () => {
  it("names the place from its visible shape and guards degenerate boxes", () => {
    expect(markKind(true, W, W, false)).toBe("win");
    expect(markKind(false, { x: 110, y: 200, w: 0, h: 24 }, W, false)).toBe("win");
    expect(markKind(false, { x: 110, y: 200, w: 480, h: 24 }, W, false)).toBe("line");
    expect(markKind(false, { x: 110, y: 200, w: 480, h: 70 }, W, false)).toBe("zone");
    expect(markKind(false, { x: 110, y: 200, w: 120, h: 30 }, W, false)).toBe("el");
    expect(markKind(false, { x: 110, y: 200, w: 480, h: 30 }, W, true)).toBe("el");
    // Wide viewport short line, tall narrow column, and single-line large heading.
    const wide: Box = { x: 0, y: 0, w: 1440, h: 900 };
    expect(markKind(false, { x: 40, y: 120, w: 450, h: 24 }, wide, false)).toBe("line");
    expect(markKind(false, { x: 40, y: 120, w: 320, h: 180 }, { x: 0, y: 0, w: 1280, h: 800 }, false)).toBe("zone");
    expect(markKind(false, { x: 40, y: 120, w: 600, h: 38 }, { x: 0, y: 0, w: 1280, h: 800 }, false)).toBe("line");
    expect(markKind(false, { x: 40, y: 120, w: 200, h: 36 }, { x: 0, y: 0, w: 420, h: 700 }, false)).toBe("el");
  });

  it("keeps every pin inside its window and never puts a corner pin on whole-window marks", () => {
    const rects: Box[] = [{ x: 96, y: 140, w: 510, h: 20 }, { x: 560, y: 450, w: 60, h: 30 }, { x: 101, y: 135, w: 40, h: 20 }, { x: 102, y: 300, w: 496, h: 90 }];
    for (const r of rects) {
      for (const kind of ["line", "zone", "el"] as const) {
        const p = markLayout(kind, r, W).pin;
        expect(p !== null && inside(p)).toBe(true);
      }
    }
    expect(markLayout("win", W, W)).toEqual({ kind: "win", mark: null, pin: null, edge: null });
    // Tiny/collapsed windows never emit escaped pins or negative dimensions.
    expect(markLayout("line", { x: 10, y: 10, w: 30, h: 20 }, { x: 0, y: 0, w: 40, h: 50 })).toEqual({ kind: "line", mark: null, pin: null, edge: null });
    expect(markLayout("el", { x: 10, y: 10, w: 10, h: 10 }, { x: 0, y: 0, w: 24, h: 200 })).toEqual({ kind: "el", mark: null, pin: null, edge: null });
  });

  it("keeps line, zone, and element pins clear of text and clickable controls", () => {
    const fullLine: Box = { x: 112, y: 200, w: 476, h: 24 };
    const lp = markLayout("line", fullLine, W).pin!;
    expect(inside(lp)).toBe(true);
    expect(hits(pinBox(lp), fullLine)).toBe(false);

    const leftZone: Box = { x: 112, y: 220, w: 476, h: 80 };
    const zp = markLayout("zone", leftZone, W).pin!;
    expect(inside(zp)).toBe(true);
    expect(hits(pinBox(zp), leftZone)).toBe(false);

    const gutterZone: Box = { x: 136, y: 220, w: 420, h: 80 };
    const gzp = markLayout("zone", gutterZone, W).pin!;
    expect(gzp.x + PIN).toBeLessThanOrEqual(gutterZone.x - 4);
    expect(gzp.y).toBeGreaterThanOrEqual(gutterZone.y);

    const tinyBtn: Box = { x: 200, y: 200, w: 20, h: 20 }, checkbox: Box = { x: 200, y: 240, w: 16, h: 16 }, rightBtn: Box = { x: 460, y: 200, w: 120, h: 30 };
    for (const el of [tinyBtn, checkbox, rightBtn]) {
      const ep = markLayout("el", el, W).pin!;
      expect(inside(ep) && !hits(pinBox(ep), el)).toBe(true);
    }
    const wideLine = markLayout("line", { x: 120, y: 200, w: 300, h: 20 }, { x: 100, y: 100, w: 900, h: 500 });
    expect(wideLine.pin!.x).toBeLessThan(460);
  });

  it("clips marks safely, reserves edge chevron room, and catches partial slivers", () => {
    const m = markLayout("el", { x: 80, y: 120, w: 600, h: 400 }, W).mark!;
    expect(m.x >= W.x && m.x + m.w <= W.x + W.w && m.y >= W.y && m.y + m.h <= W.y + W.h).toBe(true);
    // Horizontally offscreen blocks produce no negative mark widths or outside zone bars.
    for (const kind of ["line", "zone", "el"] as const) {
      expect(markLayout(kind, { x: 900, y: 200, w: 120, h: 60 }, W).mark).toBeNull();
      expect(markLayout(kind, { x: -200, y: 200, w: 120, h: 60 }, W).mark).toBeNull();
    }
    // Partial top/bottom slivers wait at the edge instead of letting a pin cover the slice.
    const topSliver = markLayout("el", { x: 140, y: 120, w: 120, h: 40 }, W);
    const botSliver = markLayout("el", { x: 140, y: 450, w: 120, h: 40 }, W);
    expect(topSliver.edge).toBe("up");
    expect(botSliver.edge).toBe("down");
    expect(topSliver.pin!.y).toBeGreaterThanOrEqual(W.y + HEAD + 8);
    expect(botSliver.pin!.y + PIN).toBeLessThanOrEqual(W.y + W.h - 9);
    // Far scrolled pins stay inside and respect custom headOffset.
    for (const kind of ["line", "zone", "el"] as const) {
      const above = markLayout(kind, { x: 110, y: -4000, w: 480, h: 24 }, W);
      const below = markLayout(kind, { x: 110, y: 4000, w: 480, h: 24 }, W);
      expect(above).toMatchObject({ edge: "up", mark: null });
      expect(below).toMatchObject({ edge: "down", mark: null });
      expect(above.pin !== null && below.pin !== null && inside(above.pin) && inside(below.pin)).toBe(true);
      expect(above.pin!.x).toBe(below.pin!.x);
      expect(above.pin!.y).toBeGreaterThanOrEqual(W.y + HEAD + 8);
      expect(below.pin!.y).toBeGreaterThan(W.y + W.h - PIN - 12);
    }
    const chromeUp = markLayout("el", { x: 110, y: -400, w: 200, h: 100 }, W, 92);
    expect(chromeUp.edge).toBe("up");
    expect(chromeUp.pin!.y).toBeGreaterThanOrEqual(W.y + 92 + 8);
  });

  it("attaches dock cleanly across all Trait zooms (0.7x..1.45x) on desktop and narrow 420px", () => {
    const perched: Box = { x: 420, y: 120, w: 60, h: 60 };
    const above = dockPlace(W, screen, perched, 1);
    expect(above.y + above.h).toBeLessThanOrEqual(perched.y);
    const high: Box = { x: 700, y: 18, w: 60, h: 60 };
    const beside = dockPlace({ x: 0, y: 0, w: screen.vw, h: screen.bottom }, screen, high, 0.8);
    expect(beside.y).toBeLessThan(120);
    expect(beside.x + beside.w * (1 + 0.8) / 2).toBeLessThanOrEqual(high.x);

    const phone390 = { vw: 390, vh: 844, bottom: 796 };
    const pd = dockPlace({ x: 0, y: 80, w: 390, h: 500 }, phone390);
    expect(pd).toMatchObject({ x: 12, w: 366 });
    expect(cardPlace({ x: 0, y: 80, w: 390, h: 500 }, { x: 10, y: 200, w: 50, h: 20 }, 200, pd, phone390)).toMatchObject({ side: "sheet", w: 366 });

    const phone420 = { vw: 420, vh: 844, bottom: 796 };
    for (const z of ZOOM_STEPS) {
      const sc = bubbleScaleForZoom(z);
      const half = Math.round(28 * z);
      const traitSpots: Box[] = [{ x: 180, y: 18, w: half * 2, h: half * 2 }, { x: 180, y: 220, w: half * 2, h: half * 2 }, { x: 12, y: 680, w: half * 2, h: half * 2 }];
      for (const trait of traitSpots) {
        for (const s of [screen, phone420]) {
          const d = dockPlace({ x: 0, y: 0, w: s.vw, h: s.bottom }, s, trait, sc);
          const vis = dockVisualBox(d, Math.max(s.vw < 640 ? 1 : 0.76, sc));
          expect(vis.x).toBeGreaterThanOrEqual(EDGE - 0.5);
          expect(vis.x + vis.w).toBeLessThanOrEqual(s.vw - EDGE + 0.5);
          expect(vis.y).toBeGreaterThanOrEqual(EDGE - 0.5);
          expect(vis.y + vis.h).toBeLessThanOrEqual(s.bottom - 8 + 0.5);
          expect(hits(vis, trait)).toBe(false);
          expect(hits(vis, traitHitBox(trait))).toBe(false);
        }
      }
      // Fallback (no Trait) near screen edge also respects scaled width/height.
      const fb = dockPlace({ x: 0, y: 0, w: 420, h: 300 }, screen, null, sc);
      const fbVis = dockVisualBox(fb, sc);
      expect(fbVis.x).toBeGreaterThanOrEqual(EDGE - 0.5);
      expect(fbVis.y).toBeGreaterThanOrEqual(EDGE - 0.5);
    }
    // Zoom 0.7x accepts aboveY when visual top clears EDGE (12px); 1.45x rejects clipping aboveY.
    expect(dockPlace(W, screen, { x: 420, y: 58, w: 40, h: 40 }, bubbleScaleForZoom(0.7)).y).toBeLessThan(58);
    const z145Vis = dockVisualBox(dockPlace(W, screen, { x: 420, y: 70, w: 82, h: 82 }, bubbleScaleForZoom(1.45)), bubbleScaleForZoom(1.45));
    expect(z145Vis.y).toBeGreaterThanOrEqual(EDGE - 0.5);
  });

  it("places cards without overlapping upper docks, Trait, sheets/F button, pins, or wide anchors", () => {
    const a: Box = { x: 140, y: 200, w: 100, h: 30 };
    expect(cardPlace(W, a, 180, dockPlace(W, screen), screen).side).toBe("right");
    const atRight = { ...W, x: 1100 };
    expect(cardPlace(atRight, { ...a, x: 1140 }, 180, dockPlace(atRight, screen), screen).side).toBe("left");

    // Side card avoids upper-half dock right beside the window and scaled Trait dock overhang.
    const upperDock: Box = { x: 610, y: 120, w: 420, h: 44 };
    const sideCard = cardPlace(W, { x: 120, y: 140, w: 200, h: 24 }, 180, upperDock, screen, [], { dockScale: 1.18 });
    expect(sideCard.side).toBe("right");
    expect(hits({ x: sideCard.x, y: sideCard.y, w: sideCard.w, h: 180 }, dockVisualBox(upperDock, 1.18))).toBe(false);

    // Phone sheet clears both a low dock and the bottom-right F launcher pill (y = vh - 62).
    const phone420 = { vw: 420, vh: 844, bottom: 796 };
    const lowDock: Box = { x: 12, y: 740, w: 396, h: 44 };
    const shLow = cardPlace({ x: 0, y: 60, w: 420, h: 600 }, { x: 20, y: 200, w: 200, h: 24 }, 180, lowDock, phone420);
    expect(shLow.side).toBe("sheet");
    expect(shLow.y + 180).toBeLessThanOrEqual(lowDock.y - 8);
    const shHigh = cardPlace({ x: 0, y: 60, w: 420, h: 600 }, { x: 20, y: 200, w: 200, h: 24 }, 180, { x: 12, y: 100, w: 396, h: 44 }, phone420);
    expect(shHigh.y + 180).toBeLessThanOrEqual(phone420.vh - 72);

    // Wide/maximized window: avoids anchor, dock, Trait, and pins; stays below header in "over".
    const max: Box = { x: 0, y: 0, w: screen.vw, h: screen.bottom };
    const trait: Box = { x: 700, y: 24, w: 60, h: 60 };
    const dock = dockPlace(max, screen, trait, 1);
    for (const anchor of [{ x: 80, y: 180, w: 520, h: 28 }, { x: 1080, y: 520, w: 240, h: 36 }, { x: 100, y: 560, w: 900, h: 80 }]) {
      const c = cardPlace(max, anchor, 200, dock, screen, [], { trait });
      const cb: Box = { x: c.x, y: c.y, w: c.w, h: 200 };
      expect(c.side).toBe("over");
      expect(c.x >= EDGE && c.x + c.w <= screen.vw - EDGE && c.y >= HEAD + 8 && c.y + 200 <= screen.bottom - 8).toBe(true);
      expect(hits(cb, anchor)).toBe(false);
      expect(hits(cb, dock)).toBe(false);
      expect(hits(cb, trait)).toBe(false);
    }
    const avoided = cardPlace(max, { x: 80, y: 200, w: 200, h: 40 }, 180, dockPlace(max, screen, { x: 700, y: 24, w: 60, h: 60 }, 1), screen, [{ x: 1260, y: 700 }]);
    expect(avoided.x).toBeLessThan(400);

    // Tall card (h=420) on 1280x800 with wide mid anchor picks minimum-overlap candidate cleanly.
    const mb = { vw: 1280, vh: 800, bottom: 752 };
    const midAnchor: Box = { x: 100, y: 250, w: 1080, h: 120 };
    const mbDock = dockPlace({ x: 0, y: 0, w: 1280, h: 752 }, mb, { x: 610, y: 16, w: 56, h: 56 }, 1);
    const tall = cardPlace({ x: 0, y: 0, w: 1280, h: 752 }, midAnchor, 420, mbDock, mb);
    expect(tall.side).toBe("over");
    expect(tall.y + 420).toBeLessThanOrEqual(mb.bottom - 8);
    expect(hits({ x: tall.x, y: tall.y, w: tall.w, h: 420 }, mbDock)).toBe(false);
    // Low dock on left must not shove a right-side card upward unnecessarily.
    const leftLowDock: Box = { x: 12, y: 780, w: 420, h: 44 };
    const rightAnchor: Box = { x: 700, y: 660, w: 200, h: 40 };
    const rightFree = cardPlace(max, rightAnchor, 200, leftLowDock, screen);
    expect(rightFree.x).toBeGreaterThan(800);
    expect(rightFree.y).toBeGreaterThanOrEqual(622);
    expect(hits({ x: rightFree.x, y: rightFree.y, w: rightFree.w, h: 200 }, leftLowDock)).toBe(false);
    expect(hits({ x: rightFree.x, y: rightFree.y, w: rightFree.w, h: 200 }, rightAnchor)).toBe(false);
  });

  it("clamps card arrows safely and returns null while cardH < 40", () => {
    const a: Box = { x: 120, y: 200, w: 100, h: 24 };
    for (const h of [0, 20, 30, 39]) {
      expect(arrowOffset(a, 180, h)).toBeNull();
      expect(cardPlace(W, a, h, dockPlace(W, screen), screen).arrow).toBeNull();
    }
    expect([arrowOffset(a, 180, 40), arrowOffset(a, 180, 44), arrowOffset(a, 300, 180), arrowOffset(a, 0, 180)]).toEqual([14, 18, 18, 154]);
  });

  it("clears Chrome marks/pins (1440x900), Explorer footer (1280x800), and narrow 420x844 pins", () => {
    const chr: Box = { x: 230, y: 96, w: 960, h: 660 };
    const chrTrait: Box = { x: 640, y: 24, w: 56, h: 56 };
    const chrDock = dockPlace(chr, screen, chrTrait, 1);
    const chrAnchor: Box = { x: 260, y: 250, w: 410, h: 110 };
    const chrMarks: Box[] = [chrAnchor, { x: 260, y: 385, w: 850, h: 90 }, { x: 260, y: 590, w: 505, h: 55 }, { x: 260, y: 690, w: 850, h: 24 }];
    const chrPins = [{ x: 680, y: 290 }, { x: 1130, y: 695 }, { x: 245, y: 385 }, { x: 490, y: 540 }, { x: 780, y: 625 }];
    const cc = cardPlace(chr, chrAnchor, 180, chrDock, screen, chrPins, { trait: chrTrait, marks: chrMarks });
    const ccb: Box = { x: cc.x, y: cc.y, w: cc.w, h: 180 };
    for (const m of chrMarks) expect(hits(ccb, m)).toBe(false);
    for (const p of chrPins) expect(hits(ccb, pinBox(p))).toBe(false);
    expect(ccb.y).toBeGreaterThan(360); // tier 1 pin-dodge (y=505) beats tier 2 topY over "Equipe 89 €"
    expect(hits(ccb, chrDock)).toBe(false);
    expect(hits(ccb, traitHitBox(chrTrait))).toBe(false);

    const mb = { vw: 1280, vh: 800, bottom: 752 };
    const ex: Box = { x: 198, y: 102, w: 840, h: 570 };
    const exPins = [{ x: 300, y: 245 }, { x: 300, y: 280 }, { x: 345, y: 315 }];
    const ec = cardPlace(ex, { x: 210, y: 240, w: 120, h: 32 }, 97, dockPlace(ex, mb, { x: 560, y: 24, w: 56, h: 56 }, 1), mb, exPins);
    expect(ec.y).toBeGreaterThanOrEqual(ex.y + ex.h - 97 - 30); // tier 0 bottom corner clears sidebar "Documents"/"Ce PC"
    expect(ec.y + 97).toBeLessThanOrEqual(ex.y + ex.h - 28); // clears "9 éléments" footer
    for (const p of exPins) expect(hits({ x: ec.x, y: ec.y, w: ec.w, h: 97 }, pinBox(p))).toBe(false);

    // Narrow 3-col shortcut pins sit above compact elements so neighbor labels stay uncovered.
    const narrowWin: Box = { x: 50, y: 68, w: 300, h: 720 };
    const pill: Box = { x: 140, y: 470, w: 68, h: 24 };
    const neighbor: Box = { x: 216, y: 470, w: 72, h: 24 };
    const np = markLayout("el", pill, narrowWin).pin!;
    expect(np.y + PIN).toBeLessThanOrEqual(pill.y - 3);
    expect(hits(pinBox(np), pill)).toBe(false);
    expect(hits(pinBox(np), neighbor)).toBe(false);
    expect(markLayout("el", { x: 70, y: 350, w: 210, h: 30 }, narrowWin).pin!.x).toBeGreaterThanOrEqual(280);

    const phone420 = { vw: 420, vh: 844, bottom: 796 };
    for (const z of [1, 1.45] as const) {
      const sc = bubbleScaleForZoom(z), half = Math.round(28 * z);
      const pt: Box = { x: 170, y: 18, w: half * 2, h: half * 2 };
      const pd = dockPlace({ x: 50, y: 68, w: 320, h: 720 }, phone420, pt, sc);
      const visDock = dockVisualBox(pd, Math.max(1, sc));
      expect(hits(visDock, traitHitBox(pt))).toBe(false);
      expect(visDock.x >= EDGE - 0.5 && visDock.x + visDock.w <= phone420.vw - EDGE + 0.5).toBe(true);
      const scard = cardPlace({ x: 50, y: 68, w: 320, h: 720 }, { x: 64, y: 220, w: 160, h: 60 }, 180, pd, phone420, [{ x: 240, y: 600 }], { dockScale: sc, trait: pt });
      const sb: Box = { x: scard.x, y: scard.y, w: scard.w, h: 180 };
      expect(scard.side).toBe("sheet");
      expect(sb.y + 180).toBeLessThanOrEqual(phone420.vh - 72);
      expect(hits(sb, pinBox({ x: 240, y: 600 }))).toBe(false);
      expect(hits(sb, visDock)).toBe(false);
    }
  });

  it("clears the bottom-right .ns-handle zone (<= vh - 74) for both dockPlace and cardPlace", () => {
    const brDock = dockPlace({ x: 960, y: 860, w: 460, h: 200 }, screen, null, 1);
    expect(brDock.x + brDock.w).toBeGreaterThan(screen.vw - 74);
    expect(brDock.y + brDock.h).toBeLessThanOrEqual(screen.vh - 74);
    const trVis = dockVisualBox(dockPlace({ x: 0, y: 0, w: screen.vw, h: screen.bottom }, screen, { x: 1320, y: 840, w: 60, h: 60 }, 1.18), 1.18);
    expect(trVis.y + trVis.h).toBeLessThanOrEqual(screen.vh - 74 + 0.5);
    const sideCard = cardPlace({ x: 750, y: 500, w: 340, h: 360 }, { x: 780, y: 760, w: 200, h: 30 }, 180, { x: 760, y: 440, w: 340, h: 44 }, screen);
    expect(sideCard.side).toBe("right");
    expect(sideCard.x + sideCard.w).toBeGreaterThan(screen.vw - 74);
    expect(sideCard.y + 180).toBeLessThanOrEqual(screen.vh - 74);
    const overCard = cardPlace({ x: 100, y: 520, w: 1340, h: 340 }, { x: 120, y: 600, w: 500, h: 240 }, 180, { x: 140, y: 460, w: 360, h: 44 }, screen);
    expect(overCard.side).toBe("over");
    expect(overCard.x + overCard.w).toBeGreaterThan(screen.vw - 74);
    expect(overCard.y + 180).toBeLessThanOrEqual(screen.vh - 74);
  });

  it("clips boxes to viewport and protects Trait headwear above its head in dockPlace", () => {
    expect(clipBoxToScreen({ x: -80, y: 100, w: 300, h: 200 }, screen)).toEqual({ x: 0, y: 100, w: 220, h: 200 });
    expect(clipBoxToScreen({ x: 1300, y: 100, w: 300, h: 200 }, screen)).toEqual({ x: 1300, y: 100, w: 140, h: 200 });
    expect(clipBoxToScreen({ x: 200, y: 760, w: 300, h: 200 }, screen)).toEqual({ x: 200, y: 760, w: 300, h: 92 });
    expect(clipBoxToScreen({ x: -500, y: 100, w: 400, h: 200 }, screen)).toBeNull();
    expect(clipBoxToScreen({ x: 1440, y: 100, w: 300, h: 200 }, screen)).toBeNull();
    expect(clipBoxToScreen({ x: 200, y: 820, w: 300, h: 200 }, screen)).toBeNull();
    expect(clipBoxToScreen({ x: 1401, y: 100, w: 200, h: 200 }, screen)).toBeNull();
    expect(clipBoxToScreen({ x: Number.NaN, y: 100, w: 200, h: 200 }, screen)).toBeNull();

    const trait: Box = { x: 500, y: 200, w: 56, h: 56 }, headClear = 27;
    const hatBox: Box = { x: trait.x, y: trait.y - headClear, w: trait.w, h: headClear };
    const vis = dockVisualBox(dockPlace(W, screen, trait, 1, headClear), 1);
    expect(vis.y + vis.h).toBeLessThanOrEqual(hatBox.y);
    expect(hits(vis, hatBox)).toBe(false);
    const highTrait: Box = { x: 500, y: 82, w: 56, h: 56 }, highHat: Box = { x: 500, y: 82 - headClear, w: 56, h: headClear };
    const sideVis = dockVisualBox(dockPlace(W, screen, highTrait, 1, headClear), 1);
    expect(hits(sideVis, highHat) || hits(sideVis, traitHitBox(highTrait))).toBe(false);
  });
});
