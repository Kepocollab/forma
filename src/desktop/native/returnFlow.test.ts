import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { computeTraitSafeMargins } from "@/components/companion/trait/traitBounds";
import { applyMainLang, applyMainTheme, installMainResumeHandshake, LANG_SYNC_EVENT, THEME_SYNC_EVENT } from "./mainHandshake";
import { resolveHandoffTrait } from "./nativeOverlayFocus";
import { fadeOutReturnCover } from "./returnCover";
import { hideOverlay, notifyMainPainted, notifyReturnRevealed, onReturnReveal } from "./tauriBridge";

function stubInternals(invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function transitionElement(): { el: HTMLElement; end: (propertyName?: string) => void } {
  const target = new EventTarget();
  return {
    el: target as unknown as HTMLElement,
    end: (propertyName = "opacity") => {
      const event = new Event("transitionend");
      Object.defineProperty(event, "propertyName", { value: propertyName });
      target.dispatchEvent(event);
    },
  };
}

describe("native return handshake bridge", () => {
  it("sends hide_overlay with theme/lang/cover and guards no-op paths", async () => {
    await expect(notifyMainPainted(0)).resolves.toBeUndefined();
    await expect(notifyReturnRevealed(-1)).resolves.toBeUndefined();
    await expect(hideOverlay({ theme: "dark", lang: "fr", cover: true })).resolves.toBeUndefined();
    const invoke = vi.fn(async () => undefined);
    stubInternals(invoke);
    await hideOverlay({ theme: "dark", lang: "fr", cover: true });
    expect(invoke).toHaveBeenLastCalledWith("hide_overlay", { theme: "dark", lang: "fr", cover: true });
    await hideOverlay();
    expect(invoke).toHaveBeenLastCalledWith("hide_overlay", { theme: null, lang: null, cover: false });
    await notifyMainPainted(9);
    await notifyReturnRevealed(9);
    expect(invoke).toHaveBeenCalledWith("main_painted", { seq: 9 });
    expect(invoke).toHaveBeenCalledWith("return_revealed", { seq: 9 });
    stubInternals(async () => {
      throw new Error("offline");
    });
    await expect(hideOverlay({ cover: true })).resolves.toBeUndefined();
    await expect(notifyMainPainted(9)).resolves.toBeUndefined();
    await expect(notifyReturnRevealed(9)).resolves.toBeUndefined();
  });

  it("subscribes to forma-return-reveal only for positive integer tokens", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    const seen: number[] = [];
    const off = onReturnReveal((seq) => seen.push(seq));
    target.dispatchEvent(new CustomEvent("forma-return-reveal", { detail: { seq: 7 } }));
    target.dispatchEvent(new CustomEvent("forma-return-reveal", { detail: { seq: 0 } }));
    target.dispatchEvent(new CustomEvent("forma-return-reveal", { detail: { seq: 2.5 } }));
    target.dispatchEvent(new CustomEvent("forma-return-reveal", { detail: "bad" }));
    off();
    target.dispatchEvent(new CustomEvent("forma-return-reveal", { detail: { seq: 8 } }));
    expect(seen).toEqual([7]);
  });
});

describe("native return cover fade", () => {
  it("resolves on the opacity transitionend and ignores other transitions", async () => {
    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      matchMedia: () => ({ matches: false }),
    });
    const { el, end } = transitionElement();
    const promise = fadeOutReturnCover(el, 500);
    end("transform");
    end("opacity");
    await expect(promise).resolves.toBeUndefined();
  });

  it("skips the fade when reduced motion is requested", async () => {
    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      matchMedia: () => ({ matches: true }),
    });
    const { el } = transitionElement();
    await expect(fadeOutReturnCover(el, 500)).resolves.toBeUndefined();
  });
});

