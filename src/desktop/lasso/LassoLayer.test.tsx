/* Vitest UI & contract suite for LassoCaptureBar, LassoHistoryRail, LassoResultSurface & LassoLayer. */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { armLasso, disarmLasso, subscribeLassoEvents } from "./lassoEvents";
import { extractLassoLocalOpenUi } from "./lassoOfflineOpenUi";
import { computeMobileSheetLayout, parseSurfaceHeaderMeta, unionLassoRegions } from "./lassoSessionHelpers";
import type { LassoCaptureEntry, LassoRegionCapture } from "./lassoTypes";
import type { UseLassoSessionResult } from "./useLassoSession";

const presenceMock = { force: false };

vi.mock("@/components/studio/Popup", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/studio/Popup")>();
  return {
    ...actual,
    usePanelPresence: (open: boolean, delay?: number) => (presenceMock.force ? true : actual.usePanelPresence(open, delay)),
  };
});

const mockSession: { current: UseLassoSessionResult } = { current: makeSession({}) };

vi.mock("./useLassoSession", () => ({ useLassoSession: () => mockSession.current }));
vi.mock("./useLassoTraitFlight", () => ({
  useLassoTraitFlight: () => ({
    startFollow: vi.fn(), updatePointer: vi.fn(), playAbsorb: vi.fn(),
    playEmptyScribble: vi.fn(), setStreamingPhase: vi.fn(), perchNearRect: vi.fn(), release: vi.fn(),
  }),
}));

import { LassoAnchoredSvg } from "./LassoAnchoredSvg";
import { LassoCaptureBar, moveLassoToolbarFocus } from "./LassoCaptureBar";
import { LassoHistoryRail } from "./LassoHistoryRail";
import { extractRegionChipLabel, hasHigherEscapeOverlay, LassoLayer, resolveLassoKeyAction } from "./LassoLayer";
import { computeLassoCardBox, dispatchLassoAction, LassoResultSurface, type LassoResultSurfaceProps } from "./LassoResultSurface";

const noop = () => undefined;
const readSrc = (rel: string) => readFileSync(path.resolve(process.cwd(), rel), "utf8");

function renderSurface(patch: Partial<LassoResultSurfaceProps>): string {
  return renderToStaticMarkup(<LassoResultSurface open entry={ENTRY_A} streamingCode="" isStreaming={false} liveState={{}} onStateUpdate={noop} patchedSymbols={new Set()} pulseKey={0} rehydrateKey={0} canUndo={false} lang="fr" isNative={false} entries={[ENTRY_A]} onCrossSecond={noop} onRefine={noop} onRetry={noop} onUndo={noop} onSelectEntry={noop} onRemoveEntry={noop} onClose={noop} {...patch} />);
}

function makeRegion(id: "r1" | "r2", lines: readonly string[], title: string, rect?: { x: number; y: number; w: number; h: number }): LassoRegionCapture {
  const box = rect ?? { x: 32, y: 72, w: 320, h: Math.max(84, lines.length * 32) };
  const textBlocks = lines.map((text, i) => ({
    id: `${id}-b${i + 1}`, text, rect: { x: box.x + 8, y: box.y + 8 + i * 28, w: 300, h: 24 },
  }));
  return {
    id, rect: box, points: [],
    textBlocks, textSummary: textBlocks.map((b) => `[${b.id}] ${b.text}`).join("\n"),
    maskedCount: 0, privateHit: false, sourceKind: "dom", windowMeta: { app: "Explorer", title },
  };
}

function makeEntry(id: string, label: string, regions: [LassoRegionCapture] | [LassoRegionCapture, LassoRegionCapture], code?: string): LassoCaptureEntry {
  return { id, createdAt: 1_700_000_000_000, label, regions, code: code ?? extractLassoLocalOpenUi(regions, "fr"), state: {} };
}

