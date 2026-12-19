import { afterEach, describe, expect, it, vi } from "vitest";
import { applyMainLang, applyMainTheme, installMainResumeHandshake, LANG_SYNC_EVENT } from "./mainHandshake";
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
