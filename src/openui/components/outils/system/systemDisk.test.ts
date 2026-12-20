/* Unit tests for SystemMonitor helpers, DiskMap squarify/prune math, props>localStorage precedence, TCC gating & Monid chaining. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createLibrary, Renderer } from "@openuidev/react-lang";
import { afterEach, describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { Surface } from "@/openui/components/LayoutComponents";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { formaLibrary } from "@/openui/library";
import type { DiskNode, SystemProcess } from "@/engine/systemBridgeClient";
import { normalizeNewsSignal, normalizeShoppingReview, normalizeTikTokTrends } from "@/engine/monidNormalize";
import { resetOutilBudgetForTests, saveLastToolState } from "../cadre/outilBudgetStore";
import { buildProductOffers, buildSignalFindings, buildTrendSeries } from "../monid/monidShared";
import { buildMonidReviewMatrixProgram, buildMonidSignalPlanProgram, buildMonidTrendPlanProgram } from "../monid/monidChain";
import { resolveMerchantMediaBadge } from "./brandLogos";
import { pruneDiskTree, squarifyNodes } from "./diskMapLayout";
import { DiskMap, resolveInitialDiskPath, shouldShowDiskTccNotice } from "./DiskMap";
import { DiskTreemapPane } from "./DiskTreemapPane";
import { formatRamRatio, SystemDialsAndWave } from "./SystemDialsAndWave";
import { filterPendingIds, resolveInitialSystemMetric, SystemMonitor } from "./SystemMonitor";
import { sortProcesses } from "./systemMonitorHelpers";

const parser = createParser(formaLibrary.toJSONSchema(), formaLibrary.root);
const syncSystemLib = createLibrary({ id: "test-system-sync", root: "Surface", components: [Surface, SystemMonitor, DiskMap] });
const hostFor = (lang: "fr" | "en"): FormaHost => ({
  workspaceId: "test", lang, readOnly: false, run: null, progress: null, stop: () => undefined, regenerate: () => undefined,
});
const renderSystem = (code: string, lang: "fr" | "en") =>
  renderToStaticMarkup(createElement(FormaHostContext.Provider, { value: hostFor(lang) },
    createElement(Renderer, { response: code, library: syncSystemLib, isStreaming: false })));

afterEach(() => { resetOutilBudgetForTests(); });

function assertValid(code: string) {
  const res = parser.parse(code);
  expect(res.meta.errors, code).toEqual([]);
  expect(res.meta.unresolved, code).toEqual([]);
  expect(res.meta.orphaned, code).toEqual([]);
}

describe("DiskMap squarify & tree pruning", () => {
  const root: DiskNode = {
    id: "root", name: "Macintosh HD", brand: "ssd", tone: "ink", gb: 300,
    children: [
      { id: "media", name: "Médias", brand: "media", tone: "steel", gb: 140 },
      { id: "apps", name: "Applications", brand: "apps", tone: "forest", gb: 100 },
      {
        id: "caches", name: "Caches Dev", brand: "dev", tone: "amber", gb: 60,
        children: [
          { id: "xcode-dd", name: "Xcode DerivedData", brand: "xcode", tone: "amber", gb: 40, purgeId: "xcode-dd" },
          { id: "cargo-cache", name: "Rust .cargo", brand: "rust", tone: "amber", gb: 20, purgeId: "cargo-cache" },
        ],
      },
    ],
  };

  it("produces non-overlapping positive rectangles inside container bounds", () => {
    const rects = squarifyNodes(root.children!, 360, 240, 4);
    expect(rects).toHaveLength(3);
    for (const r of rects) {
      expect(r.w).toBeGreaterThan(10); expect(r.h).toBeGreaterThan(10);
      expect(r.x).toBeGreaterThanOrEqual(0); expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(360.5); expect(r.y + r.h).toBeLessThanOrEqual(240.5);
    }
  });

  it("keeps lopsided TCC-locked disk secondary tiles wide (>=155px) and non-overlapping while preserving exact GB", () => {
    const lopsided: DiskNode[] = [
      { id: "system", name: "Système & Biblio.", brand: "macos", tone: "ink", gb: 109, locked: true },
      { id: "apps", name: "Applications", brand: "apps", tone: "forest", gb: 4.7 },
      { id: "downloads", name: "Téléchargements", brand: "downloads", tone: "terra", gb: 0.3 },
      { id: "docs", name: "Bureau & Docs", brand: "docs", tone: "steel", gb: 0.1 },
      { id: "caches", name: "Caches Dev", brand: "dev", tone: "amber", gb: 0.1 },
    ];
    const rects = squarifyNodes(lopsided, 344, 244, 5);
    expect(rects).toHaveLength(5);
    expect(rects.map((r) => r.node.gb)).toEqual([109, 4.7, 0.3, 0.1, 0.1]);
    for (const r of rects) {
      expect(r.w, r.node.id).toBeGreaterThanOrEqual(155); expect(r.h, r.node.id).toBeGreaterThanOrEqual(40);
      expect(r.x + r.w).toBeLessThanOrEqual(344.5); expect(r.y + r.h).toBeLessThanOrEqual(244.5);
    }
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!, b = rects[j]!;
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(overlapX > 0 && overlapY > 0, `${a.node.id} vs ${b.node.id}`).toBe(false);
      }
    }
  });

  it("prunes purged cache targets and recalculates parent GB totals accurately", () => {
    const afterOne = pruneDiskTree(root, new Set(["xcode-dd"]));
    expect(afterOne.gb).toBe(260);
    const caches = afterOne.children!.find((c) => c.id === "caches");
    expect(caches?.gb).toBe(20);
    expect(caches?.children?.map((c) => c.id)).toEqual(["cargo-cache"]);
    const afterAll = pruneDiskTree(root, new Set(["xcode-dd", "cargo-cache"]));
    expect(afterAll.gb).toBe(240);
    expect(afterAll.children!.find((c) => c.id === "caches")).toBeUndefined();
  });
});

describe("SystemMonitor process sorting & authentic brand logos", () => {
  const procs: SystemProcess[] = [
    { id: "a", name: "Chrome", brand: "chrome", hint: "12 proc", ramGb: 4.1, cpuPct: 12, gpuPct: 6, pids: [1], protected: false },
    { id: "b", name: "Figma", brand: "figma", hint: "3 proc", ramGb: 1.8, cpuPct: 8, gpuPct: 24, pids: [2], protected: false },
    { id: "c", name: "Cargo", brand: "rust", hint: "2 proc", ramGb: 1.2, cpuPct: 58, gpuPct: 1, pids: [3], protected: false },
  ];

  it("sorts processes accurately by RAM, CPU, and GPU", () => {
    expect(sortProcesses(procs, "ram").map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(sortProcesses(procs, "cpu").map((p) => p.id)).toEqual(["c", "a", "b"]);
    expect(sortProcesses(procs, "gpu").map((p) => p.id)).toEqual(["b", "a", "c"]);
  });

  it("resolves real inline brand badges for known stores & media", () => {
    for (const brand of ["Boulanger", "Fnac", "Darty", "Amazon", "LDLC", "The Verge", "TechCrunch", "Hacker News", "Les Échos"]) {
      expect(resolveMerchantMediaBadge(brand), brand).not.toBeNull();
    }
  });
});

describe("Monid Full-Signal retention & 1-click OpenUI chaining", () => {
  it("retains up to 12 merchants, up to 15 TikTok signals with real curves, and up to 12 news summaries", () => {
    const stores = ["Fnac", "Darty", "Boulanger", "Amazon", "LDLC", "Cdiscount", "Rakuten", "Ubaldi"];
    const shopRaw = {
      output: {
        shopping_results: stores.map((s, i) => ({
          title: "Sony WH-1000XM5", extracted_price: 280 + i * 12, source: s,
          product_link: `https://${s.toLowerCase()}.example/p`, rating: 4.5, reviews: 400,
        })),
      },
    };
    const rev = normalizeShoppingReview(shopRaw, "Sony WH-1000XM5", "fr");
    expect(rev?.offers).toHaveLength(8);
    expect(rev?.offers[0]).toContain("|4.5");

    const ttRaw = {
      output: {
        items: Array.from({ length: 12 }, (_, i) => ({
          id: `76000000000000000${10 + i}`, desc: `Trend ${i + 1}`, author: { uniqueId: `u${i}` },
          stats: { playCount: (15 - i) * 180_000 }, video: { cover: `https://cdn.example/${i}.jpg` },
        })),
      },
    };
    const trend = normalizeTikTokTrends(ttRaw, "fr", "Design");
    expect(trend?.topics).toHaveLength(12);
    const series = buildTrendSeries(trend!.topics, "fr");
    expect(series.TikTok.topics).toHaveLength(3);
    expect(series.TikTok.allTopics).toHaveLength(12);

    const newsRaw = {
      output: {
        rows: Array.from({ length: 8 }, (_, i) => ({
          title: `OpenUI article ${i + 1}`, summary: `Summary detail ${i + 1}`,
          source: `Press${i + 1}`, url: `https://press${i + 1}.example/a`,
        })),
      },
    };
    const sig = normalizeNewsSignal(newsRaw, "OpenUI", "fr");
    expect(sig?.findings).toHaveLength(8);
    expect(sig?.findings[0]).toContain("Summary detail 1");
  });

  it("chains all 3 Monid cards into zero-error WeightedMatrix / ChecklistBoard OpenUI programs", () => {
    const offers = buildProductOffers([], "Sony WH-1000XM5", "fr");
    assertValid(buildMonidReviewMatrixProgram("Sony WH-1000XM5", offers, "fr"));
    const series = buildTrendSeries([], "fr");
    assertValid(buildMonidTrendPlanProgram("IA & Design", "TikTok", series.TikTok.allTopics, "fr"));
    const findings = buildSignalFindings([], "fr");
    assertValid(buildMonidSignalPlanProgram("Veille marché", findings, "fr"));
  });
});

describe("SystemMonitor & DiskMap state precedence, RAM ratio & TCC gating", () => {
  it("prioritizes explicit props.metric over localStorage while preserving $state restoration", () => {
    expect(resolveInitialSystemMetric("", "ram", JSON.stringify({ metric: "gpu" }))).toBe("ram");
    expect(resolveInitialSystemMetric("", "cpu", JSON.stringify({ metric: "ram" }))).toBe("cpu");
    expect(resolveInitialSystemMetric(JSON.stringify({ metric: "gpu" }), "ram", JSON.stringify({ metric: "cpu" }))).toBe("gpu");
    expect(resolveInitialSystemMetric("", undefined, JSON.stringify({ metric: "gpu" }))).toBe("gpu");

    saveLastToolState("sys-monitor", JSON.stringify({ metric: "gpu" }));
    expect(renderSystem('root = Surface([sMon])\n$stSystem = ""\nsMon = SystemMonitor("ram", $stSystem, "fr")', "fr")).toContain('data-metric="ram"');
    expect(renderSystem('root = Surface([sMon])\n$stSystem = ""\nsMon = SystemMonitor("cpu", $stSystem, "en")', "en")).toContain('data-metric="cpu"');
    const restored = `root = Surface([sMon])\nsMon = SystemMonitor("ram", ${JSON.stringify(JSON.stringify({ metric: "gpu" }))}, "fr")`;
    expect(renderSystem(restored, "fr")).toContain('data-metric="gpu"');
  });

  it("formats RAM ratio cleanly as '13,1 / 16 Go' (FR) and '13.1 / 16 GB' (EN) and reconciles native pending IDs", () => {
    expect(formatRamRatio(13.1, 16, true)).toBe("13,1 / 16 Go");
    expect(formatRamRatio(13.1, 16, false)).toBe("13.1 / 16 GB");
    const dialHtml = renderToStaticMarkup(createElement(SystemDialsAndWave, {
      metric: "ram", onSelectMetric: () => undefined, ramPct: 82, cpuPct: 48, gpuPct: 24,
      usedGb: 13.1, totalGb: 16, cpuCores: 10, isWindows: false, activeWave: [70, 75, 82], fr: true,
    }));
    expect(dialHtml).toContain("13,1 / 16 Go");
    expect(dialHtml).not.toContain("13,1 Go / 16");
    expect(filterPendingIds(["chrome", "figma"], new Set(["figma"]))).toEqual(["figma"]);
    expect(filterPendingIds(["chrome"], new Set())).toEqual([]);
  });

  it("prioritizes explicit props.focus over localStorage on fresh /disk and /disk <focus>", () => {
    expect(resolveInitialDiskPath("", "root", JSON.stringify({ pathIds: ["caches"] }))).toEqual([]);
    expect(resolveInitialDiskPath("", "downloads", JSON.stringify({ pathIds: ["caches"] }))).toEqual(["downloads"]);
    expect(resolveInitialDiskPath(JSON.stringify({ pathIds: ["caches"] }), "root", null)).toEqual(["caches"]);
    expect(resolveInitialDiskPath(JSON.stringify({ pathIds: [] }), "caches", JSON.stringify({ pathIds: ["caches"] }))).toEqual([]);
    expect(resolveInitialDiskPath("", undefined, JSON.stringify({ pathIds: ["media"] }))).toEqual(["media"]);

    saveLastToolState("disk-map", JSON.stringify({ pathIds: ["caches"] }));
    expect(renderSystem('root = Surface([sDisk])\n$stDisk = ""\nsDisk = DiskMap("root", $stDisk, "fr")', "fr")).toContain('data-path=""');
    expect(renderSystem('root = Surface([sDisk])\n$stDisk = ""\nsDisk = DiskMap("downloads", $stDisk, "en")', "en")).toContain('data-path="downloads"');
  });

  it("hides macOS TCC notice outside native mode and shows it only when mode === 'native' && tccLocked", () => {
    expect(shouldShowDiskTccNotice({ mode: "demo", tccLocked: true })).toBe(false);
    expect(shouldShowDiskTccNotice({ mode: "native", tccLocked: false })).toBe(false);
    expect(shouldShowDiskTccNotice({ mode: "native", tccLocked: true })).toBe(true);
    expect(shouldShowDiskTccNotice(null)).toBe(false);

    const trail: DiskNode[] = [{
      id: "root", name: "Macintosh HD", brand: "ssd", tone: "ink", gb: 200,
      children: [{ id: "system", name: "Système & Biblio.", brand: "macos", tone: "ink", gb: 66.5, locked: true }],
    }];
    const base = {
      trail, pathIds: [] as string[], usedGb: 200, flipToken: 0, fr: true,
      captureRef: { current: () => undefined }, onNavigate: () => undefined, onPurgeId: () => undefined,
    };
    const demoHtml = renderToStaticMarkup(createElement(DiskTreemapPane, { ...base, mode: "demo", tccLocked: true }));
    expect(demoHtml).not.toContain("dsk-tcc");
    expect(demoHtml).not.toContain("Accès complet au disque");
    expect(demoHtml).not.toContain("dsk-tile-lock");
    const nativeFr = renderToStaticMarkup(createElement(DiskTreemapPane, { ...base, mode: "native", tccLocked: true }));
    expect(nativeFr).toContain("dsk-tcc");
    expect(nativeFr).toContain("Accès complet au disque requis pour Mail et Messages (macOS).");
    expect(renderToStaticMarkup(createElement(DiskTreemapPane, { ...base, fr: false, mode: "native", tccLocked: true }))).toContain("Full Disk Access needed for Mail &amp; Messages (macOS).");
    expect(renderToStaticMarkup(createElement(DiskTreemapPane, { ...base, mode: "native", tccLocked: false }))).not.toContain("dsk-tcc");

    const shortDrillTrail: DiskNode[] = [{
      id: "root", name: "Macintosh HD", brand: "ssd", tone: "ink", gb: 115,
      children: [
        { id: "system", name: "Système & Biblio.", brand: "macos", tone: "ink", gb: 109, locked: true },
        { id: "apps", name: "Applications", brand: "apps", tone: "forest", gb: 4.7, children: [{ id: "app-chrome", name: "Chrome", brand: "chrome", tone: "forest", gb: 1.2 }] },
        { id: "downloads", name: "Téléchargements", brand: "downloads", tone: "terra", gb: 0.3 },
        { id: "docs", name: "Bureau & Docs", brand: "docs", tone: "steel", gb: 0.2 },
        { id: "caches", name: "Caches Dev", brand: "dev", tone: "amber", gb: 0.1 },
      ],
    }];
    const shortHtml = renderToStaticMarkup(createElement(DiskTreemapPane, { ...base, trail: shortDrillTrail, mode: "native", tccLocked: true }));
    expect(shortHtml).toContain("dsk-tile-inline");
    expect(shortHtml).toContain("dsk-tile-arrow");
  });
});
