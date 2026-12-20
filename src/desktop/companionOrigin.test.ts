import { afterEach, describe, expect, it, vi } from "vitest";
import { readHomeStackCenter, resolveCompanionCenter, spotHitsAvoidRect } from "./companionOrigin";
import { computeNonOverlappingOffset, readDesktopObstacles, readDesktopSafeRect } from "./desktopOverlayPlacement";
import { computeOutsideCardSpot } from "@/openui/components/outils/cadre/traitHandoff";
import { prepareMainCoverHandoff } from "./native/mainHandshake";
import { runAuroraWave, AURORA_SETTLE_EVENT } from "@/components/studio/aurora/auroraWave";
import { AURORA_MS } from "@/components/studio/aurora/auroraCurve";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("companionOrigin & native cover handoff", () => {
  it("resolves avoidRect and clamps resting coordinates cleanly", () => {
    expect(resolveCompanionCenter({ x: 10, y: 10 }, { w: 1200, h: 800 }, null, false)).toEqual({ x: 48, y: 48 });
    expect(resolveCompanionCenter({ x: 500, y: 300 }, { w: 1200, h: 800 }, { left: 400, top: 200, right: 600, bottom: 400 }, false)).toEqual({ x: 672, y: 256 });
    expect(resolveCompanionCenter({ x: 500, y: 300 }, { w: 1200, h: 800 }, { left: 400, top: 200, right: 600, bottom: 400 }, true)).toEqual({ x: 500, y: 300 });
  });

  it("keeps the floating orb completely below tall cards on 420x844 mobile with 0px overlap", () => {
    const safe = readDesktopSafeRect(420, 844);
    expect(safe.bottom).toBeLessThanOrEqual(708);
    const card = { left: 17, top: 16, right: 403, bottom: safe.bottom };
    const radius = 26;
    const spot = resolveCompanionCenter({ x: 382, y: 700 }, { w: 420, h: 844 }, card, false, {
      top: 42,
      side: 42,
      bottom: 42,
      radius,
    });
    expect(spot.y - radius).toBeGreaterThan(card.bottom);
    expect(spot.y + radius).toBeLessThanOrEqual(844 - 48);

    const handoff = computeOutsideCardSpot(
      card,
      { x: 382, y: 700, zoom: 1, size: radius * 2, rot: 0, face: { eyes: "neutral", mouth: "smile", brows: "none" } },
      { width: 420, height: 844 },
      false,
    );
    expect(handoff.y - radius).toBeGreaterThan(card.bottom);
    expect(handoff.y + radius).toBeLessThanOrEqual(844 - 48);
  });

  it("clamps resolveCompanionCenter within margins and outside BillSplit on 1280x800 and post-resize 420x844", () => {
    const mobileMargins = { top: 42, side: 42, bottom: 42, radius: 26 };
    const noCardMobile = resolveCompanionCenter({ x: 632, y: 400 }, { w: 420, h: 844 }, null, false, mobileMargins);
    expect(noCardMobile.x).toBeGreaterThanOrEqual(42);
    expect(noCardMobile.x).toBeLessThanOrEqual(420 - 42);

    const tallCard = { left: 17, top: 16, right: 403, bottom: 708 };
    const resizedMobile = resolveCompanionCenter({ x: 632, y: 400 }, { w: 420, h: 844 }, tallCard, false, mobileMargins);
    expect(resizedMobile.x).toBeGreaterThanOrEqual(42);
    expect(resizedMobile.x).toBeLessThanOrEqual(420 - 42);
    expect(resizedMobile.y + 26).toBeLessThanOrEqual(844 - 48);
    expect(spotHitsAvoidRect(resizedMobile, tallCard, 26)).toBe(false);

    const deskMargins = { top: 47, side: 47, bottom: 47, radius: 30 };
    const billSplit = { left: 410, top: 160, right: 870, bottom: 640 };
    const deskSpot = resolveCompanionCenter({ x: 640, y: 400 }, { w: 1280, h: 800 }, billSplit, false, deskMargins);
    expect(deskSpot.x).toBeGreaterThanOrEqual(47);
    expect(deskSpot.x).toBeLessThanOrEqual(1280 - 47);
    expect(deskSpot.y + 30).toBeLessThanOrEqual(800 - 48);
    expect(spotHitsAvoidRect(deskSpot, billSplit, 30)).toBe(false);
    expect(spotHitsAvoidRect({ x: 640, y: 400 }, billSplit, 30)).toBe(true);
    expect(spotHitsAvoidRect({ x: 640, y: 400 }, null, 30)).toBe(false);

    // Native exactBottom aligns drop/nudgeTo with drag bounds (vh - 46 instead of forcing +40px jump to vh - 86).
    const nativeDrop = resolveCompanionCenter({ x: 640, y: 780 }, { w: 1280, h: 800 }, null, false, {
      top: 46, left: 46, right: 46, side: 46, bottom: 46, exactBottom: true, radius: 30,
    });
    expect(nativeDrop).toEqual({ x: 640, y: 754 });
  });

  it("shifts readDesktopSafeRect and readDesktopObstacles clear of real desktop icons on >=640px and keeps 420x844 safe.bottom<=708", () => {
    const mkEl = (left: number, top: number, right: number, bottom: number) => ({
      getBoundingClientRect: () => ({ left, top, right, bottom, width: right - left, height: bottom - top }),
    });
    const iconCol1 = mkEl(10, 14, 98, 100);
    const iconCol2 = mkEl(102, 14, 190, 100);
    const draggedIcon = mkEl(760, 40, 848, 126);
    vi.stubGlobal("getComputedStyle", () => ({ display: "flex", visibility: "visible", opacity: "1" }));
    vi.stubGlobal("document", {
      documentElement: { dataset: {} },
      querySelector: () => null,
      querySelectorAll: (sel: string) => {
        if (sel === ".wd-icons, .wd-icon") return [iconCol1, iconCol2, draggedIcon];
        if (sel === ".wd-icon") return [iconCol1, iconCol2, draggedIcon];
        return [];
      },
    });
    vi.stubGlobal("window", { innerWidth: 1440, innerHeight: 900 });

    const safeDesk = readDesktopSafeRect(1440, 900);
    expect(safeDesk.left).toBe(202);
    expect(safeDesk.right - safeDesk.left).toBeGreaterThanOrEqual(360);

    const obstacles = readDesktopObstacles();
    expect(obstacles).toContainEqual({ left: 102, top: 14, right: 190, bottom: 100, weight: 24, pad: 10 });
    expect(obstacles).toContainEqual({ left: 760, top: 40, right: 848, bottom: 126, weight: 24, pad: 10 });
    const off = computeNonOverlappingOffset({ w: 920, h: 540 }, 1440, 900, obstacles, safeDesk, { left: 260, top: 40 });
    const cardLeft = 260 + off.x, cardTop = 40 + off.y;
    for (const ic of [iconCol1, iconCol2, draggedIcon]) {
      const r = ic.getBoundingClientRect();
      expect(cardLeft < r.right && cardLeft + 920 > r.left && cardTop < r.bottom && cardTop + 540 > r.top).toBe(false);
    }

    vi.stubGlobal("window", { innerWidth: 420, innerHeight: 844 });
    expect(readDesktopSafeRect(420, 844).bottom).toBeLessThanOrEqual(708);
    expect(readDesktopObstacles()).toEqual([]);
  });

  it("reads Home stack center even when orb is unmounted (height 0)", () => {
    vi.stubGlobal("document", {
      querySelector: (sel: string) =>
        sel === ".fm-companion-stack"
          ? { getBoundingClientRect: () => ({ left: 480, top: 380, width: 430, height: 0 }) }
          : null,
    });
    expect(readHomeStackCenter()).toEqual({ x: 695, y: 380 });
  });

  it("measures .trait-slot when .trait-body is 0x0 inside prepareMainCoverHandoff", () => {
    const dataset: Record<string, string> = {};
    const body = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }) };
    const slot = {
      closest: () => null,
      getBoundingClientRect: () => ({ left: 610, top: 320, width: 60, height: 60 }),
      querySelector: (sel: string) => (sel === ".trait-body" ? body : null),
    };
    vi.stubGlobal("document", {
      documentElement: { dataset },
      querySelector: (sel: string) => (sel === '[data-testid="forma-companion-orb"]' ? slot : null),
    });
    vi.stubGlobal("window", {
      innerWidth: 1280,
      innerHeight: 800,
      getComputedStyle: () => ({ opacity: "1" }),
      clearTimeout: vi.fn(),
      setTimeout: vi.fn(() => 1),
    });
    expect(prepareMainCoverHandoff()).toEqual({ traitX: 640, traitY: 350 });
    expect(dataset.formaCoverHandoff).toBe("true");
  });
});