function makeSession(patch: Partial<UseLassoSessionResult>): UseLassoSessionResult {
  return {
    phase: "idle", armed: false, crossMode: false, regions: [], loopsDetached: false,
    activeEntry: null, entries: [], streamingCode: "", liveState: {},
    patchedSymbols: new Set<string>(), pulseKey: 0, rehydrateKey: 0, error: null, canUndo: false,
    setCrossMode: vi.fn(), setLiveState: vi.fn(), arm: vi.fn(async () => undefined), disarm: vi.fn(),
    handleStrokeComplete: vi.fn(async () => null), handleRefine: vi.fn(async () => undefined),
    retryActive: vi.fn(async () => undefined), handleUndo: vi.fn(), selectEntry: vi.fn(),
    removeEntry: vi.fn(), dismissResult: vi.fn(), runLocalFallback: vi.fn(),
    ...patch,
  };
}

const REGION_A = makeRegion("r1", ["Design sprint: 450 €", "Cloud hosting: 49 €", "Support: 18,50 €"], "Facture #41", { x: 32, y: 72, w: 320, h: 120 });
const REGION_B = makeRegion("r2", ["Audit UX: 220 €", "Formation: 130 €"], "Devis #42", { x: 380, y: 210, w: 280, h: 110 });
const ENTRY_A = makeEntry("cap-1", "Facture #41", [REGION_A]);
const ENTRY_B = makeEntry("cap-2", "Croisement budget", [REGION_A, REGION_B]);
const ENTRY_WITH_ACTION = makeEntry(
  "cap-act", "Facture #41", [REGION_A],
  'root = Surface([head, kpis])\nhead = SurfaceHeader("Facture #41", "3 postes", "Copier", @CopySummary("Facture #41", "Total 517,50 €"))\nkpis = MetricStrip([m0])\nm0 = MetricTile("Total", "517,50 €")',
);

