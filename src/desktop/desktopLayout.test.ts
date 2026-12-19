import { describe, expect, it } from "vitest";
import type { DesktopAppId, DesktopWindowState } from "./desktopTypes";
import {
  TASKBAR_H,
  computeCompanionSlotPos,
  computeOpenWindowRects,
  resolveDockedCompanionSpot,
  type DesktopAvoidBox,
} from "./desktopLayout";

function makeWin(overrides: Partial<DesktopWindowState> & Pick<DesktopWindowState, "id">): DesktopWindowState {
  return {
    title: overrides.id,
    open: false,
    minimized: false,
    maximized: false,
    zIndex: 10,
    x: 100,
    y: 80,
    width: 600,
    height: 400,
    ...overrides,
  };
}

/** Exact copy of balancedInitialWindows geometry from useDesktopWindows.ts for pure unit testing. */
function balancedWindows(vw: number, vh: number): Record<DesktopAppId, DesktopWindowState> {
  const workH = Math.max(240, vh - TASKBAR_H);
  const chromeW = Math.min(Math.max(460, vw - 24), Math.max(300, Math.min(960, Math.round(vw - 340))));
  const chromeH = Math.min(Math.max(360, workH - 24), Math.max(300, Math.min(660, Math.round(workH * 0.84))));
  const explorerW = Math.min(Math.max(460, vw - 24), Math.max(300, Math.min(900, Math.round(vw - 440))));
  const explorerH = Math.min(Math.max(360, workH - 24), Math.max(300, Math.min(580, Math.round(workH * 0.76))));
  const trashW = Math.min(520, Math.max(280, vw - 24));
  const trashH = Math.min(390, Math.max(280, workH - 24));
  return {
    chrome: makeWin({
      id: "chrome",
      open: true,
      zIndex: 18,
      x: Math.max(12, Math.round((vw - chromeW) / 2) - 10),
      y: Math.max(12, Math.round((workH - chromeH) / 2)),
      width: chromeW,
      height: chromeH,
    }),
    explorer: makeWin({
      id: "explorer",
      open: true,
      zIndex: 14,
      x: Math.max(12, Math.round((vw - explorerW) / 2) - 22),
      y: Math.max(12, Math.round((workH - explorerH) / 2) + 12),
      width: explorerW,
      height: explorerH,
    }),
    trash: makeWin({
      id: "trash",
      open: false,
      zIndex: 10,
      x: Math.max(12, Math.round((vw - trashW) / 2)),
      y: Math.max(12, Math.round((workH - trashH) / 2)),
      width: trashW,
      height: trashH,
    }),
  };
}

function overlaps(a: DesktopAvoidBox, b: DesktopAvoidBox): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

describe("computeOpenWindowRects", () => {
  it("includes only open, unminimized, non-closing windows, maps maximized bounds, and appends valid extras", () => {
    const windows: Record<DesktopAppId, DesktopWindowState> = {
      chrome: makeWin({ id: "chrome", open: true, maximized: true, zIndex: 22 }),
      explorer: makeWin({ id: "explorer", open: true, minimized: true, zIndex: 26 }),
      trash: makeWin({ id: "trash", open: true, closing: true, zIndex: 30 }),
    };
    const extra: DesktopAvoidBox[] = [
      { left: 20, top: 40, right: 320, bottom: 260 },
      { left: 50, top: 50, right: 50, bottom: 100 },
      { left: Number.NaN, top: 0, right: 100, bottom: 100 },
    ];
    expect(computeOpenWindowRects(windows, 1440, 900, extra)).toEqual([
      { left: 0, top: 0, right: 1440, bottom: 852 },
      { left: 20, top: 40, right: 320, bottom: 260 },
    ]);
  });

  it("sorts visible windows in ascending z-order with exact xywh bounds", () => {
    const windows: Record<DesktopAppId, DesktopWindowState> = {
      chrome: makeWin({ id: "chrome", open: true, zIndex: 30, x: 200, y: 100, width: 800, height: 500 }),
      explorer: makeWin({ id: "explorer", open: true, zIndex: 14, x: 120, y: 60, width: 640, height: 420 }),
      trash: makeWin({ id: "trash", open: false, zIndex: 10 }),
    };
    expect(computeOpenWindowRects(windows, 1280, 800)).toEqual([
      { left: 120, top: 60, right: 760, bottom: 480 },
      { left: 200, top: 100, right: 1000, bottom: 600 },
    ]);
  });
});