describe("main-window resume handshake", () => {
  it("applies the overlay theme, paints two frames and acks main_painted once per token", async () => {
    const target = new EventTarget();
    const invoke = vi.fn(async (_cmd: string, _args?: Record<string, unknown>) => undefined);
    const storage = new Map<string, string>();
    const toggle = vi.fn();
    Object.assign(target, {
      __TAURI_INTERNALS__: { invoke },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      requestAnimationFrame: (cb: FrameRequestCallback) => { cb(0); return 1; },
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
      },
    });
    const root = { lang: "en", dataset: {} as Record<string, string>, classList: { toggle }, offsetWidth: 0 };
    const syncedLangs: unknown[] = [];
    target.addEventListener(LANG_SYNC_EVENT, (ev) => {
      syncedLangs.push((ev as CustomEvent<{ lang?: unknown }>).detail?.lang);
    });
    vi.stubGlobal("window", target);
    vi.stubGlobal("document", { documentElement: root });
    const uninstall = installMainResumeHandshake();
    target.dispatchEvent(new CustomEvent("forma-resume", { detail: { seq: 4, theme: "dark", lang: "fr" } }));
    expect(root.dataset.theme).toBe("dark");
    expect(toggle).toHaveBeenCalledWith("dark", true);
    expect(storage.get("forma-theme")).toBe("dark");
    expect(root.lang).toBe("fr");
    expect(storage.get("forma-language")).toBe("fr");
    expect(syncedLangs).toEqual(["fr"]);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("main_painted", { seq: 4 }));
    target.dispatchEvent(new CustomEvent("forma-resume", { detail: { seq: 4, theme: "dark" } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(invoke.mock.calls.filter((call) => call[0] === "main_painted")).toHaveLength(1);
    target.dispatchEvent(new CustomEvent("forma-resume", { detail: { seq: 0, theme: "light" } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(root.dataset.theme).toBe("light");
    uninstall();
  });

  it("falls back to the saved theme when the payload theme is invalid", () => {
    const toggle = vi.fn();
    vi.stubGlobal("window", {
      localStorage: { getItem: () => "dark", setItem: () => undefined },
    } as unknown as Window);
    vi.stubGlobal("document", { documentElement: { dataset: {} as Record<string, string>, classList: { toggle } } });
    expect(applyMainTheme("sepia")).toBe("dark");
    expect(applyMainTheme("nope")).toBe("dark");
  });

  it("syncs main language via applyMainLang with storage fallback and forma:lang-sync event", () => {
    const target = new EventTarget();
    const storage = new Map<string, string>();
    const synced: unknown[] = [];
    Object.assign(target, {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
      },
    });
    target.addEventListener("forma:lang-sync", (ev) => {
      synced.push((ev as CustomEvent<{ lang?: unknown }>).detail?.lang);
    });
    const root = { lang: "en" };
    vi.stubGlobal("window", target);
    vi.stubGlobal("document", { documentElement: root });
    expect(applyMainLang("invalid")).toBeNull();
    expect(applyMainLang("fr")).toBe("fr");
    expect(root.lang).toBe("fr");
    expect(storage.get("forma-language")).toBe("fr");
    expect(applyMainLang("de")).toBe("fr");
    expect(synced).toEqual(["fr", "fr"]);
  });

  it("exposes a stable unsubscribe and ignores non-Tauri contexts", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    const uninstall = installMainResumeHandshake();
    target.dispatchEvent(new CustomEvent("forma-resume", { detail: { seq: 1 } }));
    uninstall();
    uninstall();
  });
});

describe("native WKWebView motion, handoff & zero-reflow invariants", () => {
  it("aligns resolveHandoffTrait to computeTraitSafeMargins with 0px jump across screens", () => {
    vi.stubGlobal("document", { documentElement: { dataset: { shell: "native" } } });
    const m = computeTraitSafeMargins(30, undefined, 0);
    expect(resolveHandoffTrait({ x: 0, y: 0, w: 1200, h: 800 }, undefined, 100, 1440, 900)).toBeNull();
    expect(resolveHandoffTrait({ x: 0, y: 0, w: 1200, h: 800 }, 2, 2, 1440, 900)).toEqual({ x: m.left, y: m.top });
    expect(resolveHandoffTrait({ x: 0, y: 0, w: 1440, h: 900 }, 1438, 898, 1440, 900)).toEqual({ x: 1440 - m.right, y: 900 - m.bottom });
    expect(resolveHandoffTrait({ x: 100, y: 50, w: 1000, h: 700 }, 400, 300, 1440, 900)).toEqual({ x: 500, y: 350 });
  });

  it("keeps NativeOverlayRoot reveal hydration post-burn, GPU exit on hide, and zero offsetWidth reflow", () => {
    const src = readFileSync(new URL("./NativeOverlayRoot.tsx", import.meta.url), "utf8");
    expect(src).not.toContain("offsetWidth");
    expect(src).not.toContain(", 520)");
    expect(src).toContain("REVEAL_HYDRATE_FALLBACK_MS = 1550");
    expect(src).toContain("STAGE_EXIT_MS = 170");
    expect(src).toContain("playStageExit(desktopHost())");
    expect(src).toContain("prefersReturnReducedMotion()");
    expect(src).toContain("hideOverlay({ theme, lang, cover: false })");
    expect(src).not.toContain("cover: true");
  });

  it("syncs main theme and language on visibilitychange recovery too", () => {
    const target = new EventTarget();
    const doc = new EventTarget();
    const storage = new Map<string, string>([["forma-theme", "dark"], ["forma-language", "fr"]]);
    const toggle = vi.fn();
    const synced: unknown[] = [];
    const syncedThemes: unknown[] = [];
    Object.assign(target, {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => { storage.set(k, v); },
      },
    });
    target.addEventListener(LANG_SYNC_EVENT, (ev) => synced.push((ev as CustomEvent<{ lang?: unknown }>).detail?.lang));
    target.addEventListener(THEME_SYNC_EVENT, (ev) => syncedThemes.push((ev as CustomEvent<{ theme?: unknown }>).detail?.theme));
    const root = { lang: "en", dataset: { theme: "light" } as Record<string, string>, classList: { toggle } };
    Object.assign(doc, { hidden: false, documentElement: root });
    vi.stubGlobal("window", target);
    vi.stubGlobal("document", doc);
    const uninstall = installMainResumeHandshake();
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(root.dataset.theme).toBe("dark");
    expect(toggle).toHaveBeenCalledWith("dark", true);
    expect(root.lang).toBe("fr");
    expect(synced).toEqual(["fr"]);
    expect(syncedThemes).toEqual(["dark"]);
    expect(readFileSync(new URL("../../App.tsx", import.meta.url), "utf8")).toContain("forma:theme-sync");
    uninstall();
  });

  it("eliminates sync offsetWidth reflow in nativeDockRoving and filters ambient hit-region wakes", () => {
    const roving = readFileSync(new URL("./nativeDockRoving.tsx", import.meta.url), "utf8");
    expect(roving).not.toContain("offsetWidth");
    expect(roving).toContain("requestAnimationFrame");
    // Initial measurement in useEffect must be rAF-deferred via scheduleMeasure(), not sync measure().
    expect(roving).toMatch(/scheduleMeasure\(\);[\s\S]*new ResizeObserver\(scheduleMeasure\)/);
    expect(roving).not.toMatch(/pillRef\.current\.style\.transition = "";\s*\}\s*measure\(\);/);

    const dock = readFileSync(new URL("./NativeDock.tsx", import.meta.url), "utf8");
    expect(dock).toContain("useState(false)");
    expect(dock).not.toContain("380");
    expect(dock).toContain("onPointerEnter={warmHandle}");
    expect(dock).toContain("onPointerDown={warmHandle}");
    expect(dock).toContain("onFocus={warmHandle}");
    expect(dock).toContain("if (prewarm) setWarm(false)");
    expect(dock).toContain("warm && !mounted");

    const css = readFileSync(new URL("./native.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.ns-prewarm\s*\{[^}]*height:\s*362px[^}]*box-shadow:\s*var\(--shadow-z3\)[^}]*opacity:\s*0\.001[^}]*transform:\s*translate3d\(0,\s*0,\s*0\)/);
    expect(css).toMatch(/\.ns-pop\s*\{[^}]*contain:\s*layout style;[^}]*will-change:\s*transform, opacity;/);
    expect(css).not.toMatch(/\.ns-pop\s*\{[^}]*contain:[^;]*paint/);
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*\.ns-pop,\s*\.ns-pop\[data-closing="true"\]\s*\{\s*will-change:\s*auto;/);

    const hits = readFileSync(new URL("./useNativeHitRegions.ts", import.meta.url), "utf8");
    expect(hits).toContain("passive: true");
    expect(hits).toContain("AMBIENT_ANIMATION_RE");
    expect(hits).toContain("GEOMETRY_TRANSITION_PROPS");
    for (const ambient of ["trait-dot", "rp-mark", "lasso-wire", "trait-ring"]) expect(hits).toContain(ambient);
  });

  it("uses dynamic half-size & separate pending slots in useLassoTraitFlight and live reduced-motion in DesktopCompanion", () => {
    const flight = readFileSync(new URL("../lasso/useLassoTraitFlight.ts", import.meta.url), "utf8");
    expect(flight).not.toContain("- 36");
    expect(flight).toContain("st.halfW");
    expect(flight).toContain("st.halfH");
    expect(flight).toContain("pendingStreamPhase");
    expect(flight).toContain("pendingPerch");

    const companion = readFileSync(new URL("../DesktopCompanion.tsx", import.meta.url), "utf8");
    expect(companion).not.toContain("useRef(prefersReduced())");
    expect(companion).toContain('matchMedia("(prefers-reduced-motion: reduce)")');
    expect(companion).toContain('addEventListener("change"');
  });
});
