/* Unit tests for runPaperBurn dataset.collapsed cleanup, native Rust disk EN/FR localization, and cross-OS web demo metadata. */
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  demoDiskStatus, demoSystemStatus, fetchDiskStatus, fetchSystemStatus, localizeDiskNode,
  localizeDiskStatus, resetSystemBridgeCooldownForTests, resolveSystemIconUrl, type DiskStatus,
} from "@/engine/systemBridgeClient";
import { BrandAppLogo } from "./brandLogos";
import { runPaperBurn } from "./paperBurnFx";

interface FakeEl {
  className: string;
  dataset: Record<string, string | undefined>;
  style: Record<string, string>;
  classList: { contains: (c: string) => boolean };
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
  setAttribute: () => void;
  appendChild: () => void;
  remove: () => void;
  getContext: () => null;
}

function makeFakeElement(slotClass = "sys-row-slot"): FakeEl {
  return {
    className: slotClass,
    dataset: {},
    style: { clipPath: "", opacity: "" },
    classList: { contains: (c: string) => c === slotClass },
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 320, height: 40 }),
    setAttribute: () => {},
    appendChild: () => {},
    remove: () => {},
    getContext: () => null,
  };
}

function stubBurnBrowserEnv() {
  const rafQueue = new Map<number, FrameRequestCallback>();
  const timers = new Map<number, () => void>();
  let nextId = 1;
  let now = 1000;

  const setTimeoutStub = (fn: () => void) => {
    const id = nextId++;
    timers.set(id, fn);
    return id;
  };
  const clearTimeoutStub = (id: number) => { timers.delete(id); };

  vi.stubGlobal("window", {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    setTimeout: setTimeoutStub,
    clearTimeout: clearTimeoutStub,
  });
  vi.stubGlobal("document", {
    documentElement: { classList: { contains: () => false }, dataset: {} },
    body: { appendChild: () => {} },
    createElement: () => makeFakeElement("portal"),
  });
  vi.stubGlobal("performance", { now: () => now });
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = nextId++;
    rafQueue.set(id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { rafQueue.delete(id); });

  return {
    stepFrame(ms: number) {
      now = ms;
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(now);
    },
    flushTimers() {
      const fns = Array.from(timers.values());
      timers.clear();
      for (const fn of fns) fn();
    },
  };
}