afterEach(() => {
  presenceMock.force = false;
  mockSession.current = makeSession({});
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("LassoCaptureBar & LassoHistoryRail", () => {
  it("renders FR/EN step copy, Cross aria-pressed, zero status dots, data-closing exit, and rail visibility", () => {
    const frStep1 = renderToStaticMarkup(<LassoCaptureBar armed crossMode={false} step={1} lang="fr" hasTopBar onToggleCross={noop} onCancel={noop} />);
    expect(frStep1).toContain('role="toolbar"');
    expect(frStep1).toContain('data-has-topbar="true"');
    expect(frStep1).toContain("Entoure une zone");
    expect(frStep1).toContain('aria-pressed="false"');
    expect(frStep1).not.toContain("●");

    const enStep2 = renderToStaticMarkup(<LassoCaptureBar armed crossMode step={2} region1Label="Facture #41" lang="en" onToggleCross={noop} onCancel={noop} />);
    expect(enStep2).toContain("Circle a 2nd region");
    expect(enStep2).toContain('aria-pressed="true"');
    expect(enStep2).toContain('class="lasso-bar-chip"');
    expect(enStep2).toContain("1 · Facture #41");
    expect(frStep1).not.toContain("lasso-bar-chip");

    const singleSvg = renderToStaticMarkup(<LassoAnchoredSvg regions={[REGION_A]} viewportW={1280} crossMode={false} />);
    expect(singleSvg).not.toContain("lasso-loop-pin");
    const crossStep1Svg = renderToStaticMarkup(<LassoAnchoredSvg regions={[REGION_A]} viewportW={1280} crossMode />);
    expect(crossStep1Svg).toContain('data-cross="true"');
    expect(crossStep1Svg).toContain('class="lasso-loop-pin"');
    expect(crossStep1Svg).toContain('class="lasso-loop-pin-text"');
    expect(crossStep1Svg).toContain(">1</text>");
    const crossTwoSvg = renderToStaticMarkup(<LassoAnchoredSvg regions={[REGION_A, REGION_B]} viewportW={1280} />);
    expect(crossTwoSvg).toContain(">1</text>");
    expect(crossTwoSvg).toContain(">2</text>");
    expect(extractRegionChipLabel(REGION_A)).toBe("Facture #41");

    presenceMock.force = true;
    const closingHtml = renderToStaticMarkup(<LassoCaptureBar armed={false} crossMode={false} step={1} lang="fr" onToggleCross={noop} onCancel={noop} />);
    expect(closingHtml).toContain('data-closing="true"');
    expect(closingHtml).toContain("inert");

    const focused: string[] = [];
    const crossBtn = { focus: () => focused.push("cross") };
    const closeBtn = { focus: () => focused.push("close") };
    expect(moveLassoToolbarFocus("ArrowRight", [crossBtn, closeBtn], crossBtn)).toBe(true);
    expect(moveLassoToolbarFocus("ArrowLeft", [crossBtn, closeBtn], closeBtn)).toBe(true);
    expect(moveLassoToolbarFocus("Enter", [crossBtn, closeBtn], crossBtn)).toBe(false);
    expect(focused).toEqual(["close", "cross"]);

    presenceMock.force = false;
    expect(renderToStaticMarkup(<LassoHistoryRail entries={[ENTRY_A]} activeId="cap-1" lang="fr" onSelect={noop} onRemove={noop} />)).toBe("");
    const rail = renderToStaticMarkup(<LassoHistoryRail entries={[ENTRY_A, ENTRY_B]} activeId="cap-2" lang="fr" onSelect={noop} onRemove={noop} />);
    expect(rail).toContain("<nav ");
    expect(rail).toContain('<ul class="lasso-rail-list">');
    expect(rail).not.toContain('role="tablist"');
    expect(rail).not.toContain('role="presentation"');
    expect(rail).toContain('data-testid="lasso-rail-chip-cap-2" data-active="true"');
    expect((rail.match(/aria-current="true"/g) ?? []).length).toBe(1);
    expect(rail).toMatch(/<button[^>]*aria-current="true"[^>]*class="lasso-rail-select/);
    expect(rail).toContain("×2");

    presenceMock.force = true;
    const closingRail = renderToStaticMarkup(<LassoHistoryRail entries={[ENTRY_A]} activeId="cap-1" lang="fr" onSelect={noop} onRemove={noop} />);
    expect(closingRail).toMatch(/<nav[^>]*data-closing="true"[^>]*inert/);
  });
});

describe("LassoResultSurface — double-title suppression, onAction, Refine, Undo & GPU exit", () => {
  it("suppresses duplicate SurfaceHeader title, promotes badge, and preserves clickable CTA when actionLabel exists", () => {
    const html = renderSurface({ patchedSymbols: new Set(["budget"]), pulseKey: 2, canUndo: true, entries: [ENTRY_A, ENTRY_B] });
    expect(html).toContain('data-testid="lasso-result-surface"');
    expect(html).toContain("forma-patch-pulse");
    expect(html).toContain('class="lasso-surface-title">Facture #41</h2>');
    expect(html).toContain('class="lasso-surface-badge">3 postes</span>');
    expect(html).toContain('data-hide-surface-header="true"');
    expect(html).not.toContain('data-hide-surface-title="true"');
    expect(html).toContain('class="forma-field-flat lasso-refine-input"');
    expect(html).toContain('data-testid="lasso-undo-btn"');
    expect(html).not.toContain("<select");
    expect(html).not.toContain("●");

    const actionHtml = renderSurface({ entry: ENTRY_WITH_ACTION, entries: [ENTRY_WITH_ACTION] });
    expect(actionHtml).toContain('data-hide-surface-title="true"');
    expect(actionHtml).not.toContain('data-hide-surface-header="true"');
    expect(actionHtml).toContain('class="lasso-surface-badge">3 postes</span>');
    expect(actionHtml).toContain(">Copier</button>");
    expect(actionHtml).not.toContain('data-testid="lasso-undo-btn"');

    presenceMock.force = false;
    const streamBox = computeLassoCardBox([REGION_B], { vw: 1280, vh: 800 }, { isNative: false, hasRail: false });
    const streamingHtml = renderSurface({ entry: null, liveRegions: [REGION_B], streamingCode: ENTRY_A.code, isStreaming: true, entries: [] });
    expect(streamingHtml).toContain(`left:${streamBox.x}px;top:${streamBox.y}px`);

    presenceMock.force = true;
    const closingSurface = renderSurface({ open: false, liveRegions: [REGION_A] });
    expect(closingSurface).toMatch(/data-testid="lasso-surface-wrap"[^>]*data-closing="true"/);
    expect(closingSurface).toContain("inert");
  });

  it("wires @CopySummary, @PatchSurface, continue_conversation & open_url via dispatchLassoAction", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const toasts: string[] = [];
    const refines: string[] = [];
    const urls: string[] = [];
    const deps = { lang: "fr" as const, onToast: (m: string) => toasts.push(m), onRefine: (i: string) => refines.push(i), openUrl: (u: string) => urls.push(u) };

    dispatchLassoAction({ type: "CopySummary", params: { title: "Budget Q4", body: "Total 890 €" } }, deps);
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith("Budget Q4: Total 890 €");
    expect(toasts).toEqual(["Résumé copié."]);

    dispatchLassoAction({ type: "PatchSurface", params: { patchId: "compact", label: "Compacter", instruction: "Vue compacte" } }, deps);
    dispatchLassoAction({ type: "PatchSurface", params: { patchId: "sort-eur", label: "Trier par coût" } }, deps);
    dispatchLassoAction({ type: "continue_conversation", humanFriendlyMessage: "Ajoute une TVA 20%" }, deps);
    dispatchLassoAction({ type: "open_url", params: { url: "https://example.com/report" } }, deps);
    expect(refines).toEqual(["Vue compacte", "Trier par coût", "Ajoute une TVA 20%"]);
    expect(urls).toEqual(["https://example.com/report"]);
    expect(parseSurfaceHeaderMeta(ENTRY_WITH_ACTION.code)).toEqual({ title: "Facture #41", badge: "3 postes", hasAction: true });
  });
});

describe("LassoLayer shortcuts, forma:outil-retry, Double Lasso union perch & CSS contract", () => {
  it("dispatches arm/disarm events and resolves Cmd+Shift+L, Esc, and Cmd+Z outside inputs", () => {
    const bus = new EventTarget();
    vi.stubGlobal("window", bus);
    const armedSources: string[] = [];
    let disarms = 0;
    const stop = subscribeLassoEvents({ onArm: (d) => armedSources.push(d.source), onDisarm: () => { disarms += 1; } });
    armLasso("prompt-plus");
    disarmLasso("esc");
    stop();
    expect(armedSources).toEqual(["prompt-plus"]);
    expect(disarms).toBe(1);

    const mkKey = (p: Partial<KeyboardEvent>): KeyboardEvent =>
      ({ key: "", code: "", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, isComposing: false, target: null, ...p }) as KeyboardEvent;
    expect(resolveLassoKeyAction(mkKey({ key: "L", code: "KeyL", metaKey: true, shiftKey: true }), { armed: false, resultOpen: false, canUndo: false }, "MacIntel")).toBe("arm");
    expect(resolveLassoKeyAction(mkKey({ key: "Escape" }), { armed: false, resultOpen: true, canUndo: false })).toBe("dismiss");
    expect(resolveLassoKeyAction(mkKey({ key: "Escape" }), { armed: false, resultOpen: false, streaming: true, canUndo: false })).toBe("dismiss");
    expect(resolveLassoKeyAction(mkKey({ key: "z", metaKey: true }), { armed: false, resultOpen: true, canUndo: true }, "MacIntel")).toBe("undo");
    expect(resolveLassoKeyAction(mkKey({ key: "z", metaKey: true }), { armed: false, resultOpen: true, canUndo: false }, "MacIntel")).toBeNull();
  });

  it("composes LassoLayer, staged Double Lasso step 2, early streaming surface, union perch & clean CSS contract", () => {
    mockSession.current = makeSession({ phase: "armed", armed: true, crossMode: true, regions: [REGION_A], activeEntry: null, entries: [] });
    const stagedHtml = renderToStaticMarkup(<LassoLayer lang="fr" isNative={false} hasTopBar hasLiveKey={false} />);
    expect(stagedHtml).toContain('class="lasso-anchored-svg"');
    expect(stagedHtml).toContain('class="lasso-loop-pin"');
    expect(stagedHtml).toContain("1 · Facture #41");
    expect(stagedHtml).toContain("Entoure la 2ᵉ zone");
    expect(stagedHtml).not.toContain('data-testid="lasso-result-surface"');

    mockSession.current = makeSession({ phase: "streaming", armed: false, crossMode: false, regions: [REGION_A], activeEntry: null, streamingCode: "" });
    const earlyStreamHtml = renderToStaticMarkup(<LassoLayer lang="fr" isNative={false} hasTopBar hasLiveKey />);
    expect(earlyStreamHtml).toContain('data-testid="lasso-result-surface"');
    expect(earlyStreamHtml).toContain("lasso-stream-weave");

    mockSession.current = makeSession({
      phase: "ready", armed: true, crossMode: true, regions: [REGION_A, REGION_B],
      activeEntry: ENTRY_B, entries: [ENTRY_A, ENTRY_B], canUndo: true,
    });
    const html = renderToStaticMarkup(<LassoLayer lang="fr" isNative={false} hasTopBar hasLiveKey={false} />);
    expect(html).toContain('class="lasso-ink-canvas"');
    expect(html).toContain('class="lasso-anchored-svg"');
    expect(html).toContain('data-testid="lasso-result-surface"');
    expect(html).toContain('data-awaiting-cross="true"');

    const surfSrc = readSrc("src/desktop/lasso/LassoResultSurface.tsx");
    const layerSrc = readSrc("src/desktop/lasso/LassoLayer.tsx");
    const railSrc = readSrc("src/desktop/lasso/LassoHistoryRail.tsx");
    const surfaceCssPath = path.resolve(process.cwd(), "src/styles/lassoSurface.css");
    const cssSrc = `${readSrc("src/styles/lasso.css")}\n${existsSync(surfaceCssPath) ? readSrc("src/styles/lassoSurface.css") : ""}`;
    expect(surfSrc).toContain("onAction={handleAction}");
    expect(surfSrc).toContain("regenerate: onRetry");
    expect(surfSrc).toContain("rehydrateKey !== prevRehydrateKeyRef.current");
    expect(surfSrc).toContain("shiftRectIntoSafeBounds");
    expect(layerSrc).toContain('window.addEventListener("forma:outil-retry", onFallbackRetry)');
    expect(layerSrc).toContain("awaitingCross={awaitingCross}");
    expect(layerSrc).toContain("anchorRect={anchorRect}");
    expect(layerSrc).toContain("liveRegions={session.regions}");
    expect(layerSrc).toContain("rehydrateKey={session.rehydrateKey}");
    expect(layerSrc).toContain("const unionRect = unionLassoRegions(session.regions);");
    expect(layerSrc).toContain("flight.perchNearRect(unionRect,");
    expect(railSrc).toContain("usePanelPresence");
    expect(railSrc).toContain("new Map()");
    expect(cssSrc).toContain(".lasso-surface::before");
    expect(cssSrc).toContain("var(--control-edge)");
    expect(cssSrc).toContain(':root[data-shell="native"].dark .lasso-rail-chip[data-active="true"]');
    expect(cssSrc).toContain("transform: none !important;");
    expect(cssSrc).not.toContain("border-top: 2.5px");
    expect(cssSrc).not.toContain("--ease-spring");
    expect(cssSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(unionLassoRegions([REGION_A, REGION_B])).toEqual({ x: 32, y: 72, w: 628, h: 248 });
    const mobBelow = computeMobileSheetLayout([makeRegion("r1", ["A"], "Budget", { x: 70, y: 343, w: 280, h: 92 })], { vw: 420, vh: 844 }, { isNative: false, hasTaskbar: true, taskbarBottom: 48 });
    expect(mobBelow).toEqual({ side: "bottom", bottom: "56px", maxHeight: "341px" });
    const mobAbove = computeMobileSheetLayout([makeRegion("r1", ["A"], "Budget", { x: 70, y: 600, w: 280, h: 100 })], { vw: 420, vh: 844 }, { isNative: false, hasTaskbar: true, taskbarBottom: 48 });
    expect(mobAbove).toEqual({ side: "top", top: "62px", bottom: "auto", maxHeight: "490px" });

    const box = computeLassoCardBox([REGION_A], { vw: 1280, vh: 800 }, { isNative: false, hasRail: true });
    expect(box.h).toBeLessThanOrEqual(540);
    vi.stubGlobal("document", { querySelector: (sel: string) => (sel.includes(".oui-sheet") ? {} : null) });
    expect(hasHigherEscapeOverlay()).toBe(true);
  });
});