describe("resolveDockedCompanionSpot & computeCompanionSlotPos", () => {
  for (const vp of [
    { w: 1440, h: 900 },
    { w: 1280, h: 800 },
    { w: 420, h: 844 },
  ]) {
    it(`keeps Trait orb and Ask bar 0px clear of Chrome, Explorer, Taskbar, and each other at ${vp.w}x${vp.h}`, () => {
      const wins = balancedWindows(vp.w, vp.h);
      const rects = computeOpenWindowRects(wins, vp.w, vp.h);
      const r = vp.w <= 639 ? 26 : 30;
      const slotH = vp.w <= 639 ? 54 : 46;
      const spot = resolveDockedCompanionSpot(vp, rects, null);
      const orbBox: DesktopAvoidBox = {
        left: spot.x - r,
        top: spot.y - r,
        right: spot.x + r,
        bottom: spot.y + r,
      };
      const slot = computeCompanionSlotPos(spot, vp, 430, slotH, 46, true);
      const barBox: DesktopAvoidBox = {
        left: slot.x - slot.width / 2,
        top: slot.y,
        right: slot.x + slot.width / 2,
        bottom: slot.y + slotH,
      };
      const taskbar: DesktopAvoidBox = { left: 0, top: vp.h - TASKBAR_H, right: vp.w, bottom: vp.h };

      expect(slot.side).toBe("left");
      expect(slot.above).toBe(false);
      expect(overlaps(orbBox, taskbar)).toBe(false);
      expect(overlaps(barBox, taskbar)).toBe(false);
      expect(overlaps(orbBox, barBox)).toBe(false);
      for (const winBox of rects) {
        expect(overlaps(orbBox, winBox)).toBe(false);
        expect(overlaps(barBox, winBox)).toBe(false);
      }
    });
  }

  it("nudges Trait right, top-right, bottom-left, or left when obstacles block bottom-right", () => {
    const vp = { w: 1280, h: 800 };
    const rightOfWin = resolveDockedCompanionSpot(
      vp,
      [{ left: 100, top: 600, right: 1080, bottom: 750 }],
      { left: 1180, top: 660, right: 1260, bottom: 745 },
    );
    expect(rightOfWin.x).toBe(1124);
    expect(rightOfWin.y).toBe(710);

    const topRight = resolveDockedCompanionSpot(
      vp,
      [{ left: 100, top: 550, right: 1260, bottom: 750 }],
      null,
    );
    expect(topRight).toEqual({ x: 1224, y: 48 });

    const bottomLeft = resolveDockedCompanionSpot(
      vp,
      [{ left: 200, top: 20, right: 1260, bottom: 750 }],
      null,
    );
    expect(bottomLeft).toEqual({ x: 48, y: 710 });
  });

  it("falls back to bottom-right for maximized Chrome, clear of central search bar (y = 25%..68%)", () => {
    const vp = { w: 1280, h: 800 };
    const wins = balancedWindows(vp.w, vp.h);
    wins.chrome = { ...wins.chrome, maximized: true };
    const rects = computeOpenWindowRects(wins, vp.w, vp.h);
    const spot = resolveDockedCompanionSpot(vp, rects, null);
    expect(spot).toEqual({ x: 1224, y: 710 });
    expect(spot.y - 30).toBeGreaterThan(vp.h * 0.68);
    expect(spot.y + 30).toBeLessThanOrEqual(vp.h - TASKBAR_H);

    const slot = computeCompanionSlotPos(spot, vp, 430, 46, 46, true);
    expect(slot.y).toBeGreaterThan(vp.h * 0.68);
    expect(slot.y + 46).toBeLessThanOrEqual(vp.h - TASKBAR_H);
  });

  it("preserves undocked above/below layout and switches docked slot to right side when left space is tight", () => {
    const above = computeCompanionSlotPos({ x: 640, y: 600 }, { w: 1280, h: 800 }, 430, 46, 46, false);
    expect(above).toEqual({ x: 640, y: 554, width: 430, above: true, side: "above" });

    const below = computeCompanionSlotPos({ x: 640, y: 200 }, { w: 1280, h: 800 }, 430, 46, 46, false);
    expect(below).toEqual({ x: 640, y: 246, width: 430, above: false, side: "below" });

    const rightOfLeftOrb = computeCompanionSlotPos({ x: 48, y: 710 }, { w: 1280, h: 800 }, 430, 46, 46, true);
    expect(rightOfLeftOrb.side).toBe("left");
    expect(rightOfLeftOrb.width).toBe(430);
    expect(rightOfLeftOrb.x - rightOfLeftOrb.width / 2).toBeGreaterThanOrEqual(48 + 30 + 12);
    expect(rightOfLeftOrb.y + 46).toBeLessThanOrEqual(800 - TASKBAR_H);
  });

  it("keeps Ask bar 0px clear of avoidRect (>=10px), orb, and taskbar at 1440x900, 1280x800, and 420x844", () => {
    const cases: Array<{
      name: string;
      vp: { w: number; h: number };
      anchor: { x: number; y: number };
      avoid: DesktopAvoidBox;
      docked: boolean;
      slotH: number;
    }> = [
      { name: "1440x900 rich card undocked", vp: { w: 1440, h: 900 }, anchor: { x: 1244, y: 194 }, avoid: { left: 260, top: 148, right: 1180, bottom: 688 }, docked: false, slotH: 46 },
      { name: "1440x900 top-flush card shrunk right", vp: { w: 1440, h: 900 }, anchor: { x: 1244, y: 66 }, avoid: { left: 260, top: 16, right: 1180, bottom: 720 }, docked: false, slotH: 46 },
      { name: "1440x900 docked beside card", vp: { w: 1440, h: 900 }, anchor: { x: 1384, y: 810 }, avoid: { left: 260, top: 148, right: 1180, bottom: 688 }, docked: true, slotH: 46 },
      { name: "1280x800 rich card", vp: { w: 1280, h: 800 }, anchor: { x: 1186, y: 106 }, avoid: { left: 202, top: 60, right: 1122, bottom: 680 }, docked: false, slotH: 46 },
      { name: "1280x800 BillSplit", vp: { w: 1280, h: 800 }, anchor: { x: 934, y: 206 }, avoid: { left: 410, top: 160, right: 870, bottom: 640 }, docked: false, slotH: 46 },
      { name: "420x844 mobile bottom-right orb", vp: { w: 420, h: 844 }, anchor: { x: 378, y: 762 }, avoid: { left: 17, top: 16, right: 403, bottom: 708 }, docked: false, slotH: 54 },
      { name: "420x844 mobile bottom-left orb", vp: { w: 420, h: 844 }, anchor: { x: 42, y: 762 }, avoid: { left: 17, top: 16, right: 403, bottom: 708 }, docked: false, slotH: 54 },
    ];
    for (const c of cases) {
      const orbR = c.vp.w <= 639 ? 26 : 30;
      const pos = computeCompanionSlotPos(c.anchor, c.vp, 430, c.slotH, 46, c.docked, c.avoid);
      const top = pos.above ? pos.y - c.slotH : pos.y;
      const barBox: DesktopAvoidBox = { left: pos.x - pos.width / 2, top, right: pos.x + pos.width / 2, bottom: top + c.slotH };
      const paddedAvoid: DesktopAvoidBox = { left: c.avoid.left - 10, top: c.avoid.top - 10, right: c.avoid.right + 10, bottom: c.avoid.bottom + 10 };
      const orbBox: DesktopAvoidBox = { left: c.anchor.x - orbR - 10, top: c.anchor.y - orbR - 10, right: c.anchor.x + orbR + 10, bottom: c.anchor.y + orbR + 10 };
      const taskbar: DesktopAvoidBox = { left: 0, top: c.vp.h - TASKBAR_H, right: c.vp.w, bottom: c.vp.h };
      expect(pos.width, c.name).toBeGreaterThanOrEqual(180);
      expect(barBox.left, c.name).toBeGreaterThanOrEqual(11.5);
      expect(barBox.right, c.name).toBeLessThanOrEqual(c.vp.w - 11.5);
      expect(barBox.top, c.name).toBeGreaterThanOrEqual(11.5);
      expect(overlaps(barBox, paddedAvoid), c.name).toBe(false);
      expect(overlaps(barBox, orbBox), c.name).toBe(false);
      expect(overlaps(barBox, taskbar), c.name).toBe(false);
    }
  });
});