afterEach(() => {
  resetSystemBridgeCooldownForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("runPaperBurn rollback & cancel cleanup", () => {
  it("clears dataset.collapsed before onComplete so failed native kill/purge rollback never stays collapsed", () => {
    const env = stubBurnBrowserEnv();
    const target = makeFakeElement("sys-row-slot");
    let collapsedInsideComplete: string | undefined = "not-called";
    let calls = 0;

    runPaperBurn(target as unknown as HTMLElement, () => {
      calls += 1;
      collapsedInsideComplete = target.dataset.collapsed;
    }, 500);

    env.stepFrame(1440); // rawT = 0.88 >= 0.82 -> triggers collapse
    expect(target.dataset.collapsed).toBe("true");

    env.stepFrame(1520); // rawT = 1.0 -> schedules collapseTimer(finish, 140)
    env.flushTimers();

    expect(calls).toBe(1);
    expect(collapsedInsideComplete).toBeUndefined();
    expect(target.dataset.collapsed).toBeUndefined();
    expect(target.style.clipPath).toBe("");
    expect(target.style.opacity).toBe("");
  });

  it("clears dataset.collapsed and styles when cancelled mid-collapse without invoking onComplete", () => {
    const env = stubBurnBrowserEnv();
    const target = makeFakeElement("dsk-row-slot");
    const onComplete = vi.fn();

    const cancel = runPaperBurn(target as unknown as HTMLElement, onComplete, 500);
    env.stepFrame(1440);
    expect(target.dataset.collapsed).toBe("true");

    cancel();
    expect(target.dataset.collapsed).toBeUndefined();
    expect(target.style.clipPath).toBe("");
    expect(target.style.opacity).toBe("");
    expect(onComplete).not.toHaveBeenCalled();
  });
});

describe("localizeDiskStatus (native Rust payloads FR <-> EN)", () => {
  const nativeMacFrPayload: DiskStatus = {
    mode: "native", os: "macos", volume: "Macintosh HD", totalGb: 460, usedGb: 220, freeGb: 240, usedPct: 48, tccLocked: true,
    root: {
      id: "root", name: "Macintosh HD", brand: "ssd", tone: "ink", gb: 220,
      children: [
        { id: "system", name: "Système & Biblio.", brand: "macos", tone: "ink", gb: 110, locked: true },
        {
          id: "media", name: "Médias", brand: "media", tone: "steel", gb: 40,
          children: [
            { id: "dir-pictures", name: "Photos", brand: "photos", tone: "steel", gb: 20 },
            { id: "dir-movies", name: "Vidéos", brand: "media", tone: "steel", gb: 12 },
            { id: "dir-music", name: "Musique", brand: "media", tone: "steel", gb: 8 },
          ],
        },
        {
          id: "docs", name: "Bureau & Docs", brand: "docs", tone: "steel", gb: 25,
          children: [
            { id: "dir-desktop", name: "Bureau", brand: "docs", tone: "steel", gb: 10 },
            { id: "dir-documents", name: "Documents", brand: "docs", tone: "steel", gb: 15 },
          ],
        },
        { id: "apps", name: "Applications", brand: "apps", tone: "forest", gb: 20 },
        { id: "caches", name: "Caches Dev", brand: "dev", tone: "amber", gb: 15 },
        { id: "downloads", name: "Téléchargements", brand: "downloads", tone: "terra", gb: 10 },
      ],
    },
    reclaimable: [],
  };

  it("localizes canonical macOS disk categories & subdirectories cleanly to pure English", () => {
    const en = localizeDiskStatus(nativeMacFrPayload, "en");
    const kids = en.root.children ?? [];
    expect(kids.map((n) => n.name)).toEqual([
      "System & Library", "Media", "Desktop & Docs", "Applications", "Dev Caches", "Downloads",
    ]);
    expect(kids.find((n) => n.id === "media")?.children?.map((c) => c.name)).toEqual(["Photos", "Movies", "Music"]);
    expect(kids.find((n) => n.id === "docs")?.children?.map((c) => c.name)).toEqual(["Desktop", "Documents"]);
  });

  it("localizes Windows default Local Disk (C:) volume and system category in both EN and FR", () => {
    const winRaw: DiskStatus = {
      ...nativeMacFrPayload,
      os: "windows",
      volume: "Disque local (C:)",
      root: {
        id: "root", name: "Disque local (C:)", brand: "ssd", tone: "ink", gb: 220,
        children: [{ id: "system", name: "Système & Fichiers", brand: "windows", tone: "ink", gb: 110 }],
      },
    };
    const en = localizeDiskStatus(winRaw, "en");
    expect(en.volume).toBe("Local Disk (C:)");
    expect(en.root.name).toBe("Local Disk (C:)");
    expect(en.root.children?.[0]?.name).toBe("System & Files");

    const fr = localizeDiskStatus(en, "fr");
    expect(fr.volume).toBe("Disque local (C:)");
    expect(fr.root.name).toBe("Disque local (C:)");
    expect(fr.root.children?.[0]?.name).toBe("Système & Fichiers");
  });
});

describe("Cross-OS web preview demo metadata", () => {
  it("uses windows OS brand and GB unit in EN on Windows browsers while staying mode='demo'", () => {
    vi.stubGlobal("navigator", { platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" });
    const sysEn = demoSystemStatus("en");
    expect(sysEn.mode).toBe("demo");
    expect(sysEn.os).toBe("windows");
    expect(sysEn.machine).toBe("Windows 11 · 16 GB");

    const sysFr = demoSystemStatus("fr");
    expect(sysFr.os).toBe("windows");
    expect(sysFr.machine).toBe("Windows 11 · 16 Go");

    const diskEn = demoDiskStatus("en");
    expect(diskEn.mode).toBe("demo");
    expect(diskEn.os).toBe("windows");
    expect(diskEn.volume).toBe("Local Disk (C:)");
    expect(diskEn.root.name).toBe("Local Disk (C:)");
    expect(diskEn.tccLocked).toBe(false);
  });

  it("uses macos OS brand and GB unit in EN on macOS browsers", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5)" });
    const sysEn = demoSystemStatus("en");
    expect(sysEn.mode).toBe("demo");
    expect(sysEn.os).toBe("macos");
    expect(sysEn.machine).toBe("Apple Silicon Mac · 16 GB");

    const diskEn = demoDiskStatus("en");
    expect(diskEn.mode).toBe("demo");
    expect(diskEn.os).toBe("macos");
    expect(diskEn.volume).toBe("Macintosh HD");
  });

  it("never poisons bridgeDeadUntil on StrictMode/lang-switch AbortError", async () => {
    const ac = new AbortController();
    ac.abort();
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "AbortError" }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true, os: "macos", machine: "Mac", memTotalGb: 16, memUsedGb: 8, memPct: 50,
        swapUsedGb: 0, cpuPct: 12, cpuCores: 8, gpuPct: 5, processes: [],
      }), { status: 200 }))
      .mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "AbortError" }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true, os: "windows", volume: "Local Disk (D:)", totalGb: 512, usedGb: 200, freeGb: 312,
        usedPct: 39, tccLocked: false, root: { id: "root", name: "Local Disk (D:)", brand: "ssd", tone: "ink", gb: 200, children: [] }, reclaimable: [],
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await fetchSystemStatus("en", ac.signal);
    const liveSys = await fetchSystemStatus("en");
    expect(liveSys.mode).toBe("native");

    await fetchDiskStatus("fr", ac.signal);
    const liveDisk = await fetchDiskStatus("fr");
    expect(liveDisk.mode).toBe("native");
    expect(liveDisk.volume).toBe("Disque local (D:)");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe("native system icon resolution & BrandAppLogo", () => {
  it("validates iconKey and resolves native Tauri sidecar vs web URLs", () => {
    for (const bad of ["", undefined, "../etc", "Antigravity", "my app", "a".repeat(65)]) expect(resolveSystemIconUrl(bad)).toBeNull();
    vi.stubGlobal("location", { protocol: "https:", hostname: "forma.app", search: "" });
    expect(resolveSystemIconUrl("antigravity")).toBe("/api/system/icon?key=antigravity");
    vi.stubGlobal("location", { protocol: "tauri:", hostname: "localhost", search: "" });
    expect(resolveSystemIconUrl("antigravity")).toBe("http://127.0.0.1:4319/api/system/icon?key=antigravity");
    vi.stubGlobal("location", { protocol: "http:", hostname: "tauri.localhost", search: "" });
    expect(resolveSystemIconUrl("antigravity")).toBe("http://127.0.0.1:4319/api/system/icon?key=antigravity");
  });

  it("preserves iconKey on Applications children in localizeDiskNode", () => {
    const apps = { id: "apps", name: "Applications", brand: "apps", tone: "forest" as const, gb: 12, children: [{ id: "app-ag", name: "Antigravity", brand: "antigravity", iconKey: "antigravity", tone: "forest" as const, gb: 2 }] };
    expect(localizeDiskNode(apps, "macos", "en").children?.[0]?.iconKey).toBe("antigravity"); expect(localizeDiskNode(apps, "macos", "fr").children?.[0]?.iconKey).toBe("antigravity");
  });

  it("renders native <img> with load fade-in and error fallback to vector SVG", async () => {
    vi.stubGlobal("location", { protocol: "https:", hostname: "forma.app", search: "" });
    expect(renderToStaticMarkup(createElement(BrandAppLogo, { brand: "chrome", size: 22 }))).not.toContain("<img");
    const html = renderToStaticMarkup(createElement(BrandAppLogo, { brand: "antigravity", name: "Antigravity", size: 22, iconKey: "antigravity" }));
    expect(html).toContain('data-native-icon="antigravity"'); expect(html).not.toContain('data-loaded="true"');
    type NodeEl = ReactElement<{ children?: NodeEl[]; "data-hidden"?: string; "data-loaded"?: string; "data-native-icon"?: string; onLoad?: () => void; onError?: () => void }>;
    const states: unknown[] = []; const deps: Array<readonly unknown[] | undefined> = []; let si = 0, ei = 0;
    const eq = (a?: readonly unknown[], b?: readonly unknown[]) => Boolean(a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i])));
    vi.resetModules();
    vi.doMock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), useRef: <T,>(v: T) => ({ current: v }),
      useEffect: (fn: () => void, d?: readonly unknown[]) => { const i = ei++; if (!eq(deps[i], d)) { deps[i] = d; fn(); } },
      useState: <T,>(v: T) => { const i = si++; if (!(i in states)) states[i] = v; return [states[i] as T, (n: T) => { states[i] = n; }] as const; } }));
    try {
      const { BrandAppLogo: StatefulLogo } = await import("./brandLogos");
      const wrap = StatefulLogo({ brand: "antigravity", name: "Antigravity", size: 22, iconKey: "antigravity" });
      const draw = () => { si = 0; ei = 0; return (wrap.type as unknown as (p: unknown) => NodeEl)(wrap.props); };
      const init = draw(); const img = init.props.children![1]!;
      expect(img.props["data-native-icon"]).toBe("antigravity"); expect(img.props["data-loaded"]).toBeUndefined();
      img.props.onLoad!(); const loaded = draw();
      expect(loaded.props.children![1]!.props["data-loaded"]).toBe("true"); expect(loaded.props.children![0]!.props["data-hidden"]).toBe("true");
      loaded.props.children![1]!.props.onError!(); expect(draw().type).toBe("svg");
    } finally { vi.doUnmock("react"); vi.resetModules(); }
  });
});
