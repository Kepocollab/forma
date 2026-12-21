import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasHigherPriorityEscapeTarget } from "../desktopOverlayProgramChecks";
import { isEscapeBlockedByUi } from "../link/linkPerch";
import { resolveDesktopIconClick, type IconClickState } from "../DesktopIcons";
import { clampWindowBox } from "../useWindowGestures";
import { chromeBookmarks, CHROME_DAILY_NOTES_URL, resolveOmniboxInput } from "../chromeSites";
import { createInitialFs } from "../explorerFs";
import { autosaveReopenedCreation } from "../savedCreationSync";
import { saveOverlayRichCreation } from "../creationsBridge";
import { extractSingleToolProgram } from "@/storage/creationPreview";
import {
  CREATIONS_STORAGE_KEY,
  getSavedCreationById,
  getSavedCreations,
  renameCreation,
  resetSavedCreationsForTests,
  saveCreation,
  syncSavedCreationsFromStorage,
} from "@/storage/savedCreations";
import { resolveInkStyle } from "./LassoCanvas2d";
import { handDrawnLoopPath } from "./LassoAnchoredSvg";
import { hasCircleableTarget } from "./lassoFallbackState";
import { getLassoRefineGuide } from "./lassoRefinePrompts";
import { HIGHER_ESC_OVERLAY_SELECTOR } from "./LassoLayer";
import { createLassoSessionController } from "./useLassoSession";
import type { LassoPoint, LassoRegionCapture } from "./lassoTypes";

const { captureDomMock } = vi.hoisted(() => ({ captureDomMock: vi.fn() }));
vi.mock("./lassoDomCapture", () => ({ captureLassoDomRegion: captureDomMock }));

const LOOP_PTS: readonly LassoPoint[] = [
  { x: 100, y: 100, t: 0, w: 3 }, { x: 180, y: 95, t: 16, w: 3 }, { x: 240, y: 130, t: 32, w: 3 },
  { x: 235, y: 205, t: 48, w: 3 }, { x: 155, y: 225, t: 64, w: 3 }, { x: 96, y: 180, t: 80, w: 3 },
];

const store = new Map<string, string>();
const mockStorage: Storage = {
  get length() { return store.size; },
  clear: () => { store.clear(); },
  getItem: (k: string) => store.get(k) ?? null,
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  removeItem: (k: string) => { store.delete(k); },
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
};

