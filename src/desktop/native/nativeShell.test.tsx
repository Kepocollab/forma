import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NativeDock } from "./NativeDock";
import { NativeDockPopover } from "./nativeDockParts";
import { LANG_KEY, readOverlayLang } from "./nativeOverlayEnv";
import { FOCUS_THROTTLE_MS, shouldFocusOverlay } from "./nativeOverlayFocus";
import { HIT_REGIONS_DIRTY_EVENT, NATIVE_HIT_SELECTOR, PRIORITY_SELECTOR } from "./useNativeHitRegions";
import {
  desktopInfo, enterRealDesktop, focusOverlay, hideOverlay, isNativeShell, notifyOverlayReady,
  onNativeLaunch, setClickThrough, setHitRegions,
} from "./tauriBridge";

function stubInternals(invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("tauriBridge", () => {
  it("detects a native shell from ?shell=native or __TAURI_INTERNALS__", () => {
    expect(isNativeShell()).toBe(false);
    vi.stubGlobal("location", { search: "?shell=native" });
    expect(isNativeShell()).toBe(true);
    vi.unstubAllGlobals();
    stubInternals(async () => undefined);
    expect(isNativeShell()).toBe(true);
  });

  it("maps setClickThrough to set_click_through with { ignore }", async () => {
    const invoke = vi.fn(async () => undefined);
    stubInternals(invoke);
    await setClickThrough(true);
    await setClickThrough(false);
    expect(invoke).toHaveBeenNthCalledWith(1, "set_click_through", { ignore: true });
    expect(invoke).toHaveBeenNthCalledWith(2, "set_click_through", { ignore: false });
  });

  it("is a resolved no-op outside Tauri and swallows native failures", async () => {
    await expect(setClickThrough(true)).resolves.toBeUndefined();
    await expect(desktopInfo()).resolves.toBeNull();
    await expect(setHitRegions([[0, 0, 10, 10]])).resolves.toBeUndefined();
    await expect(focusOverlay()).resolves.toBeUndefined();
    await expect(notifyOverlayReady()).resolves.toBeNull();
    expect(() => hideOverlay()).not.toThrow();
    stubInternals(async () => { throw new Error("offline"); });
    await expect(setClickThrough(false)).resolves.toBeUndefined();
    await expect(desktopInfo()).resolves.toBeNull();
    await expect(setHitRegions([[0, 0, 10, 10]])).resolves.toBeUndefined();
    await expect(focusOverlay()).resolves.toBeUndefined();
    await expect(notifyOverlayReady()).resolves.toBeNull();
  });

  it("validates desktopInfo payloads", async () => {
    stubInternals(async () => ({ platform: "mac", version: "1.0.0" }));
    await expect(desktopInfo()).resolves.toEqual({ platform: "mac", version: "1.0.0" });
    vi.unstubAllGlobals();
    stubInternals(async () => ({ platform: "amiga", version: "1.0.0" }));
    await expect(desktopInfo()).resolves.toBeNull();
  });

  it("sends hit regions and sanitizes launch payloads", async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === "set_hit_regions") return undefined;
      if (cmd === "overlay_ready") return { lang: "fr", theme: "dark", prompt: "  fais un notebook  ", extra: "dropped" };
      return undefined;
    });
    stubInternals(invoke);
    await setHitRegions([[10, 20, 30, 40]]);
    expect(invoke).toHaveBeenCalledWith("set_hit_regions", { regions: [[10, 20, 30, 40]] });
    await expect(notifyOverlayReady()).resolves.toEqual({ lang: "fr", theme: "dark", prompt: "fais un notebook" });
  });

  it("maps enterRealDesktop to enter_real_desktop and never throws", async () => {
    await expect(enterRealDesktop({ lang: "fr", theme: "dark" })).resolves.toBe(false);
    const invoke = vi.fn(async () => undefined);
    stubInternals(invoke);
    await expect(enterRealDesktop({ lang: "fr", theme: "dark" })).resolves.toBe(true);
    expect(invoke).toHaveBeenCalledWith("enter_real_desktop", { lang: "fr", theme: "dark" });
    await expect(enterRealDesktop()).resolves.toBe(true);
    expect(invoke).toHaveBeenLastCalledWith("enter_real_desktop", { lang: undefined, theme: undefined });
    stubInternals(async () => { throw new Error("offline"); });
    await expect(enterRealDesktop({ lang: "en", theme: "light" })).resolves.toBe(false);
  });

  it("subscribes to forma-launch custom events with sanitized detail", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    const received: unknown[] = [];
    const off = onNativeLaunch((payload) => received.push(payload));
    target.dispatchEvent(new CustomEvent("forma-launch", { detail: { lang: "en", theme: "light", source: "bridge", bogus: 1 } }));
    target.dispatchEvent(new CustomEvent("forma-launch", { detail: "oops" }));
    off();
    target.dispatchEvent(new CustomEvent("forma-launch", { detail: { lang: "fr" } }));
    expect(received).toEqual([{ lang: "en", theme: "light", source: "bridge" }, {}]);
  });
});

