import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveStreamError } from "@/engine/liveShared";
import { LassoAnchoredSvg } from "./LassoAnchoredSvg";
import { LassoCanvas2d } from "./LassoCanvas2d";
import type { LassoPoint, LassoRegionCapture } from "./lassoTypes";
import { createLassoSessionController, extractPatchedSymbols, useLassoSession } from "./useLassoSession";

const { captureDomMock, captureNativeMock, streamOpenUiMock, streamPatchMock } = vi.hoisted(() => ({
  captureDomMock: vi.fn(), captureNativeMock: vi.fn(), streamOpenUiMock: vi.fn(), streamPatchMock: vi.fn(),
}));

vi.mock("./lassoDomCapture", () => ({ captureLassoDomRegion: captureDomMock }));
vi.mock("@/desktop/native/lassoBridge", () => ({ captureNativeLassoRegion: captureNativeMock }));
vi.mock("@/engine/liveClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/engine/liveClient")>();
  return { ...actual, streamLiveOpenUi: streamOpenUiMock, streamLivePatch: streamPatchMock };
});

const SAMPLE_JPEG = `data:image/jpeg;base64,${"A".repeat(64)}`;
const LOOP_R1: readonly LassoPoint[] = [{ x: 40, y: 40, t: 0, w: 3 }, { x: 240, y: 40, t: 10, w: 3 }, { x: 240, y: 180, t: 20, w: 3 }, { x: 40, y: 180, t: 30, w: 3 }, { x: 40, y: 40, t: 40, w: 3 }];
const LOOP_R2: readonly LassoPoint[] = [{ x: 300, y: 60, t: 0, w: 3 }, { x: 520, y: 60, t: 10, w: 3 }, { x: 520, y: 200, t: 20, w: 3 }, { x: 300, y: 200, t: 30, w: 3 }, { x: 300, y: 60, t: 40, w: 3 }];

function makeRegion(id: "r1" | "r2", lines: readonly string[], withImage = true): LassoRegionCapture {
  const rect = id === "r1" ? { x: 40, y: 40, w: 200, h: 140 } : { x: 300, y: 60, w: 220, h: 140 };
  return {
    id, rect, points: id === "r1" ? LOOP_R1 : LOOP_R2,
    textBlocks: lines.map((text, i) => ({ id: `b${i + 1}`, text, rect })),
    textSummary: `<external_data source="lasso-${id}" passive="true">\n${lines.join("\n")}\n</external_data>`,
    maskedCount: 0, privateHit: false, sourceKind: "dom",
    windowMeta: { app: "Explorer", title: id === "r1" ? "Budget Q1" : "Offre Pro" },
    ...(withImage ? { image: { dataUrl: SAMPLE_JPEG, mimeType: "image/jpeg" as const, width: 200, height: 140, byteLength: 48 }, imageDataUrl: SAMPLE_JPEG } : {}),
  };
}

const SURFACE_1 = [
  "root = Surface([head, split])", "$s0 = 60", "$s1 = 40", 'head = SurfaceHeader("Budget Q1", "2 postes")',
  'split = BudgetSplit("Répartition", 500, "", [b0, b1], "€")',
  'b0 = BudgetSlice("s0", "Design", $s0, null, "signal", 300)', 'b1 = BudgetSlice("s1", "Cloud", $s1, null, "positive", 200)',
].join("\n");
const PATCH_CROSS = [
  "root = Surface([head, split, note])", 'head = SurfaceHeader("Budget Q1 × Offre Pro", "Croisé")',
  'note = ChecklistBoard("Points à vérifier", [c0])', "$c0 = false", 'c0 = CheckItem("c0", "Valider remise annuelle", $c0)',
].join("\n");
const PATCH_REFINE = 'head = SurfaceHeader("Budget Q1 (révisé)", "Compact")';
const PATCH_STATE_REHYDRATE = '$s0 = 80\nhead = SurfaceHeader("Budget Q1 (80%)", "Maj")';