beforeEach(() => {
  store.clear();
  captureDomMock.mockReset();
  try { Object.defineProperty(globalThis, "localStorage", { value: mockStorage, configurable: true }); } catch { /* ignore */ }
  resetSavedCreationsForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Wave 2 Lot B — P0 Lasso trace visibility & provisional anchored loop", () => {
  it("resolveInkStyle never returns an unresolved var(...) string and resolves hex fallbacks in light/dark", () => {
    vi.stubGlobal("document", { documentElement: { dataset: { theme: "light" }, classList: { contains: () => false } } });
    vi.stubGlobal("getComputedStyle", () => ({
      getPropertyValue: (name: string) => (name === "--ink-steel" ? "var(--ink-steel)" : ""),
    }));
    expect(resolveInkStyle(null, false).color).toBe("#1E5A78");
    expect(resolveInkStyle(null, true).color).toBe("#B45309");
    vi.stubGlobal("document", { documentElement: { dataset: { theme: "dark" }, classList: { contains: () => true } } });
    expect(resolveInkStyle(null, false).color).toBe("#6CB4D9");
    expect(resolveInkStyle(null, true).color).toBe("#E9A84C");
  });

  it("handDrawnLoopPath emits a closed smooth quadratic SVG path for >= 6 points and empty for < 6", () => {
    expect(handDrawnLoopPath(LOOP_PTS.slice(0, 5))).toBe("");
    const d = handDrawnLoopPath(LOOP_PTS);
    expect(d.startsWith("M ")).toBe(true);
    expect(d).toContain(" Q ");
    expect(d.endsWith(" Z")).toBe(true);
  });

  it("emits phase='absorbing' with provisional region synchronously BEFORE captureRegion resolves, and restores if capture fails", async () => {
    let resolveCap!: (val: LassoRegionCapture | null) => void;
    const pendingCap = new Promise<LassoRegionCapture | null>((r) => { resolveCap = r; });
    captureDomMock.mockReturnValueOnce(pendingCap);
    const ctrl = createLassoSessionController({ lang: "fr", isNative: false, hasLiveKey: false });
    await ctrl.arm();
    const run = ctrl.handleStrokeComplete(LOOP_PTS);
    // Synchronously visible at t = 0 ms while DOM/OS capture is still pending!
    expect(ctrl.getSnapshot().phase).toBe("absorbing");
    expect(ctrl.getSnapshot().regions.length).toBe(1);
    expect(ctrl.getSnapshot().regions[0]?.points?.length).toBe(LOOP_PTS.length);
    expect(ctrl.getSnapshot().regions[0]?.rect.w).toBeGreaterThan(100);
    resolveCap(null);
    await run;
    expect(ctrl.getSnapshot().phase).toBe("idle");
    expect(ctrl.getSnapshot().regions.length).toBe(0);
    ctrl.dispose();
  });

  it("hasCircleableTarget ignores elements inside [data-lasso-chrome]", () => {
    const insideChrome = { closest: (sel: string) => (sel === "[data-lasso-chrome]" ? {} : null) };
    const realTarget = { closest: () => null };
    vi.stubGlobal("document", { querySelectorAll: () => [insideChrome] });
    expect(hasCircleableTarget(".wd-win")).toBe(false);
    vi.stubGlobal("document", { querySelectorAll: () => [insideChrome, realTarget] });
    expect(hasCircleableTarget(".wd-win")).toBe(true);
  });

  it("clears stale pendingCrossRaw when Double Lasso step 2 capture returns null and keeps canvas observers mount-only", async () => {
    const r1: LassoRegionCapture = {
      id: "r1", rect: { x: 100, y: 100, w: 140, h: 120 }, points: LOOP_PTS,
      textBlocks: [{ id: "b1", text: "Train Direct 42 €", rect: { x: 105, y: 105, w: 120, h: 20 } }],
      textSummary: "[b1] Train Direct 42 €", maskedCount: 0, privateHit: false, sourceKind: "dom",
    };
    const rNext: LassoRegionCapture = { ...r1, textSummary: "[b1] Bus Express 19 €", textBlocks: [{ id: "b1", text: "Bus Express 19 €", rect: { x: 105, y: 105, w: 120, h: 20 } }] };
    captureDomMock.mockResolvedValueOnce(r1).mockResolvedValueOnce(null).mockResolvedValueOnce(rNext);
    const ctrl = createLassoSessionController({ lang: "fr", isNative: false, hasLiveKey: false });
    await ctrl.arm({ cross: true });
    await ctrl.handleStrokeComplete(LOOP_PTS);
    expect(ctrl.getSnapshot().phase).toBe("armed");
    expect(ctrl.getSnapshot().regions).toHaveLength(1);
    await ctrl.handleStrokeComplete(LOOP_PTS);
    expect(ctrl.getSnapshot().phase).toBe("idle");
    await ctrl.arm({ cross: true });
    await ctrl.handleStrokeComplete(LOOP_PTS);
    expect(ctrl.getSnapshot().phase).toBe("armed");
    expect(ctrl.getSnapshot().regions).toHaveLength(1);
    ctrl.dispose();

    const canvasSrc = readFileSync(path.resolve(process.cwd(), "src/desktop/lasso/LassoCanvas2d.tsx"), "utf8");
    expect(canvasSrc).toContain("resolveInkStyle(canvasRef.current, crossRef.current, accentRef.current)");
    expect(canvasSrc).toContain('if (ctxRef.current) drawSpline(ctxRef.current, w, h, pts, style, 1, mode === "handoff");');
  });
});

describe("Wave 2 Lot B — Adaptive Refine prompts", () => {
  it("returns primitive-specific placeholder and 2 quiet chips in FR and EN", () => {
    const codes = [
      't = TranslateCard("Hi", "EN → FR")',
      'f = LiveFormula("Net", "a", $v, "€", [v1])',
      's = ScatterPlot("Bench", "Prix", "Score", "min", "max", $s, [p1])',
      'st = StepFlow("Fix", "row", $a, [n1])',
      'ax = AxisCompare("Train", "Bus", "Train", [r1])',
      'ex = AnnotatedExcerpt("Clause", $h, [t1], [n1])',
      'sc = InkScene(320, 160, "amber", $f, [p1], [c1])',
      'gl = GlossCard("Doppler", "Phys", "Shift")',
      "root = Surface([])",
    ];
    for (const code of codes) {
      const fr = getLassoRefineGuide(code, "fr");
      const en = getLassoRefineGuide(code, "en");
      expect(fr.placeholder.length).toBeGreaterThan(8);
      expect(en.placeholder.length).toBeGreaterThan(8);
      expect(fr.chips).toHaveLength(2);
      expect(en.chips).toHaveLength(2);
    }
    expect(getLassoRefineGuide('f = LiveFormula("x", "a", $v, "€", [])', "en").placeholder).not.toBe(
      getLassoRefineGuide('t = TranslateCard("Hi", "EN → FR")', "en").placeholder,
    );
  });
});