describe("NativeDock", () => {
  const base = {
    lang: "fr" as const, theme: "dark" as const, windows: [], terminalOpen: false,
    onOpenApp: () => undefined, onOpenTerminal: () => undefined, onOpenCreations: () => undefined,
    onToggleTheme: () => undefined, onHide: () => undefined,
  };

  it("renders a single native hit target with the TRAIT handle and no native select", () => {
    const html = renderToStaticMarkup(<NativeDock {...base} />);
    expect(html).toContain('data-native-hit');
    expect(html).toContain('data-creations-target="active"');
    expect(html).toContain('aria-label="TRAIT"');
    expect(html).toContain('data-testid="native-dock-handle"');
    expect(html).toContain('data-open="false"');
    expect(html).not.toContain("<select");
    // Root stays click-through: only the handle publishes a hit rectangle when closed.
    expect(html).not.toMatch(/class="ns-root"[^>]*data-native-hit/);
    expect(html).not.toContain('class="ns-pop"');
  });

  it("mounts hidden under the snapshot cover while prewarming", () => {
    const html = renderToStaticMarkup(<NativeDock {...base} prewarm />);
    expect(html).toContain('data-prewarm="true"');
    expect(html).toContain('data-testid="native-dock-handle"');
  });

  it("renders the dock popover options, windows and closing state through the roving groups", () => {
    const props = {
      fr: true, theme: "dark" as const, terminalOpen: true,
      windows: [
        { id: "chrome" as const, title: "Chrome", open: true, minimized: false, active: true },
        { id: "explorer" as const, title: "Explorateur", open: true, minimized: true, active: false },
      ],
      onChoose: () => undefined, onOpenApp: () => undefined, onOpenTerminal: () => undefined,
      onOpenCreations: () => undefined, onToggleTheme: () => undefined, onHide: () => undefined,
    };
    const html = renderToStaticMarkup(<NativeDockPopover {...props} />);
    for (const label of ["TRAIT", "Créations", "Explorateur", "Chrome", "Terminal", "Corbeille", "Réglages IA", "Preuve OpenUI", "Clair", "Masquer"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain('data-testid="native-dock-live-settings"');
    expect(html).toContain('data-testid="native-dock-openui-proof"');
    expect(html.indexOf('data-testid="native-dock-openui-proof"')).toBeGreaterThan(html.indexOf('data-testid="native-dock-live-settings"'));
    expect(html).toContain('id="ns-popover"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain("data-native-hit");
    expect(html).toContain("réduite");
    expect(html).toContain('class="ns-roving"');
    expect(html).not.toContain("data-closing");
    const english = renderToStaticMarkup(<NativeDockPopover {...props} fr={false} theme="light" closing />);
    expect(english).toContain("Saved");
    expect(english).toContain("AI Settings");
    expect(english).toContain("OpenUI code");
    expect(english).toContain("Hide");
    expect(english).toContain("Dark");
    expect(english).toContain('data-closing="true"');
    expect(english).toContain("inert");
  });

  it("publishes hit regions for the dock popup, popups, repères and attach menus too", () => {
    for (const selector of [
      "[data-native-hit]", ".ns-root", ".ns-pop", ".av-size", ".sf-modal-backdrop", ".sf-modal-panel",
      ".nb-torn-sheet", ".trait-hit", ".wd-win", ".fs-popup", ".fc-attach-menu-list", ".outil-vignette",
      ".rp-dock", ".rp-card", ".rp-pin",
    ]) {
      expect(NATIVE_HIT_SELECTOR).toContain(selector);
    }
    expect(NATIVE_HIT_SELECTOR).not.toContain(".lk-card");
    for (const prio of [".rp-dock", ".rp-card", ".rp-pin", ".wd-sp-surface"]) {
      expect(PRIORITY_SELECTOR).toContain(prio);
    }
    const source = readFileSync(new URL("./useNativeHitRegions.ts", import.meta.url), "utf8");
    for (const token of [
      "closest(BLOCKED_ANCESTOR)", '"[inert], [data-closing=\'true\']"', "checkVisibility",
      "requestAnimationFrame", "MAX_REGIONS = 256", "THROTTLE_MS = 120", "inlineStyleSig", "STUCK_DRAG_MS",
      HIT_REGIONS_DIRTY_EVENT,
    ]) expect(source).toContain(token);
    const dock = readFileSync(new URL("./NativeDock.tsx", import.meta.url), "utf8")
      + readFileSync(new URL("./nativeDockParts.tsx", import.meta.url), "utf8");
    expect(dock).not.toContain("useRovingHighlight");
    expect(dock).not.toContain("layoutRectInHost");
  });

  it("gates focusOverlay to open, unfocused, idle, interactive targets with throttle", () => {
    const baseArgs = { phase: "open" as const, hasFocus: false, dragging: false, interactive: true, now: 500, lastFocusAt: 0 };
    expect(shouldFocusOverlay(baseArgs)).toBe(true);
    expect(shouldFocusOverlay({ ...baseArgs, phase: "cover" })).toBe(false);
    expect(shouldFocusOverlay({ ...baseArgs, phase: "revealing" })).toBe(false);
    expect(shouldFocusOverlay({ ...baseArgs, phase: "returning" })).toBe(false);
    expect(shouldFocusOverlay({ ...baseArgs, hasFocus: true })).toBe(false);
    expect(shouldFocusOverlay({ ...baseArgs, dragging: true })).toBe(false);
    expect(shouldFocusOverlay({ ...baseArgs, interactive: false })).toBe(false);
    expect(shouldFocusOverlay({ ...baseArgs, lastFocusAt: 500 - FOCUS_THROTTLE_MS + 1 })).toBe(false);
    expect(shouldFocusOverlay({ ...baseArgs, lastFocusAt: 500 - FOCUS_THROTTLE_MS })).toBe(true);
  });
});

describe("multi-page desktop entry", () => {
  it("ships overlay.html wired to /src/overlay.tsx and a multi-page Vite build", () => {
    const html = readFileSync(new URL("../../../overlay.html", import.meta.url), "utf8");
    expect(html).toContain('data-shell="native"');
    expect(html).toContain("background: transparent");
    expect(html).toContain("<title>TRAIT Desktop</title>");
    expect(html).toContain('<div id="root"></div>');
    expect(html).toContain('src="/src/overlay.tsx"');
    expect(html).toContain("forma-theme");
    const entry = readFileSync(new URL("../../overlay.tsx", import.meta.url), "utf8");
    expect(entry).toContain("NativeOverlayRoot");
    expect(entry).toContain("installNativeFetch");
    expect(entry).not.toContain("StrictMode");
    const config = readFileSync(new URL("../../../vite.config.ts", import.meta.url), "utf8");
    expect(config).toContain('"overlay.html"');
    expect(config).toContain('"index.html"');
  });

  it("reads forma-language first and falls back to legacy forma-native-lang", () => {
    expect(LANG_KEY).toBe("forma-language");
    const store = new Map<string, string>([["forma-native-lang", "fr"]]);
    vi.stubGlobal("window", { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } } });
    expect(readOverlayLang()).toBe("fr");
    expect(store.get("forma-language")).toBe("fr");
    store.set("forma-language", "en");
    expect(readOverlayLang()).toBe("en");
  });

  it("keeps the main entry web-like and never mounts the overlay shell there", () => {
    const main = readFileSync(new URL("../../main.tsx", import.meta.url), "utf8");
    expect(main).toContain("<App />");
    expect(main).toContain("installNativeFetch()");
    expect(main).not.toContain("NativeOverlayRoot");
  });

  it("keeps the overlay covered while idle until a launch payload arrives", () => {
    const source = readFileSync(new URL("./NativeOverlayRoot.tsx", import.meta.url), "utf8");
    expect(source).toContain("if (pending) startReveal(pending)");
    expect(source).not.toContain("startReveal(pending ?? {})");
  });
});

describe("native.css", () => {
  it("honors reduced motion, keeps surfaces transparent on the real desktop, and has zero blue", () => {
    const css = readFileSync(new URL("./native.css", import.meta.url), "utf8");
    expect(css).toContain("prefers-reduced-motion");
    expect(css).not.toContain("#1E5A78");
    expect(css).not.toContain("#6CB4D9");
    expect(css).not.toMatch(/blue/i);
    expect(css).toContain("background: transparent !important");
    expect(css).toContain("var(--glass-modal)");
    expect(css).toContain("var(--line-strong)");
    expect(css).toContain("var(--shadow-z3)");
    expect(css).toContain("var(--focus-ring-edge)");
    expect(css).toContain("var(--focus-ring-glow)");
    expect(css).toContain("cubic-bezier(0.22, 1, 0.36, 1)");
  });

  it("removes backdrop blur across the overlay and keeps dock hit regions tight", () => {
    const css = readFileSync(new URL("./native.css", import.meta.url), "utf8");
    expect(css).toContain("-webkit-backdrop-filter: none !important");
    expect(css).toContain("backdrop-filter: none !important");
    expect(css).not.toMatch(/(?:-webkit-)?backdrop-filter:\s*blur/);
    // Scoped surface list only: no universal selector forcing style matching on every node.
    expect(css).not.toMatch(/html\[data-shell="native"\]\s*\*/);
    for (const blurred of [
      ".ns-handle", ".ns-pop", ".forma-lq-bar", ".forma-lq-bubble", ".wd-sp-surface",
      ".wd-sp-tail", ".av-size", ".rp-card", ".rp-dock", ".rp-pin", ".fs-popup",
      ".fcb-surface", ".fc-review", ".outil-ctx-menu", ".outil-dp", ".ep-add-pop",
      ".fq-dialog", ".forma-toast", ".sf-modal-panel", ".forma-glass-bar", ".forma-glass-modal",
      ".forma-glass-popover", ".forma-glass-tooltip", ".forma-travel-lens", ".forma-range-thumb",
      ".fm-measure-lens", ".fm-media-actions", ".fm-media-modal", ".trash-target",
      ".archive-drawer", ".forma-backdrop-scrim", ".wd-menu", ".wd-ex-nav", ".wd-taskbar",
      ".wd-start", '.wd-stage[data-snap="top"]::after',
    ]) {
      expect(css).toContain(blurred);
    }
    expect(css).toMatch(/\.ns-root\s*\{[^}]*pointer-events:\s*none/);
    expect(css).toMatch(/\.ns-handle\s*\{[^}]*pointer-events:\s*auto/);
    expect(css).toMatch(/\.ns-pop\s*\{[^}]*pointer-events:\s*auto/);
    expect(css).toMatch(/\.ns-pop\[data-closing="true"\]\s*\{[^}]*pointer-events:\s*none/);
    expect(css).toMatch(/\.ns-pop\[data-closing="true"\]\s*\{[^}]*animation:\s*ns-pop-out/);
    expect(css).toContain("@keyframes ns-pop-out");
    expect(css).not.toMatch(/transition:[^;]*background/);
    for (const surface of [
      ".forma-lq-bar", ".forma-lq-bubble", ".wd-sp-surface", ".av-size", ".rp-dock", ".fs-popup",
      ".outil-ctx-menu", ".wd-menu", ".trash-target", ".archive-drawer",
    ]) expect(css).toContain(surface);
    expect(css).toContain("background: var(--glass-modal)");
    expect(css).toContain("background: var(--surface)");
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*ns-pop\[data-closing="true"\][\s\S]*animation: none/);
  });

  it("masks the prewarmed stage under the curtain and fire until open", () => {
    const css = readFileSync(new URL("./native.css", import.meta.url), "utf8");
    expect(css).toContain('html[data-shell="native"] .ns-curtain { z-index: 84 !important; }');
    expect(css).toContain('html[data-shell="native"] canvas[data-testid="desktop-burn"] { z-index: 86 !important; }');
    expect(css).toMatch(/\.ns-root\[data-prewarm="true"\]\s*\{[^}]*visibility:\s*hidden[^}]*animation:\s*none/);
    expect(css).toMatch(/\.trait-slot\[data-prewarm="true"\] \.trait-body\s*\{\s*opacity:\s*1/);
  });
});
