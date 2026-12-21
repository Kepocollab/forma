import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { computePerchMargins, computeTraitSafeMargins } from "@/components/companion/trait/traitBounds";
import { clampPerchToViewport, computePerchY, shouldBreakLink, TOP_SNAP_LIFT } from "./linkPerch";
import { HOLD, latchWindow } from "./linkZone";
import { clipRealBlock } from "./realRepereBounds";
import { cardPlace, dockPlace, EDGE, inferDockSide, type Box } from "./repereGeometry";
import { isRealTopFlushWindow } from "./useLinkTracking";
import { readStableRealTraitBox } from "./useRealRepereSync";
import { normalizeRealTitle } from "./useReperes";
import { linkWindowById, patchRealWindowRect, pickWindow, realWindowTargets, setRealWindows } from "./windowTargets";

const readSrc = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
const realWin = (i: number, x: number, y: number, w = 600, h = 420, extra?: Partial<Parameters<typeof setRealWindows>[0][number]>) => ({
  id: `real-${i}`, app: `App${i}`, title: `Window ${i}`, pid: 100 + i, windowId: i, x, y, w, h, ...extra,
});

afterEach(() => { setRealWindows([]); });

describe("Zone B Pillar 1: drag target accuracy & foreground occlusion", () => {
  it("uses tight HOLD=18 hysteresis and never permanently latches an abandoned window", () => {
    expect(HOLD).toBe(18);
    expect(latchWindow("real-1", null, null)).toBeNull();
    expect(latchWindow("real-1", "real-2", null)).toBe("real-2");
    expect(latchWindow("real-1", "real-2", "real-2")).toBeNull();
  });

  it("keeps strictly positive descending z >= 20 past 15 real windows", () => {
    const many = Array.from({ length: 18 }, (_, i) => realWin(i + 1, 20 * i, 100));
    setRealWindows(many);
    const list = realWindowTargets();
    expect(list).toHaveLength(18);
    for (let i = 0; i < list.length; i += 1) {
      expect(list[i]!.z).toBeGreaterThanOrEqual(20);
      if (i > 0) expect(list[i - 1]!.z).toBeGreaterThan(list[i]!.z);
    }
  });

  it("blocks background windows from stealing links behind a foreground window", () => {
    setRealWindows([
      realWin(1, 100, 100, 600, 420), // foreground
      realWin(2, 100, 200, 600, 420), // background, top edge hidden under foreground
    ]);
    // Avatar body inside foreground window must never match background via REACH_ABOVE.
    expect(pickWindow([{ x: 320, y: 180 }, { x: 320, y: 180 }], null)).toBeNull();
    expect(pickWindow([{ x: 320, y: 205 }, { x: 710, y: 195 }], null)).toBeNull();

    // Exposed left strip of background window's top edge remains linkable when body is over it.
    setRealWindows([
      realWin(1, 260, 140, 440, 420), // foreground covers right side only
      realWin(2, 80, 200, 620, 420),  // background top edge exposed at x=80..259
    ]);
    expect(pickWindow([{ x: 140, y: 196 }], null)?.id).toBe("real-2");
    expect(pickWindow([{ x: 340, y: 196 }], null)).toBeNull();

    // Even when pointer sits above both windows (not inside foreground), occluded background top edge cannot hold.
    setRealWindows([
      realWin(1, 260, 200, 440, 420),
      realWin(2, 80, 202, 620, 420),
    ]);
    expect(pickWindow([{ x: 340, y: 86 }], "real-2")).toBeNull();
  });

  it("preserves optional rawRect across setRealWindows and patchRealWindowRect", () => {
    setRealWindows([realWin(7, 0, 0, 480, 600, { rawX: -120, rawY: 0, rawW: 600, rawH: 600 })]);
    expect(linkWindowById("real-7")?.rawRect).toEqual({ x: -120, y: 0, w: 600, h: 600 });
    expect(patchRealWindowRect(7, { x: 0, y: 0, w: 460, h: 600 })).toBe(true);
    expect(linkWindowById("real-7")?.rawRect).toEqual({ x: -120, y: 0, w: 600, h: 600 });
    expect(patchRealWindowRect(7, { x: 0, y: 0, w: 460, h: 600 }, { x: -140, y: 0, w: 600, h: 600 })).toBe(true);
    expect(linkWindowById("real-7")?.rawRect).toEqual({ x: -140, y: 0, w: 600, h: 600 });
  });
});