describe("Wave 2 Lot B — Multi-Notebook autosave, dynamic $notebook* rename & secret-leak refusal", () => {
  const MULTI_NB = [
    '$notebook = ""',
    '$notebook2 = ""',
    'nb1 = NotebookBoard("Alpha", "lined", ["• One"], $notebook, "fr")',
    'nb2 = NotebookBoard("Beta", "grid", ["• Two"], $notebook2, "fr")',
    "root = Surface([nb1, nb2])",
  ].join("\n");

  it("extractSingleToolProgram isolates the exact NotebookBoard matching preferredStateVar", () => {
    const isolated = extractSingleToolProgram(MULTI_NB, "NotebookBoard", "$notebook2");
    expect(isolated).toContain('$notebook2 = ""');
    expect(isolated).toContain('nb2 = NotebookBoard("Beta"');
    expect(isolated).toContain("root = Surface([nb2])");
    expect(isolated).not.toContain("nb1 =");
    expect(isolated).not.toContain('$notebook = ""');
  });

  it("autosaveReopenedCreation updates only the targeted Notebook when 2 Notebooks share a Surface", () => {
    const betaState = JSON.stringify({ paperStyle: "grid", activeIdx: 0, pages: [{ id: "p1", title: "Beta", rows: [], freeText: "v1", paperStyle: "grid" }] });
    const betaEdited = JSON.stringify({ paperStyle: "grid", activeIdx: 0, pages: [{ id: "p1", title: "Beta", rows: [], freeText: "v2 edited", paperStyle: "grid" }] });
    const created = saveCreation({
      kind: "notebook", title: "Beta",
      code: '$notebook2 = ""\nnb2 = NotebookBoard("Beta", "grid", ["• Two"], $notebook2, "fr")\nroot = Surface([nb2])',
      state: { $notebook2: betaState },
    }).item;
    const saved = autosaveReopenedCreation({
      creation: created, code: MULTI_NB,
      state: { $notebook: '{"pages":[{"title":"Alpha"}]}', $notebook2: betaEdited },
    });
    expect(saved?.code).toContain("nb2 = NotebookBoard");
    expect(saved?.code).not.toContain("nb1 = NotebookBoard");
    expect(saved?.state.$notebook2).toBe(betaEdited);
    expect(saved?.state.$notebook).toBeUndefined();
    expect(getSavedCreationById(created.id)?.state.$notebook2).toBe(betaEdited);

    const parenNb = saveCreation({
      kind: "notebook", title: "Notes (2)",
      code: '$notebook2 = ""\nnb2 = NotebookBoard("Notes (2)", "grid", ["• Two"], $notebook2, "fr")\nroot = Surface([nb2])',
      state: { $notebook2: betaState },
    }).item;
    const parenMulti = MULTI_NB.replace('NotebookBoard("Beta"', 'NotebookBoard("Notes (2)"');
    const savedParen = autosaveReopenedCreation({
      creation: parenNb, code: parenMulti,
      state: { $notebook: '{"pages":[{"title":"Alpha"}]}', $notebook2: betaEdited },
    });
    expect(savedParen?.code).toContain('nb2 = NotebookBoard("Notes (2)"');
    expect(savedParen?.state.$notebook2).toBe(betaEdited);
    expect(savedParen?.state.$notebook).toBeUndefined();
  });

  it("renameCreation syncs dynamic $notebook2 page title", () => {
    const nb2Json = JSON.stringify({ activeIdx: 0, pages: [{ id: "p1", title: "Beta", rows: [], freeText: "" }] });
    const { item } = saveCreation({
      kind: "notebook", title: "Beta",
      code: '$notebook2 = ""\nnb2 = NotebookBoard("Beta", "grid", [], $notebook2, "fr")\nroot = Surface([nb2])',
      state: { $notebook2: nb2Json },
    });
    const renamed = renameCreation(item.id, "Sprint Notes");
    expect(renamed?.title).toBe("Sprint Notes");
    const parsed = JSON.parse(String(renamed?.state.$notebook2)) as { pages: Array<{ title: string }> };
    expect(parsed.pages[0]?.title).toBe("Sprint Notes");
  });

  it("refuses empty/secret-leaking saveCreation & saveOverlayRichCreation and reviveCreation rejects empty code", () => {
    const secret = ["sk", "live", "AbCdEfGhIjKlMnOpQrStUvWx"].join("_");
    const leakRes = saveCreation({ kind: "rich", title: "Leak", code: `c = RichCard("${secret}")` });
    expect(leakRes.refused).toBe(true);
    expect(getSavedCreations()).toHaveLength(0);
    expect(saveOverlayRichCreation({
      title: "Leak", el: null, code: `c = RichCard("${secret}")`, state: {}, savedIds: new Map(),
    })).toBeNull();
    store.set(CREATIONS_STORAGE_KEY, JSON.stringify([
      { v: 1, id: "empty-1", kind: "rich", title: "Broken", ink: "amber", code: "   ", state: {}, createdAt: 1, updatedAt: 1 },
      { v: 1, id: "ok-1", kind: "rich", title: "Valid", ink: "amber", code: 'r = RichCard("ok")', state: {}, createdAt: 2, updatedAt: 2 },
    ]));
    expect(syncSavedCreationsFromStorage().map((c) => c.id)).toEqual(["ok-1"]);
  });
});

