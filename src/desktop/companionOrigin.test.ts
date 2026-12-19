import { afterEach, describe, expect, it, vi } from "vitest";
import { readHomeStackCenter, resolveCompanionCenter } from "./companionOrigin";
import { readDesktopSafeRect } from "./desktopOverlayPlacement";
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
