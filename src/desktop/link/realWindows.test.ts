import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { arrowOffset, cardPlace, dockPlace, HEAD, markKind, markLayout, PIN, type Box, type MarkLayout } from "./repereGeometry";
import { deoverlapPins, traitBoxFromRect } from "./repereSyncMath";
import {
  clipRealBlock,
  HIT_DIRTY_EVENT,
  isRealFieldRole,
  markRoleOf,
  REAL_BOUNDS_RESIZE_EVENT,
  realHeadOffset,
  realZLayers,
} from "./useRealRepereSync";
import type { LiveMark } from "./useReperes";
import { linkWindowById, linkWindows, patchRealWindowRect, pickWindow, realWindowTargets, setRealWindows, subscribeWindowTargets, surfaceColor } from "./windowTargets";

const win = (id: string, app: string, title: string, x: number, y: number, w = 400, h = 300) => ({
  id, app, title, pid: 42, windowId: Number(id.replace("real-", "")), x, y, w, h,
});
const syncSrc = fs.readFileSync(path.resolve(process.cwd(), "src/desktop/link/useRealRepereSync.ts"), "utf8");

describe("real macOS window targets", () => {
  afterEach(() => setRealWindows([]));

  it("publishes any real app window and lets Trait link to its top surface", () => {
    setRealWindows([win("real-1", "TextEdit", "notes.txt", 100, 140)]);
    const targets = linkWindows();
    expect(targets).toHaveLength(1);
    expect(targets[0] && { kind: targets[0].kind, el: targets[0].el, title: targets[0].title, app: targets[0].app })
      .toEqual({ kind: "real", el: null, title: "notes.txt", app: "TextEdit" });
    expect(realWindowTargets()[0]?.windowId).toBe(1);
    const picked = pickWindow([{ x: 240, y: 146 }], null);
    expect(picked?.id).toBe("real-1");
    expect(linkWindowById("real-1")?.rect).toEqual({ x: 100, y: 140, w: 400, h: 300 });
    expect(surfaceColor(null)).toMatch(/rgb|#/);
  });

  it("falls back to the app name when the title needs Screen Recording, and skips tiny windows", () => {
    setRealWindows([win("real-2", "Finder", "", 40, 90, 500, 320), win("real-3", "Dock", "", 0, 0, 30, 20)]);
    expect(linkWindowById("real-2")?.title).toBe("Finder");
    expect(linkWindowById("real-3")).toBeNull();
  });

  it("skips windows reported with onScreen: false", () => {
    setRealWindows([
      { ...win("real-10", "TextEdit", "visible", 100, 140), onScreen: true },
      { ...win("real-11", "Safari", "other-space", 120, 160), onScreen: false },
      win("real-12", "Finder", "default-on", 140, 180),
    ]);
    expect(realWindowTargets().map((t) => t.id)).toEqual(["real-10", "real-12"]);
  });

  it("stacks real windows front-to-back below Forma's own overlay windows", () => {
    setRealWindows([win("real-1", "TextEdit", "front", 100, 140), win("real-2", "Finder", "back", 120, 160)]);
    const all = realWindowTargets();
    expect(all[0]?.z).toBeGreaterThan(all[1]?.z ?? 0);
    // Overlapping real windows: the front one wins unless it is held off.
    expect(pickWindow([{ x: 200, y: 146 }], null)?.id).toBe("real-1");
  });

  it("notifies subscribers only when a window moves or closes", () => {
    let calls = 0;
    const off = subscribeWindowTargets(() => { calls += 1; });
    setRealWindows([win("real-1", "TextEdit", "notes.txt", 100, 140)]);
    setRealWindows([win("real-1", "TextEdit", "notes.txt", 100, 140.1)]);
    expect(calls).toBe(1);
    setRealWindows([win("real-1", "TextEdit", "notes.txt", 180, 140)]);
    expect(calls).toBe(2);
    setRealWindows([]);
    expect(calls).toBe(3);
    expect(linkWindows()).toEqual([]);
    off();
  });

  it("patchRealWindowRect patches only the target window immutably and skips tiny or invalid updates", () => {
    setRealWindows([win("real-1", "TextEdit", "front", 100, 140), win("real-2", "Finder", "back", 120, 160)]);
    const before = realWindowTargets();
    const sibBefore = before[1];
    const zBefore = before[0]!.z;
    let calls = 0;
    const off = subscribeWindowTargets(() => { calls += 1; });

    expect(patchRealWindowRect(1, { x: 100.1, y: 140.14, w: 400.05, h: 299.9 })).toBe(false);
    expect(patchRealWindowRect(99, { x: 10, y: 20, w: 400, h: 300 })).toBe(false);
    expect(patchRealWindowRect(0, { x: 10, y: 20, w: 400, h: 300 })).toBe(false);
    expect(patchRealWindowRect(-1, { x: 10, y: 20, w: 400, h: 300 })).toBe(false);
    expect(patchRealWindowRect(1.5, { x: 10, y: 20, w: 400, h: 300 })).toBe(false);
    expect(patchRealWindowRect(1, { x: Number.NaN, y: 20, w: 400, h: 300 })).toBe(false);
    expect(patchRealWindowRect(1, { x: 10, y: Number.POSITIVE_INFINITY, w: 400, h: 300 })).toBe(false);
    expect(patchRealWindowRect(1, { x: 10, y: 20, w: 39, h: 300 })).toBe(false);
    expect(patchRealWindowRect(1, { x: 10, y: 20, w: 400, h: 39.9 })).toBe(false);
    expect(calls).toBe(0);

    expect(patchRealWindowRect(1, { x: 240.5, y: 180.25, w: 420, h: 310 })).toBe(true);
    const after = realWindowTargets();
    expect(calls).toBe(1);
    expect(after).not.toBe(before);
    expect(after[0]!.rect).toEqual({ x: 240.5, y: 180.25, w: 420, h: 310 });
    expect(after[0]!.z).toBe(zBefore);
    expect(after[1]).toBe(sibBefore);
    expect(before[0]!.rect).toEqual({ x: 100, y: 140, w: 400, h: 300 });
    off();
  });
});

describe("useRealRepereSync pure geometry & role rules", () => {
  const W: Box = { x: 100, y: 100, w: 500, h: 360 };
  const screen = { vw: 1440, vh: 900, bottom: 852 };

  it("classifies AX controls/media as element frames while keeping AXTextArea as line/zone", () => {
    for (const r of ["AXTextField", "AXSearchField", "AXComboBox", "AXPopUpButton", "AXButton", "AXCheckBox", "AXRadioButton", "AXSlider", "AXImage"]) {
      expect(isRealFieldRole(r)).toBe(true);
    }
    for (const r of ["AXTextArea", "AXStaticText", "AXHeading", "AXLink", undefined, ""]) {
      expect(isRealFieldRole(r)).toBe(false);
    }
    const baseMark: LiveMark = { anchor: "b1", form: "point", tone: "point", title: "Note", body: "", el: null, status: "open" };
    expect(markRoleOf(baseMark)).toBeUndefined();
    expect(markRoleOf({ ...baseMark, role: "AXTextField" } as LiveMark)).toBe("AXTextField");

    const wideLine = clipRealBlock({ x: 16, y: 100, w: 460, h: 20 }, W)!;
    const wideZone = clipRealBlock({ x: 16, y: 120, w: 460, h: 80 }, W)!;
    expect(markKind(false, wideLine, W, isRealFieldRole("AXTextArea"))).toBe("line");
    expect(markKind(false, wideZone, W, isRealFieldRole("AXTextArea"))).toBe("zone");
    expect(markKind(false, wideLine, W, isRealFieldRole("AXSearchField"))).toBe("el");
    expect(markKind(false, wideLine, W, isRealFieldRole("AXButton"))).toBe("el");
  });

  it("computes app-aware macOS headOffset floors >= HEAD (never dead 38)", () => {
    expect(realHeadOffset("Google Chrome")).toBe(88);
    expect(realHeadOffset("Safari")).toBe(88);
    expect(realHeadOffset("Arc")).toBe(88);
    expect(realHeadOffset("TextEdit")).toBe(56);
    expect(realHeadOffset("Slack")).toBe(56);
    expect(realHeadOffset("VS Code")).toBe(56);
    expect(realHeadOffset("Finder")).toBe(52);
    expect(realHeadOffset("CustomApp")).toBe(HEAD);
    expect(realHeadOffset(undefined)).toBe(HEAD);
    expect(realHeadOffset("")).toBeGreaterThanOrEqual(42);
  });

  it("clips horizontal spans cleanly and preserves vertical coords for edge pins", () => {
    expect(clipRealBlock({ x: 20, y: 60, w: 200, h: 24 }, W)).toEqual({ x: 120, y: 160, w: 200, h: 24 });
    expect(clipRealBlock({ x: -30, y: 60, w: 120, h: 24 }, W)).toEqual({ x: 102, y: 160, w: 88, h: 24 });
    expect(clipRealBlock({ x: 400, y: 60, w: 200, h: 24 }, W)).toEqual({ x: 500, y: 160, w: 98, h: 24 });
    expect(clipRealBlock({ x: 500, y: 60, w: 80, h: 24 }, W)).toBeNull();
    expect(clipRealBlock({ x: -120, y: 60, w: 80, h: 24 }, W)).toBeNull();
    expect(clipRealBlock({ x: 10, y: 60, w: 0, h: 24 }, W)).toBeNull();
    expect(clipRealBlock({ x: Number.NaN, y: 60, w: 80, h: 24 }, W)).toBeNull();

    const above = clipRealBlock({ x: 20, y: -120, w: 300, h: 20 }, W)!;
    const below = clipRealBlock({ x: 20, y: 420, w: 300, h: 20 }, W)!;
    expect(above.y).toBe(-20);
    expect(below.y).toBe(520);
    expect(markLayout("line", above, W, 56).edge).toBe("up");
    expect(markLayout("line", below, W, 56).edge).toBe("down");
  });

  it("uses unified 140..143 z-budget in portal and distinct tiers outside portal", () => {
    expect(realZLayers(true, 9)).toEqual({ mark: 140, pin: 141, card: 142, dock: 143 });
    expect(realZLayers(true, 1)).toEqual({ mark: 140, pin: 141, card: 142, dock: 143 });
    expect(realZLayers(false, 9)).toEqual({ mark: 10, pin: 11, card: 12, dock: 13 });
  });

  it("clamps --rp-arrow safely via arrowOffset (never negative on short/unmeasured cards)", () => {
    const anchor: Box = { x: 120, y: 200, w: 200, h: 24 };
    expect(arrowOffset(anchor, 100, 0)).toBeNull();
    expect(arrowOffset(anchor, 100, 39)).toBeNull();
    expect(arrowOffset(anchor, 100, 40)).toBe(14);
    expect(arrowOffset(anchor, 100, 180)).toBe(106);
    expect(arrowOffset(anchor, 400, 180)).toBe(18);
    expect(arrowOffset(anchor, 0, 180)).toBe(154);
  });

  it("de-overlaps 5 colliding pins on narrow windows before cardPlace runs", () => {
    const narrow: Box = { x: 40, y: 60, w: 130, h: 260 };
    const layouts: MarkLayout[] = Array.from({ length: 5 }, () => markLayout("line", { x: 46, y: -100, w: 110, h: 20 }, narrow, 52));
    const placed = deoverlapPins(layouts, narrow, 52);
    expect(placed.every((p) => p !== null)).toBe(true);
    const pts = placed.filter((p): p is { x: number; y: number } => p !== null);
    for (let i = 0; i < pts.length; i++) {
      expect(pts[i]!.x).toBeGreaterThanOrEqual(narrow.x + 6);
      expect(pts[i]!.x + PIN).toBeLessThanOrEqual(narrow.x + narrow.w - 6);
      expect(pts[i]!.y).toBeGreaterThanOrEqual(narrow.y + 52 + 8);
      expect(pts[i]!.y + PIN).toBeLessThanOrEqual(narrow.y + narrow.h - 9);
      for (let j = i + 1; j < pts.length; j++) {
        const sep = Math.max(Math.abs(pts[i]!.x - pts[j]!.x), Math.abs(pts[i]!.y - pts[j]!.y));
        expect(sep).toBeGreaterThanOrEqual(PIN + 6);
      }
    }
    const maxW: Box = { x: 0, y: 0, w: screen.vw, h: screen.bottom };
    const trait = traitBoxFromRect({ left: 700, top: 40, width: 40, height: 40 }, 1.2, 60)!;
    expect(trait).toEqual({ x: 720 - 36, y: 60 - 36, w: 72, h: 72 });
    const dock = dockPlace(maxW, screen, trait, 1.136);
    const card = cardPlace(maxW, { x: 80, y: 200, w: 200, h: 40 }, 180, dock, screen, pts, { trait, dockScale: 1.136, headOffset: 56 });
    expect(card.side).toBe("over");
    for (const p of pts) {
      const hits = card.x < p.x + PIN && card.x + card.w > p.x && card.y < p.y + PIN && card.y + 180 > p.y;
      expect(hits).toBe(false);
    }
  });
});

describe("useRealRepereSync lifecycle & hygiene contracts", () => {
  it("keeps observers, hit-region notifications, visibility recovery, and resize refresh wired", () => {
    expect(syncSrc).not.toContain("settleRef");
    expect(syncSrc).not.toMatch(/markLayout\([^)]*,\s*38\s*\)/);
    expect(syncSrc).toContain("readCompanionBox()");
    expect(syncSrc).toContain("deoverlapPins(layouts, W, headOffset)");
    expect(syncSrc).toContain("arrowOffset(anchor, at.y, cardH)");
    expect(syncSrc).toContain("realZLayers(layerInPortal, win.z)");
    expect(syncSrc).toContain("AVATAR_ZOOM_EVENT");
    expect(syncSrc).toContain('addEventListener("transitionstart", onTransition');
    expect(syncSrc).toContain('addEventListener("transitionend", onTransition');
    expect(syncSrc).toContain('mq?.addEventListener?.("change", onReduced)');
    expect(syncSrc).toContain('mq?.removeEventListener?.("change", onReduced)');
    expect(syncSrc).toContain("if (document.hidden) { cancelAnimationFrame(raf); raf = 0; clearResizeTimer(); return; }");
    expect(syncSrc).toContain(HIT_DIRTY_EVENT);
    expect(syncSrc).toContain(REAL_BOUNDS_RESIZE_EVENT);
    expect(syncSrc).toContain("live.current.onRelBoundsResize?.(rect)");
    expect(syncSrc.trimEnd().split("\n").length).toBeLessThanOrEqual(300);
  });
});