describe("Wave 2 Lot B — Escape ladder, Showcase document, Touch & Native bottom inset", () => {
  it("blocks Escape across Lasso, Desktop overlay, and Link when modal/menu/start/resizing is open and unblocks when closed", () => {
    const required = [
      '.forma-modal-sheet:not([data-closing="true"])',
      '.sf-modal-backdrop:not([data-closing="true"])',
      '.forma-select-menu:not([data-closing="true"])',
      '.lasso-surface[data-resizing="true"]',
      '.wd-menu:not([data-closing="true"])',
      '.wd-start:not([data-closing="true"])',
    ];
    for (const sel of required) expect(HIGHER_ESC_OVERLAY_SELECTOR).toContain(sel);
    const liveModalSrc = readFileSync(path.resolve(process.cwd(), "src/components/LiveConnectModal.tsx"), "utf8");
    const layerSrc = readFileSync(path.resolve(process.cwd(), "src/desktop/lasso/LassoLayer.tsx"), "utf8");
    const taskbarSrc = readFileSync(path.resolve(process.cwd(), "src/desktop/WindowsTaskbar.tsx"), "utf8");
    expect(liveModalSrc).toContain('.forma-select-menu:not([data-closing="true"]), .fs-popup:not([data-closing="true"])');
    expect(layerSrc).toContain("streaming: isStreaming || isAbsorbing");
    expect(layerSrc).toContain('(action === "dismiss" || action === "disarm") && hasHigherEscapeOverlay()');
    expect(taskbarSrc).toContain("!e.defaultPrevented && !e.isComposing && e.key === \"Escape\"");

    let activeSel: string | null = ".wd-start";
    const doc = {
      documentElement: { dataset: {} },
      querySelector: (selector: string) => (activeSel && selector.includes(activeSel) ? ({}) : null),
    };
    vi.stubGlobal("document", doc);
    expect(hasHigherPriorityEscapeTarget()).toBe(true);
    expect(isEscapeBlockedByUi({ key: "Escape", isComposing: false, defaultPrevented: false } as KeyboardEvent)).toBe(true);
    activeSel = null;
    expect(hasHigherPriorityEscapeTarget()).toBe(false);
    expect(isEscapeBlockedByUi({ key: "Escape", isComposing: false, defaultPrevented: false } as KeyboardEvent)).toBe(false);
  });

  it("seeds Everyday 4-in-1 Showcase Document in Documents while keeping Budget_Q4.csv and pins it as Chrome 1st bookmark", () => {
    const frDocs = createInitialFs("fr").filter((n) => n.parentId === "documents");
    const enDocs = createInitialFs("en").filter((n) => n.parentId === "documents");
    expect(frDocs.some((n) => n.id === "doc-daily-notes" && n.name === "Carnet_Jour.html")).toBe(true);
    expect(enDocs.some((n) => n.id === "doc-daily-notes" && n.name === "Daily_Notes.html")).toBe(true);
    expect(frDocs.some((n) => n.id === "doc-budget-csv")).toBe(true);
    expect(chromeBookmarks("fr")[0]?.url).toBe(CHROME_DAILY_NOTES_URL);
    expect(chromeBookmarks("en")[0]?.url).toBe(CHROME_DAILY_NOTES_URL);
    expect(resolveOmniboxInput("chrome://daily-notes", "en").url).toBe(CHROME_DAILY_NOTES_URL);
  });

  it("opens regular desktop icons on single tap when coarse=true and respects dynamic bottomInset in clampWindowBox", () => {
    const state: IconClickState = { lastTap: null, lastRunAt: 0 };
    expect(resolveDesktopIconClick({ id: "chrome" }, false, 1000, state, true)).toEqual({ run: true, select: true });
    expect(clampWindowBox({ x: 20, y: 780, width: 500, height: 400 }, 1280, 800, 48).y).toBe(800 - 48 - 44);
    expect(clampWindowBox({ x: 20, y: 780, width: 500, height: 400 }, 1280, 800, 0).y).toBe(800 - 44);
  });
});