describe("auroraWave live zero-freeze curtain", () => {
  it("never calls document.startViewTransition and settles once on mid-wave reversal", () => {
    vi.useFakeTimers();
    const attrs = new Map<string, string>();
    const startViewTransition = vi.fn();
    const dispatched: string[] = [];
    const root = {
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
    };
    vi.stubGlobal("document", { documentElement: root, startViewTransition });
    vi.stubGlobal("window", {
      innerWidth: 1440,
      innerHeight: 900,
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      dispatchEvent: (e: Event) => { dispatched.push(e.type); return true; },
    });

    const commits: string[] = [];
    expect(runAuroraWave("dark", 1200, () => commits.push("dark"))).toBe(true);
    expect(attrs.get("data-forma-aurora")).toBe("night");
    vi.advanceTimersByTime(250);
    expect(runAuroraWave("light", 1200, () => commits.push("light"))).toBe(true);
    expect(attrs.get("data-forma-aurora")).toBe("dawn");
    expect(dispatched.filter((t) => t === AURORA_SETTLE_EVENT)).toHaveLength(0);

    vi.advanceTimersByTime(AURORA_MS + 32);
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(commits).toEqual(["dark", "light"]);
    expect(attrs.has("data-forma-aurora")).toBe(false);
    expect(dispatched.filter((t) => t === AURORA_SETTLE_EVENT)).toHaveLength(1);
  });
});