describe("Zone B Pillar 2: native top-flush perch clearance & symmetric bottom bounds", () => {
  it("uses silhouette perch margins instead of full SVG frameFloor so native never pushes Trait 107..153px into tabs", () => {
    const r1 = 28, r145 = (56 * 1.45) / 2;
    const full1 = computeTraitSafeMargins(r1, { head: null, hand: null }, 0, true);
    const perch1 = computePerchMargins(r1, { head: null, hand: null }, 0);
    expect(full1.top).toBeGreaterThanOrEqual(80); // MAC-02 drag frameFloor preserved
    expect(perch1.top).toBeLessThan(full1.top);
    expect(perch1.top + 26).toBeLessThanOrEqual(72);

    const perch145 = computePerchMargins(r145, { head: null, hand: null }, 0);
    expect(perch145.top + 37).toBeLessThanOrEqual(96);
    expect(computePerchY(0, -3.2, false, false, 1, null)).toBe(84);
    expect(computePerchY(0, -3.2, false, false, 1.45, null)).toBeLessThanOrEqual(96);
  });

  it("enforces symmetrical bottom clearance so perched Trait is never clipped at the bottom edge", () => {
    const b10 = clampPerchToViewport(400, 999, 1280, 800, 1, false, null);
    expect(b10.y).toBeLessThanOrEqual(782);
    const b145 = clampPerchToViewport(400, 999, 1280, 800, 1.45, false, null);
    expect(b145.y).toBeLessThanOrEqual(779);
  });

  it("detects top-flush real macOS windows via rawRect and relaxes top-tight snap threshold to 28px", () => {
    setRealWindows([realWin(9, 0, 0, 1280, 720, { rawX: 0, rawY: 0, rawW: 1280, rawH: 720 })]);
    const w = linkWindowById("real-9");
    expect(isRealTopFlushWindow(w, w!.rect, 800)).toBe(true);
    expect(TOP_SNAP_LIFT).toBe(28);
    const topMac: Box = { x: 0, y: 0, w: 1280, h: 720 };
    expect(shouldBreakLink({ b: topMac, grabY: 24, clientX: 400, clientY: 6 }).broke).toBe(false);
    expect(shouldBreakLink({ b: topMac, grabY: 36, clientX: 400, clientY: 6 }).broke).toBe(true);
  });
});

describe("Zone B Pillar 3: repere clipping, title normalization, side avoidance & perf", () => {
  it("clips partially overlapping vertical AX blocks cleanly while keeping off-window Y for edge chevrons", () => {
    const W: Box = { x: 100, y: 100, w: 500, h: 360 };
    expect(clipRealBlock({ x: 20, y: -60, w: 300, h: 200 }, W)).toEqual({ x: 120, y: 100, w: 300, h: 140 });
    expect(clipRealBlock({ x: 20, y: 300, w: 300, h: 200 }, W)).toEqual({ x: 120, y: 400, w: 300, h: 60 });
    expect(clipRealBlock({ x: 20, y: -120, w: 300, h: 20 }, W)?.y).toBe(-20);
    expect(clipRealBlock({ x: 20, y: 420, w: 300, h: 20 }, W)?.y).toBe(520);
  });

  it("strips volatile notification badges, dirty dots, and spinners from real titles without hiding real tab switches", () => {
    expect(normalizeRealTitle("(3) Slack | #general")).toBe("Slack | #general");
    expect(normalizeRealTitle("(12) Slack | #general")).toBe("Slack | #general");
    expect(normalizeRealTitle("● App.tsx — Cursor")).toBe("App.tsx — Cursor");
    expect(normalizeRealTitle("App.tsx — Cursor")).toBe("App.tsx — Cursor");
    expect(normalizeRealTitle("⠋ npm run build — zsh")).toBe("npm run build — zsh");
    expect(normalizeRealTitle("⠙ npm run build — zsh")).toBe("npm run build — zsh");
    expect(normalizeRealTitle("Inbox (4) — Mail")).toBe("Inbox — Mail");
    expect(normalizeRealTitle("Tab A — Chrome")).not.toBe(normalizeRealTitle("Tab B — Chrome"));
  });

  it("keeps side cardPlace clear of pins/marks and steers top-flush browser dock away from left traffic lights/tabs", () => {
    const screen = { vw: 1440, vh: 900, bottom: 888 };
    const W: Box = { x: 100, y: 120, w: 500, h: 400 };
    const dock = dockPlace(W, screen);
    const sidePin = { x: 630, y: 200 };
    const placed = cardPlace(W, { x: 140, y: 200, w: 200, h: 24 }, 180, dock, screen, [sidePin]);
    const hitsPin = placed.x < sidePin.x + 22 && placed.x + placed.w > sidePin.x
      && placed.y < sidePin.y + 22 && placed.y + 180 > sidePin.y;
    expect(hitsPin).toBe(false);

    const topTrait: Box = { x: 760, y: 16, w: 56, h: 56 };
    const chromeDock = dockPlace({ x: 0, y: 0, w: 1440, h: 860 }, screen, topTrait, 1, 0, 88);
    expect(chromeDock.x).toBeGreaterThan(topTrait.x + topTrait.w);
  });

  it("stops reperesCapture at 7000 chars with break and avoids window resize storms in ReperesOverlay", () => {
    const capture = readSrc("src/desktop/link/reperesCapture.ts");
    const overlay = readSrc("src/desktop/link/ReperesOverlay.tsx");
    const sync = readSrc("src/desktop/link/useRealRepereSync.ts");
    expect(capture).toContain("if (total + text.length > 7000) break;");
    expect(overlay).not.toContain('new Event("resize")');
    expect(overlay).toContain("notifyHits()");
    expect(sync).toContain("OFFSCREEN_GRACE_MS = 220");
    expect(sync).toContain("noteWinSize(win.rawRect ?? rawW");
    expect(sync).toContain("W.y + headOffset - L.top");
  });
});