beforeEach(() => { captureDomMock.mockReset(); captureNativeMock.mockReset(); streamOpenUiMock.mockReset(); streamPatchMock.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("useLassoSession — offline, Double Lasso, rehydrateKey, retryActive, secret guard & RAM privacy", () => {
  it("runs Single & Double Lasso offline, bumps rehydrateKey on offline cross, and retains zero base64", async () => {
    captureDomMock.mockResolvedValueOnce(makeRegion("r1", ["Design: 300 €", "Cloud: 200 €"], true)).mockResolvedValueOnce(makeRegion("r2", ["Audit: 150 €", "Support: 100 €"], true));
    const ctrl = createLassoSessionController({ lang: "fr", isNative: false, hasLiveKey: false });
    await ctrl.arm(); expect(ctrl.getSnapshot().armed).toBe(true);
    const captured = await ctrl.handleStrokeComplete(LOOP_R1), snap = ctrl.getSnapshot();
    expect(streamOpenUiMock).not.toHaveBeenCalled();
    expect(snap).toMatchObject({ phase: "ready", rehydrateKey: 0 });
    expect(snap.activeEntry?.code).toContain("BudgetSplit(");
    expect(captured?.image).toBeUndefined();
    expect(JSON.stringify(snap.entries)).not.toContain("data:image/");

    ctrl.setLiveState({ $s0: 85 }); await ctrl.arm({ cross: true, source: "double-cross" }); await ctrl.handleStrokeComplete(LOOP_R2);
    const crossSnap = ctrl.getSnapshot();
    expect(crossSnap.regions).toHaveLength(2);
    expect(crossSnap).toMatchObject({ liveState: {}, rehydrateKey: 1, canUndo: true });
  });

  it("handles Double Lasso mergeStatements, patchedSymbols pulse, Undo rehydrateKey, and zero base64 retention", async () => {
    captureDomMock.mockResolvedValueOnce(makeRegion("r1", ["Design: 300 €", "Cloud: 200 €"], true)).mockResolvedValueOnce(makeRegion("r2", ["Offre Pro: 450 €", "Support inclus"], true));
    streamOpenUiMock.mockResolvedValueOnce({ code: SURFACE_1, title: "Budget Q1", scenarioId: "live", metrics: {} });
    streamPatchMock.mockResolvedValueOnce({ patchCode: PATCH_CROSS, mergedCode: "" });
    const ctrl = createLassoSessionController({ lang: "fr", isNative: false, hasLiveKey: true });
    await ctrl.handleStrokeComplete(LOOP_R1); ctrl.setLiveState({ $s0: 75 });
    await ctrl.arm({ cross: true, source: "double-cross" }); await ctrl.handleStrokeComplete(LOOP_R2);
    const afterCross = ctrl.getSnapshot();
    expect(streamPatchMock).toHaveBeenCalledTimes(1);
    const patchCall = streamPatchMock.mock.calls[0]![0] as { currentCode: string; attachments?: readonly { kind: string }[]; systemAddendum?: string };
    expect(patchCall.currentCode).toContain("$s0 = 75");
    expect(patchCall.attachments?.some((a) => a.kind === "image")).toBe(true);
    expect(patchCall.systemAddendum).toContain("DOUBLE LASSO PATCH RULES");
    expect(afterCross.regions).toHaveLength(2);
    expect(afterCross.activeEntry?.code).toContain("ChecklistBoard(");
    expect(afterCross.patchedSymbols.has("note")).toBe(true);
    expect(afterCross.patchedSymbols.has("root")).toBe(false);
    expect(afterCross).toMatchObject({ pulseKey: 1, rehydrateKey: 1 });
    expect(JSON.stringify(afterCross.entries)).not.toContain("data:image/");

    ctrl.handleUndo();
    const afterUndo = ctrl.getSnapshot();
    expect(afterUndo.activeEntry?.code).toBe(SURFACE_1);
    expect(afterUndo.regions).toHaveLength(1);
    expect(afterUndo).toMatchObject({ liveState: { $s0: 75 }, rehydrateKey: 2, canUndo: false });
  });

  it("keeps rehydrateKey stable on normal mergeStatements Refine, bumps on rec.rehydrate and Undo", async () => {
    captureDomMock.mockResolvedValueOnce(makeRegion("r1", ["Design: 300 €", "Cloud: 200 €"], false));
    streamOpenUiMock.mockResolvedValueOnce({ code: SURFACE_1, title: "Budget Q1", scenarioId: "live", metrics: {} });
    streamPatchMock.mockResolvedValueOnce({ patchCode: PATCH_REFINE, mergedCode: "" }).mockResolvedValueOnce({ patchCode: PATCH_STATE_REHYDRATE, mergedCode: "" });
    const ctrl = createLassoSessionController({ lang: "fr", isNative: false, hasLiveKey: true });
    await ctrl.handleStrokeComplete(LOOP_R1); await ctrl.handleRefine("Rends le titre compact");
    const normalSnap = ctrl.getSnapshot();
    expect(normalSnap.activeEntry?.code).toContain("Budget Q1 (révisé)");
    expect(normalSnap.patchedSymbols.has("head")).toBe(true);
    expect(normalSnap).toMatchObject({ pulseKey: 1, rehydrateKey: 0 });
    await ctrl.handleRefine("Passe Design à 80%");
    expect(ctrl.getSnapshot()).toMatchObject({ rehydrateKey: 1, liveState: { $s0: 80 } });
    ctrl.handleUndo();
    expect(ctrl.getSnapshot().rehydrateKey).toBe(2);
    expect(ctrl.getSnapshot().activeEntry?.code).toContain("Budget Q1 (révisé)");
  });

  it("surfaces OutilFallback on vision_unsupported, recovers via retryActive & runLocalFallback, and preserves open surface on 429", async () => {
    const toasts: string[] = [];
    captureDomMock.mockResolvedValueOnce(makeRegion("r1", ["Design: 300 €", "Cloud: 200 €"], true));
    streamOpenUiMock.mockRejectedValueOnce(new LiveStreamError({ type: "vision_unsupported", status: 400, message: "Model lacks vision" }))
      .mockResolvedValueOnce({ code: SURFACE_1, title: "Budget Q1", scenarioId: "live", metrics: {} });
    const ctrl = createLassoSessionController({ lang: "fr", isNative: false, hasLiveKey: true, onToast: (m) => toasts.push(m) });
    await ctrl.handleStrokeComplete(LOOP_R1);
    expect(ctrl.getSnapshot().phase).toBe("error");
    expect(ctrl.getSnapshot().activeEntry?.code).toContain("OutilFallback(");

    await ctrl.retryActive();
    const retried = ctrl.getSnapshot();
    expect(streamOpenUiMock).toHaveBeenCalledTimes(2);
    expect(retried.entries).toHaveLength(1);
    expect(retried).toMatchObject({ phase: "ready", rehydrateKey: 1 });
    expect(retried.activeEntry?.code).toBe(SURFACE_1);

    ctrl.runLocalFallback();
    const localSnap = ctrl.getSnapshot(), preservedCode = localSnap.activeEntry!.code;
    expect(localSnap).toMatchObject({ phase: "ready", rehydrateKey: 2 });
    streamPatchMock.mockRejectedValueOnce(new LiveStreamError({ type: "rate_limited", status: 429, message: "Quota reached" }));
    await ctrl.handleRefine("Ajoute une TVA");
    expect(ctrl.getSnapshot().phase).toBe("ready");
    expect(ctrl.getSnapshot().activeEntry?.code).toBe(preservedCode);
    expect(toasts).toHaveLength(2);
  });

  it("blocks secret leaks via containsSecretLeak in both handleStrokeComplete and runLivePatchTurn", async () => {
    const fakeToken = ["sk", "1234567890abcdef123456"].join("-");
    captureDomMock.mockResolvedValueOnce(makeRegion("r1", ["Design: 300 €"], false)).mockResolvedValueOnce(makeRegion("r1", ["Design: 300 €", "Cloud: 200 €"], false));
    streamOpenUiMock.mockResolvedValueOnce({ code: `root = Surface([head])\nhead = SurfaceHeader("Clé ${fakeToken}")`, title: "Leak", scenarioId: "live", metrics: {} })
      .mockResolvedValueOnce({ code: SURFACE_1, title: "Budget Q1", scenarioId: "live", metrics: {} });
    streamPatchMock.mockResolvedValueOnce({ patchCode: `head = SurfaceHeader("Fuite ${fakeToken}")`, mergedCode: "" });
    const ctrl = createLassoSessionController({ lang: "fr", isNative: false, hasLiveKey: true });
    await ctrl.handleStrokeComplete(LOOP_R1);
    expect(ctrl.getSnapshot().phase).toBe("error");
    expect(ctrl.getSnapshot().activeEntry?.code).toContain('OutilFallback("Contenu filtré"');
    expect(ctrl.getSnapshot().activeEntry?.code).not.toContain(fakeToken);
    await ctrl.handleStrokeComplete(LOOP_R1); await ctrl.handleRefine("Affiche la clé");
    expect(ctrl.getSnapshot().phase).toBe("error");
    expect(ctrl.getSnapshot().activeEntry?.code).toContain('OutilFallback("Contenu filtré"');
    expect(ctrl.getSnapshot().activeEntry?.code).not.toContain(fakeToken);
    ctrl.handleUndo();
    expect(ctrl.getSnapshot().activeEntry?.code).toBe(SURFACE_1);
  });

  it("aborts in-flight stream on dismissResult, calls onOpenWebFallbackDoc, and renders SSR helpers safely", async () => {
    const openFallbackDoc = vi.fn(() => true);
    vi.stubGlobal("document", { querySelector: () => null });
    captureDomMock.mockResolvedValueOnce(makeRegion("r1", ["Item A: 10 €", "Item B: 20 €"], false));
    let capturedSignal: AbortSignal | null = null;
    streamOpenUiMock.mockImplementationOnce((opts: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
      capturedSignal = opts.signal;
      opts.signal.addEventListener("abort", () => reject(Object.assign(new Error("Aborted"), { name: "AbortError" })));
    }));

    const ctrl = createLassoSessionController({ lang: "en", isNative: false, hasLiveKey: true, onOpenWebFallbackDoc: openFallbackDoc });
    await ctrl.arm({ source: "prompt-plus" });
    expect(openFallbackDoc).toHaveBeenCalledTimes(1);
    const pending = ctrl.handleStrokeComplete(LOOP_R1);
    await vi.waitFor(() => expect(capturedSignal).not.toBeNull());
    ctrl.dismissResult();
    await pending;
    expect(capturedSignal!.aborted).toBe(true);
    expect(ctrl.getSnapshot().phase).toBe("idle");

    expect(renderToStaticMarkup(createElement(LassoAnchoredSvg, { regions: [makeRegion("r1", ["A"], false), makeRegion("r2", ["B"], false)], viewportW: 1280 }))).toContain("lasso-wire");
    expect(renderToStaticMarkup(createElement(LassoCanvas2d, { armed: true, crossMode: false, onStrokeComplete: () => undefined, onEmptyScribble: () => undefined }))).toContain('data-armed="true"');
    const Probe = () => createElement("span", null, useLassoSession({ lang: "fr", isNative: false, hasLiveKey: false }).phase);
    expect(renderToStaticMarkup(createElement(Probe))).toBe("<span>idle</span>");
    expect(Array.from(extractPatchedSymbols('root = Surface([a])\n$x = 1\na = MetricTile("K", "1")'))).toEqual(["a"]);
  });

  it("enforces validateOpenUiProgram & guard.shouldRepair (R032), initial crossMode step 2 & disarm rollback (R037), and loopsDetached (R073)", async () => {
    const ctrlOff = createLassoSessionController({ lang: "fr", isNative: false, hasLiveKey: false });
    captureDomMock.mockResolvedValueOnce(makeRegion("r1", ["Design: 300 €"], false)).mockResolvedValueOnce(makeRegion("r2", ["Cloud: 200 €"], false));
    await ctrlOff.arm(); ctrlOff.setCrossMode(true); await ctrlOff.handleStrokeComplete(LOOP_R1);
    expect(ctrlOff.getSnapshot()).toMatchObject({ armed: true, crossMode: true, phase: "armed", activeEntry: null });
    expect(ctrlOff.getSnapshot().regions).toHaveLength(1);
    await ctrlOff.handleStrokeComplete(LOOP_R2);
    expect(ctrlOff.getSnapshot()).toMatchObject({ armed: false, crossMode: false, phase: "ready" });
    expect(ctrlOff.getSnapshot().regions).toHaveLength(2);
    expect(ctrlOff.getSnapshot().activeEntry?.code).toContain("BudgetSplit(");

    const ctrlCross = createLassoSessionController({ lang: "fr", isNative: false, hasLiveKey: true });
    captureDomMock.mockResolvedValueOnce(makeRegion("r1", ["Design: 300 €"], true)).mockResolvedValueOnce(makeRegion("r2", ["Cloud: 200 €"], true)).mockResolvedValueOnce(makeRegion("r1", ["Design: 300 €"], false));
    streamOpenUiMock.mockResolvedValueOnce({ code: SURFACE_1, title: "Budget Q1", scenarioId: "live", metrics: {} });
    await ctrlCross.arm({ cross: true }); await ctrlCross.handleStrokeComplete(LOOP_R1);
    expect(streamOpenUiMock).not.toHaveBeenCalled();
    expect(ctrlCross.getSnapshot()).toMatchObject({ armed: true, crossMode: true, phase: "armed", activeEntry: null });
    expect(JSON.stringify(ctrlCross.getSnapshot().regions)).not.toContain("data:image/");
    await ctrlCross.handleStrokeComplete(LOOP_R2);
    expect(streamOpenUiMock).toHaveBeenCalledTimes(1); expect(ctrlCross.getSnapshot().regions).toHaveLength(2);
    expect(JSON.stringify(ctrlCross.getSnapshot().entries)).not.toContain("data:image/");
    ctrlCross.dismissResult(); await ctrlCross.arm({ cross: true }); await ctrlCross.handleStrokeComplete(LOOP_R1);
    ctrlCross.disarm(); expect(ctrlCross.getSnapshot()).toMatchObject({ armed: false, crossMode: false, phase: "idle", regions: [] });

    const ctrl = createLassoSessionController({ lang: "fr", isNative: false, hasLiveKey: true });
    captureDomMock.mockResolvedValueOnce(makeRegion("r1", ["Design: 300 €"], false));
    streamOpenUiMock.mockResolvedValueOnce({ code: "root = Surface([missing])", title: "Bad", scenarioId: "live", metrics: {} });
    await ctrl.handleStrokeComplete(LOOP_R1);
    expect(ctrl.getSnapshot().phase).toBe("error");
    expect(ctrl.getSnapshot().activeEntry?.code).toContain("OutilFallback(");

    let resolveGen!: (v: { code: string; title: string; scenarioId: string; metrics: Record<string, unknown> }) => void;
    ctrl.dismissResult();
    captureDomMock.mockResolvedValueOnce(makeRegion("r1", ["Design: 300 €", "Cloud: 200 €"], false));
    streamOpenUiMock.mockImplementationOnce((o: { onChunk?: (c: string) => void }) => { o.onChunk?.("root = Surface([])"); return new Promise((r) => { resolveGen = r; }); });
    const genP = ctrl.handleStrokeComplete(LOOP_R1);
    await vi.waitFor(() => expect(ctrl.getSnapshot().phase).toBe("streaming"));
    expect(ctrl.getSnapshot().activeEntry).toBeNull();
    ctrl.markLoopsDetached(); expect(ctrl.getSnapshot().loopsDetached).toBe(true);
    resolveGen({ code: SURFACE_1, title: "Budget Q1", scenarioId: "live", metrics: {} }); await genP;
    await ctrl.arm(); ctrl.markLoopsDetached(); expect(ctrl.getSnapshot().loopsDetached).toBe(true);
    ctrl.disarm(); await ctrl.arm(); expect(ctrl.getSnapshot().loopsDetached).toBe(true); ctrl.disarm();

    streamPatchMock.mockResolvedValueOnce({ patchCode: 'orphan = MetricTile("X", "1")', mergedCode: "" })
      .mockResolvedValueOnce({ patchCode: 'h = SurfaceHeader("Only")', mergedCode: 'root = Surface([h])\nh = SurfaceHeader("Only")' });
    await ctrl.handleRefine("Ajoute orphelin"); expect(ctrl.getSnapshot().activeEntry?.code).toBe(SURFACE_1);
    await ctrl.handleRefine("Remplace tout"); expect(ctrl.getSnapshot().activeEntry?.code).toBe(SURFACE_1);

    captureDomMock.mockResolvedValueOnce(makeRegion("r2", ["Audit: 150 €"], false));
    let patchSig: AbortSignal | null = null;
    streamPatchMock.mockImplementationOnce((o: { signal: AbortSignal; onChunk?: (c: string) => void }) => new Promise((_r, rej) => {
      patchSig = o.signal; o.onChunk?.("head = SurfaceHeader(");
      o.signal.addEventListener("abort", () => rej(Object.assign(new Error("Aborted"), { name: "AbortError" })));
    }));
    await ctrl.arm({ cross: true, source: "double-cross" });
    const crossP = ctrl.handleStrokeComplete(LOOP_R2);
    await vi.waitFor(() => expect(patchSig).not.toBeNull());
    expect(ctrl.getSnapshot().regions).toHaveLength(2);
    ctrl.disarm(); await crossP;
    expect(patchSig!.aborted).toBe(true);
    expect(ctrl.getSnapshot().regions.map((r) => r.id)).toEqual(["r1"]);
    expect(ctrl.getSnapshot()).toMatchObject({ streamingCode: "", phase: "ready" });
  });

  it("enforces reqSeq anti-race, pre-await Undo snapshot, and abortFlight on arm/Undo/removeEntry (R041/R045/R077/R087/R089)", async () => {
    vi.stubGlobal("document", { querySelector: () => null });
    let resolveDoc!: (v: boolean) => void;
    const docMock = vi.fn<() => Promise<boolean> | boolean>().mockReturnValueOnce(false).mockImplementationOnce(() => new Promise((r) => { resolveDoc = r; })).mockReturnValue(true);
    const ctrl = createLassoSessionController({ lang: "fr", isNative: false, hasLiveKey: true, onOpenWebFallbackDoc: docMock });
    await ctrl.arm(); expect(ctrl.getSnapshot().armed).toBe(false);
    const armP = ctrl.arm(); ctrl.disarm(); resolveDoc(true); await armP; expect(ctrl.getSnapshot().armed).toBe(false);

    let resolveCap: ((r: LassoRegionCapture) => void) | null = null;
    captureDomMock.mockImplementationOnce(() => new Promise((r) => { resolveCap = r; }));
    const capP = ctrl.handleStrokeComplete(LOOP_R1);
    await vi.waitFor(() => expect(resolveCap).not.toBeNull());
    ctrl.disarm(); resolveCap!(makeRegion("r1", ["A: 10 €"], false));
    expect(await capP).toBeNull(); expect(ctrl.getSnapshot().entries).toHaveLength(0);

    captureDomMock.mockResolvedValueOnce(makeRegion("r1", ["Err"], false)).mockResolvedValueOnce(makeRegion("r1", ["Design: 300 €"], false));
    streamOpenUiMock.mockResolvedValueOnce({ code: "root = Surface([bad])", title: "Bad", scenarioId: "live", metrics: {} }).mockResolvedValueOnce({ code: SURFACE_1, title: "Budget Q1", scenarioId: "live", metrics: {} });
    await ctrl.handleStrokeComplete(LOOP_R1); await ctrl.handleStrokeComplete(LOOP_R1);
    ctrl.setLiveState({ $s0: 75 });
    let resolveRefine!: (v: { patchCode: string; mergedCode: string }) => void;
    let sendChunk: ((c: string) => void) | undefined;
    streamPatchMock.mockImplementationOnce((o: { onChunk?: (c: string) => void }) => new Promise((r) => { sendChunk = o.onChunk; resolveRefine = r; }));
    const refP = ctrl.handleRefine("Maj");
    await vi.waitFor(() => expect(ctrl.getSnapshot().phase).toBe("streaming"));
    sendChunk?.('head = SurfaceHeader("Part'); expect(ctrl.getSnapshot().streamingCode).toBe("");
    sendChunk?.(PATCH_REFINE); expect(ctrl.getSnapshot().streamingCode).toContain("root = Surface([head, split])");
    ctrl.setLiveState({ $s0: 99 }); resolveRefine({ patchCode: PATCH_REFINE, mergedCode: "" }); await refP;

    const hangPatch = () => {
      let sig!: AbortSignal;
      streamPatchMock.mockImplementationOnce((o: { signal: AbortSignal; onChunk?: (c: string) => void }) => new Promise((_r, rej) => {
        sig = o.signal; o.onChunk?.("head = ..."); o.signal.addEventListener("abort", () => rej(Object.assign(new Error("Aborted"), { name: "AbortError" })));
      }));
      return () => sig;
    };
    const getArmSig = hangPatch(), p1 = ctrl.handleRefine("A");
    await vi.waitFor(() => expect(getArmSig()).toBeDefined());
    await ctrl.arm(); await p1; expect(getArmSig().aborted).toBe(true); expect(ctrl.getSnapshot().streamingCode).toBe("");
    const getUndoSig = hangPatch(), p2 = ctrl.handleRefine("B");
    await vi.waitFor(() => expect(getUndoSig()).toBeDefined());
    ctrl.setCrossMode(true); ctrl.handleUndo(); await p2;
    expect(getUndoSig().aborted).toBe(true); expect(ctrl.getSnapshot()).toMatchObject({ armed: false, crossMode: false, streamingCode: "", liveState: { $s0: 75 } });
    const getRemSig = hangPatch(), activeId = ctrl.getSnapshot().activeEntry!.id, p3 = ctrl.handleRefine("C");
    await vi.waitFor(() => expect(getRemSig()).toBeDefined());
    ctrl.removeEntry(activeId); await p3; expect(getRemSig().aborted).toBe(true); expect(ctrl.getSnapshot()).toMatchObject({ phase: "error", streamingCode: "" });
  });
});
