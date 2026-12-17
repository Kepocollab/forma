import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NativeDock } from "./NativeDock";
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
    stubInternals(async () => {
      throw new Error("offline");
    });
    await expect(setClickThrough(false)).resolves.toBeUndefined();
    await expect(desktopInfo()).resolves.toBeNull();
    await expect(setHitRegions([[0, 0, 10, 10]])).resolves.toBeUndefined();
    await expect(focusOverlay()).resolves.toBeUndefined();
    await expect(notifyOverlayReady()).resolves.toBeNull();
  });

  it("validates desktopInfo payloads", async () => {
    stubInternals(async () => ({ platform: "mac", version: "0.1.0" }));
    await expect(desktopInfo()).resolves.toEqual({ platform: "mac", version: "0.1.0" });
    vi.unstubAllGlobals();
    stubInternals(async () => ({ platform: "amiga", version: "0.1.0" }));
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
    stubInternals(async () => {
      throw new Error("offline");
    });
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

  it("renders a single native hit target with the Forma handle and no native select", () => {
    const html = renderToStaticMarkup(<NativeDock {...base} />);
    expect(html).toContain("data-native-hit");
    expect(html).toContain('aria-label="Forma"');
    expect(html).toContain('data-testid="native-dock-handle"');
    expect(html).not.toContain("<select");
  });
});

describe("multi-page desktop entry", () => {
  it("ships overlay.html wired to /src/overlay.tsx and a multi-page Vite build", () => {
    const html = readFileSync(new URL("../../../overlay.html", import.meta.url), "utf8");
    expect(html).toContain("<title>Forma Desktop</title>");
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
});