describe("Zone 3 (#80): dock hysteresis, zero-bob Trait read, pre-refresh & idempotent end()", () => {
  it("applies 24px side-flip hysteresis on dockPlace and keeps left/right steady across screen center", () => {
    const screen = { vw: 1440, vh: 900, bottom: 888 };
    const fullW: Box = { x: 0, y: 0, w: 1440, h: 860 };
    // Trait perched near top where above barely fits by 10px (aboveY = 82 - 14.37 - 44 = 23.63 -> EDGE <= 23.63 < EDGE + 24).
    const nearTop: Box = { x: 760, y: 82, w: 56, h: 56 };
    const stayedRight = dockPlace(fullW, screen, nearTop, 1, 0, 88, "right");
    expect(inferDockSide(stayedRight, nearTop)).toBe("right");
    // Once clearly below EDGE + 24, promotes cleanly to "above".
    const lowEnough: Box = { x: 760, y: 120, w: 56, h: 56 };
    const movedAbove = dockPlace(fullW, screen, lowEnough, 1, 0, 88, "right");
    expect(inferDockSide(movedAbove, lowEnough)).toBe("above");
    // Staying "above" while still >= EDGE does not prematurely flip back to side.
    const stayedAbove = dockPlace(fullW, screen, nearTop, 1, 0, 88, "above");
    expect(inferDockSide(stayedAbove, nearTop)).toBe("above");
    expect(stayedAbove.y).toBeGreaterThanOrEqual(EDGE);
    // Crossing vw/2 while preferredSide="left" keeps left as long as it fits cleanly.
    const crossedLeft: Box = { x: 640, y: 20, w: 56, h: 56 };
    const stayedLeft = dockPlace(fullW, screen, crossedLeft, 1, 0, 0, "left");
    expect(inferDockSide(stayedLeft, crossedLeft)).toBe("left");
  });

  it("reads stable actor liveCenter without bob/blink/hop reflow and respects visibility guards", () => {
    expect(readStableRealTraitBox(null, 56, 1, false, true)).toBeNull();
    expect(readStableRealTraitBox(null, 56, 1, true, false)).toBeNull();
    const sync = readSrc("src/desktop/link/useRealRepereSync.ts");
    expect(sync.trimEnd().split("\n").length).toBeLessThanOrEqual(270);
    expect(sync).toContain("traitActorOf(slot)?.liveCenter()");
    expect(sync).toContain("inferDockSide(dock, traitBox)");
    expect(sync).toContain("Math.abs(dock.x - dkAt.x) >= 1.0");
    expect(sync).not.toContain('addEventListener("pointermove"');
    expect(sync).not.toContain('addEventListener("pointerdown"');
  });

  it("enforces idempotent end(), linked microtask guards, immediate ring clear, and 80ms/180ms realWindows freshness", () => {
    const ctrl = readSrc("src/desktop/link/useLinkController.ts");
    const rw = readSrc("src/desktop/native/realWindows.ts");
    expect(ctrl).toContain('if (ending || gestureId === endedGesture) return;');
    expect(ctrl).toContain('linkActor()?.finishDragForLink(); if (phaseRef.current === "linked") perchNow(true);');
    expect(ctrl).toContain('if (refs.current.ring) refs.current.ring.dataset.phase = "";');
    expect(rw).toContain("DRAG_STALE_MS = 80");
    expect(rw).toContain("HOVER_ORB_STALE_MS = 180");
    expect(rw).toContain('addEventListener("pointerover", onPointerOver');
    expect(rw).toContain('removeEventListener("pointerover", onPointerOver');
  });
});
