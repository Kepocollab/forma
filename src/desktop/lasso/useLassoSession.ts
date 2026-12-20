/**
 * Session state machine & React hook for Forma "Tracé" (Ink Lasso):
 * Single & Double Lasso (`mergeStatements`), live streaming, `handleRefine`, `retryActive`,
 * explicit `rehydrateKey`, 10-step RAM-only Undo (0 base64 retained), secret-leak guard & AbortController.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { purgeSerializedMatrixState, reconcileFollowUpState } from "@/desktop/desktopFollowUpState";
import { streamLiveOpenUi, streamLivePatch } from "@/engine/liveClient";
import { guardDestructivePatch, sanitizeOpenUiOutput } from "@/engine/liveRepair";
import type { LiveAttachmentPart } from "@/engine/types";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { extractLassoLocalOpenUi } from "./lassoOfflineOpenUi";
import {
  buildLassoAttachments, buildLassoCrossAttachments, buildLassoCrossInstruction,
  buildLassoCrossSystemAddendum, buildLassoSystemPrompt, buildLassoUserPrompt,
} from "./lassoPrompt";
import {
  captureRegion, CIRCLEABLE_SEL, classifyFallback, cloneLiveState, deriveLabel, extractPatchedSymbols,
  guardLassoSecretLeak, invalidOpenUiFallback, isAbort, isFallbackCode, MAX_UNDO, mergeLassoPatch,
  secretBlockMessage, stripImg, stripTuple, validateLassoOpenUi, warmLassoOpenUiRuntime, yieldBrowserFrame,
} from "./lassoSessionHelpers";
import type {
  LassoCaptureEntry, LassoPhase, LassoPoint, LassoRegionCapture, LassoRegionTuple, LassoTriggerSource,
} from "./lassoTypes";

export { extractPatchedSymbols };

export interface UseLassoSessionOptions {
  readonly lang: "fr" | "en"; readonly isNative: boolean; readonly hasLiveKey: boolean;
  readonly onOpenWebFallbackDoc?: () => Promise<boolean> | boolean; readonly onToast?: (msg: string) => void;
}
export interface LassoSessionState {
  readonly phase: LassoPhase; readonly armed: boolean; readonly crossMode: boolean;
  readonly regions: readonly LassoRegionCapture[]; readonly loopsDetached: boolean;
  readonly activeEntry: LassoCaptureEntry | null; readonly entries: readonly LassoCaptureEntry[];
  readonly streamingCode: string; readonly liveState: Record<string, unknown>;
  readonly patchedSymbols: ReadonlySet<string>; readonly pulseKey: number; readonly rehydrateKey: number;
  readonly error: string | null; readonly canUndo: boolean;
}
export interface LassoSessionActions {
  readonly setCrossMode: (next: boolean) => void; readonly setLiveState: (next: Record<string, unknown>) => void;
  readonly arm: (opts?: { readonly cross?: boolean; readonly source?: LassoTriggerSource }) => Promise<void>;
  readonly disarm: () => void; readonly handleUndo: () => void; readonly dismissResult: () => void;
  readonly runLocalFallback: () => void; readonly retryActive: () => Promise<void>;
  readonly handleStrokeComplete: (points: readonly LassoPoint[]) => Promise<LassoRegionCapture | null>;
  readonly handleRefine: (instruction: string) => Promise<void>;
  readonly selectEntry: (id: string) => void; readonly removeEntry: (id: string) => void;
}
export type UseLassoSessionResult = LassoSessionState & LassoSessionActions;
export interface LassoSessionController extends LassoSessionActions {
  readonly subscribe: (fn: () => void) => () => void; readonly getSnapshot: () => LassoSessionState;
  readonly setOptions: (next: UseLassoSessionOptions) => void; readonly markLoopsDetached: () => void; readonly dispose: () => void;
}
interface UndoSnapshot { readonly entryId: string; readonly code: string; readonly state: Record<string, unknown>; readonly regions: LassoRegionTuple; }

const hasDetachableLoops = (s: LassoSessionState): boolean =>
  s.regions.length > 0 && Boolean(s.activeEntry || s.streamingCode || s.phase === "streaming");
const entryPhase = (e: LassoCaptureEntry): LassoPhase => (isFallbackCode(e.code) ? "error" : "ready");

/** Pure RAM-only session controller (directly testable in Node Vitest and wrapped by `useLassoSession`). */
export function createLassoSessionController(initialOpts: UseLassoSessionOptions): LassoSessionController {
  let opts = initialOpts, seq = 0, reqSeq = 0, ac: AbortController | null = null;
  let entries: LassoCaptureEntry[] = [], activeId: string | null = null, undoStack: UndoSnapshot[] = [];
  let st: LassoSessionState = {
    phase: "idle", armed: false, crossMode: false, regions: [], loopsDetached: false, activeEntry: null,
    entries: [], streamingCode: "", liveState: {}, patchedSymbols: new Set(), pulseKey: 0, rehydrateKey: 0,
    error: null, canUndo: false,
  };
  const listeners = new Set<() => void>();
  const emit = (patch: Partial<LassoSessionState>) => {
    const activeEntry = activeId ? entries.find((e) => e.id === activeId) ?? null : null;
    st = { ...st, ...patch, entries, activeEntry, canUndo: Boolean(activeEntry && undoStack.some((u) => u.entryId === activeEntry.id)) };
    for (const fn of listeners) fn();
  };
  const nextReq = (): number => ++reqSeq;
  const abortFlight = () => { ac?.abort(); ac = null; };
  const startFlight = (): AbortController => { abortFlight(); ac = new AbortController(); return ac; };
  const pushUndo = (entry: LassoCaptureEntry, stateSnap: Record<string, unknown>) => { undoStack = [...undoStack, { entryId: entry.id, code: entry.code, state: cloneLiveState(stateSnap), regions: stripTuple(entry.regions) }].slice(-MAX_UNDO); };
  const replaceEntryData = (id: string, patch: Partial<LassoCaptureEntry>) => { entries = entries.map((e) => (e.id === id ? { ...e, ...patch } : e)); };
  const focusEntry = (target: LassoCaptureEntry) => {
    activeId = target.id;
    emit({ phase: entryPhase(target), armed: false, crossMode: false, regions: target.regions, loopsDetached: false, streamingCode: "", liveState: cloneLiveState(target.state), patchedSymbols: new Set(), error: null });
  };
  const restorePatchError = (entry: LassoCaptureEntry, msg: string) => { opts.onToast?.(msg); emit({ phase: entryPhase(entry), armed: false, crossMode: false, regions: entry.regions, streamingCode: "", error: msg }); };
  const addEntry = (code: string, tuple: LassoRegionTuple, phase: LassoPhase, error: string | null, keepCrossStep2 = false) => {
    const stripped = stripTuple(tuple), stayArmed = Boolean(keepCrossStep2 && phase === "ready");
    const entry: LassoCaptureEntry = { id: `lasso-${++seq}`, createdAt: Date.now(), label: deriveLabel(code, stripped, opts.lang), regions: stripped, code, state: {} };
    entries = [...entries, entry]; activeId = entry.id;
    emit({ phase, armed: stayArmed, crossMode: stayArmed, regions: stripped, loopsDetached: false, streamingCode: "", liveState: {}, patchedSymbols: new Set(), error });
  };
  const applyGenerateFailure = (
    fb: { readonly code: string; readonly msg: string }, stripped: LassoRegionTuple,
    prevOpen: LassoCaptureEntry | null, replaceEntry: LassoCaptureEntry | null,
  ) => {
    opts.onToast?.(fb.msg);
    if (prevOpen) emit({ phase: "ready", armed: false, crossMode: false, regions: prevOpen.regions, streamingCode: "", error: fb.msg });
    else if (replaceEntry) {
      replaceEntryData(replaceEntry.id, { label: deriveLabel(fb.code, stripped, opts.lang), regions: stripped, code: fb.code, state: {} });
      emit({ phase: "error", armed: false, crossMode: false, regions: stripped, streamingCode: "", liveState: {}, patchedSymbols: new Set(), rehydrateKey: st.rehydrateKey + 1, error: fb.msg });
    } else addEntry(fb.code, stripped, "error", fb.msg);
  };
  const runLiveGenerateTurn = async (
    mySeq: number, rawTuple: LassoRegionTuple, prevOpen: LassoCaptureEntry | null,
    replaceEntry: LassoCaptureEntry | null, keepCrossStep2 = false, preState = cloneLiveState(st.liveState),
  ) => {
    const ctrl = startFlight(), stripped = stripTuple(rawTuple);
    emit({ armed: false, crossMode: keepCrossStep2, loopsDetached: false, regions: stripped, error: null, streamingCode: "", phase: "streaming" });
    try {
      const res = await streamLiveOpenUi({
        prompt: buildLassoUserPrompt(rawTuple, opts.lang), attachments: buildLassoAttachments(rawTuple),
        systemAddendum: buildLassoSystemPrompt(opts.lang, rawTuple.length === 2), signal: ctrl.signal,
        onChunk: (c) => { if (!ctrl.signal.aborted && reqSeq === mySeq) emit({ streamingCode: c }); },
      });
      if (ctrl.signal.aborted || reqSeq !== mySeq) return;
      const checked = validateLassoOpenUi(res.code), safe = guardLassoSecretLeak(checked.code, opts.lang);
      if (!safe.leaked && !checked.ok) { applyGenerateFailure(invalidOpenUiFallback(opts.lang, false), stripped, prevOpen, replaceEntry); return; }
      const phase: LassoPhase = safe.leaked || isFallbackCode(safe.code) ? "error" : "ready";
      const err = safe.leaked ? secretBlockMessage(opts.lang) : null;
      await yieldBrowserFrame();
      if (ctrl.signal.aborted || reqSeq !== mySeq) return;
      if (replaceEntry) {
        if (!isFallbackCode(replaceEntry.code)) pushUndo(replaceEntry, preState);
        replaceEntryData(replaceEntry.id, { label: deriveLabel(safe.code, stripped, opts.lang), regions: stripped, code: safe.code, state: {} });
        emit({ phase, armed: false, crossMode: false, regions: stripped, streamingCode: "", liveState: {}, patchedSymbols: new Set(), rehydrateKey: st.rehydrateKey + 1, error: err });
      } else addEntry(safe.code, stripped, phase, err, keepCrossStep2);
    } catch (err) {
      if (isAbort(err, ctrl.signal) || reqSeq !== mySeq) return;
      applyGenerateFailure(classifyFallback(err, opts.lang), stripped, prevOpen, replaceEntry);
    }
  };
  const runLivePatchTurn = async (
    mySeq: number, entry: LassoCaptureEntry, patchId: string, label: string, instruction: string,
    nextRegions: LassoRegionTuple, attachments?: readonly LiveAttachmentPart[], preState = cloneLiveState(st.liveState),
  ) => {
    const ctrl = startFlight(), baked = applyStateOverridesToCode(entry.code, preState), stripped = stripTuple(nextRegions);
    emit({ armed: false, loopsDetached: false, regions: stripped, phase: "streaming", error: null, streamingCode: "" });
    try {
      const res = await streamLivePatch({
        patchId, label, instruction, currentCode: baked, liveState: preState,
        ...(attachments?.length ? { attachments } : {}), systemAddendum: buildLassoCrossSystemAddendum(opts.lang),
        signal: ctrl.signal, onChunk: (c) => { if (!ctrl.signal.aborted && reqSeq === mySeq) emit({ streamingCode: c }); },
      });
      if (ctrl.signal.aborted || reqSeq !== mySeq) return;
      const cleanPatch = sanitizeOpenUiOutput(res.patchCode), baseMerged = mergeLassoPatch(baked, cleanPatch, res.mergedCode);
      const guard = guardDestructivePatch({ currentCode: baked, patchCode: cleanPatch, mergedCode: baseMerged, instruction, liveState: preState });
      const checked = validateLassoOpenUi(guard.mergedCode), safe = guardLassoSecretLeak(checked.code, opts.lang);
      if (safe.leaked) {
        pushUndo(entry, preState);
        replaceEntryData(entry.id, { label: deriveLabel(safe.code, stripped, opts.lang), regions: stripped, code: safe.code, state: {}, prevCode: entry.code, prevState: cloneLiveState(preState), prevRegions: stripTuple(entry.regions) });
        emit({ phase: "error", armed: false, crossMode: false, regions: stripped, streamingCode: "", liveState: {}, patchedSymbols: new Set(), rehydrateKey: st.rehydrateKey + 1, error: secretBlockMessage(opts.lang) });
        return;
      }
      if (guard.shouldRepair || !checked.ok) { restorePatchError(entry, invalidOpenUiFallback(opts.lang, guard.shouldRepair).msg); return; }
      const rec = reconcileFollowUpState(baked, checked.code, preState), finalCheck = validateLassoOpenUi(rec.code);
      if (!finalCheck.ok) { restorePatchError(entry, invalidOpenUiFallback(opts.lang, false).msg); return; }
      const purged = purgeSerializedMatrixState(finalCheck.code, rec.state);
      const nextState = cloneLiveState(purged.state), needsRehydrate = rec.rehydrate || purged.purged;
      pushUndo(entry, preState);
      replaceEntryData(entry.id, { label: deriveLabel(finalCheck.code, stripped, opts.lang), regions: stripped, code: finalCheck.code, state: nextState, prevCode: entry.code, prevState: cloneLiveState(preState), prevRegions: stripTuple(entry.regions) });
      emit({ phase: "ready", armed: false, crossMode: false, regions: stripped, streamingCode: "", liveState: nextState, patchedSymbols: extractPatchedSymbols(guard.patchCode), pulseKey: st.pulseKey + 1, ...(needsRehydrate ? { rehydrateKey: st.rehydrateKey + 1 } : {}), error: null });
    } catch (err) {
      if (isAbort(err, ctrl.signal) || reqSeq !== mySeq) return;
      restorePatchError(entry, classifyFallback(err, opts.lang).msg);
    }
  };
  const dismissResult = () => { nextReq(); abortFlight(); activeId = null; emit({ phase: "idle", armed: false, crossMode: false, regions: [], loopsDetached: false, streamingCode: "", liveState: {}, patchedSymbols: new Set(), error: null }); };
  const runLocalFallback = () => {
    const regs = st.regions.length > 0 ? st.regions : st.activeEntry?.regions ?? [];
    if (regs.length === 0) return;
    nextReq(); abortFlight();
    const tuple: LassoRegionTuple = regs.length >= 2 ? [stripImg(regs[0]!), stripImg(regs[1]!)] : [stripImg(regs[0]!)];
    const code = extractLassoLocalOpenUi(tuple, opts.lang), label = deriveLabel(code, tuple, opts.lang);
    if (st.activeEntry) replaceEntryData(st.activeEntry.id, { code, label, regions: tuple, state: {} });
    else { const entry: LassoCaptureEntry = { id: `lasso-${++seq}`, createdAt: Date.now(), label, regions: tuple, code, state: {} }; entries = [...entries, entry]; activeId = entry.id; }
    emit({ phase: "ready", armed: false, crossMode: false, regions: tuple, liveState: {}, streamingCode: "", patchedSymbols: new Set(), rehydrateKey: st.rehydrateKey + 1, error: null });
  };

  return {
    subscribe: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    getSnapshot: () => st, setOptions: (next) => { opts = next; },
    markLoopsDetached: () => { if (!st.loopsDetached && hasDetachableLoops(st)) emit({ loopsDetached: true }); },
    setCrossMode: (next) => emit({ crossMode: next }),
    setLiveState: (next) => { if (activeId) replaceEntryData(activeId, { state: next }); emit({ liveState: next }); },
    arm: async (armOpts) => {
      const mySeq = nextReq(); abortFlight();
      const nextCross = armOpts?.cross ?? (armOpts?.source === "double-cross" ? true : st.crossMode);
      if (st.streamingCode || st.phase === "streaming") emit({ streamingCode: "", regions: st.activeEntry ? st.activeEntry.regions : [], phase: st.activeEntry ? entryPhase(st.activeEntry) : "idle" });
      warmLassoOpenUiRuntime();
      if (!opts.isNative && opts.onOpenWebFallbackDoc && typeof document !== "undefined" && !document.querySelector(CIRCLEABLE_SEL)) {
        const opened = await opts.onOpenWebFallbackDoc();
        if (reqSeq !== mySeq || !opened) return;
      }
      if (reqSeq === mySeq) emit({ armed: true, crossMode: nextCross, phase: "armed", streamingCode: "", error: null });
    },
    disarm: () => { nextReq(); abortFlight(); emit({ armed: false, crossMode: false, streamingCode: "", regions: st.activeEntry ? st.activeEntry.regions : [], phase: st.activeEntry ? entryPhase(st.activeEntry) : "idle" }); },
    dismissResult, runLocalFallback,
    retryActive: async () => {
      const entry = st.activeEntry;
      if (!entry) return;
      if (!opts.hasLiveKey) { runLocalFallback(); return; }
      await runLiveGenerateTurn(nextReq(), entry.regions, !isFallbackCode(entry.code) ? entry : null, entry);
    },
    selectEntry: (id) => { const target = entries.find((e) => e.id === id); if (!target) return; nextReq(); abortFlight(); focusEntry(target); },
    removeEntry: (id) => {
      entries = entries.filter((e) => e.id !== id); undoStack = undoStack.filter((u) => u.entryId !== id);
      if (activeId !== id) { emit({}); return; }
      nextReq(); abortFlight();
      const next = entries[entries.length - 1] ?? null;
      if (!next) { dismissResult(); return; }
      focusEntry(next);
    },
    handleUndo: () => {
      if (!st.activeEntry) return;
      const idx = undoStack.map((u) => u.entryId).lastIndexOf(st.activeEntry.id);
      if (idx < 0) return;
      nextReq(); abortFlight();
      const snap = undoStack[idx]!, restoredState = cloneLiveState(snap.state);
      undoStack = [...undoStack.slice(0, idx), ...undoStack.slice(idx + 1)];
      const prev = [...undoStack].reverse().find((u) => u.entryId === snap.entryId);
      entries = entries.map((e) => (e.id === snap.entryId ? { id: e.id, createdAt: e.createdAt, label: deriveLabel(snap.code, snap.regions, opts.lang), regions: snap.regions, code: snap.code, state: restoredState, ...(prev ? { prevCode: prev.code, prevState: prev.state, prevRegions: prev.regions } : {}) } : e));
      emit({ phase: isFallbackCode(snap.code) ? "error" : "ready", armed: false, crossMode: false, regions: snap.regions, liveState: restoredState, streamingCode: "", patchedSymbols: new Set(), rehydrateKey: st.rehydrateKey + 1, error: null });
    },
    handleStrokeComplete: async (points) => {
      const mySeq = nextReq(), crossRequested = st.crossMode, preState = cloneLiveState(st.liveState);
      const prevOpen = st.activeEntry && !isFallbackCode(st.activeEntry.code) ? st.activeEntry : null;
      const baseEntry = crossRequested ? prevOpen : null, keepCrossStep2 = crossRequested && prevOpen === null;
      const captured = await captureRegion(points, baseEntry ? "r2" : "r1", opts.isNative, opts.hasLiveKey);
      if (reqSeq !== mySeq || !captured) return null;
      const rawTuple: LassoRegionTuple = baseEntry ? [baseEntry.regions[0], captured] : [captured], stripped = stripTuple(rawTuple);
      if (!opts.hasLiveKey) {
        abortFlight();
        const code = extractLassoLocalOpenUi(rawTuple, opts.lang);
        if (baseEntry) {
          pushUndo(baseEntry, preState);
          replaceEntryData(baseEntry.id, { label: deriveLabel(code, stripped, opts.lang), regions: stripped, code, state: {}, prevCode: baseEntry.code, prevState: cloneLiveState(preState), prevRegions: stripTuple(baseEntry.regions) });
          emit({ phase: "ready", armed: false, crossMode: false, loopsDetached: false, regions: stripped, streamingCode: "", liveState: {}, patchedSymbols: new Set(), pulseKey: st.pulseKey + 1, rehydrateKey: st.rehydrateKey + 1, error: null });
        } else addEntry(code, stripped, "ready", null, keepCrossStep2);
        return stripImg(captured);
      }
      if (baseEntry) {
        await runLivePatchTurn(mySeq, baseEntry, "lasso-cross", opts.lang === "fr" ? "Croisement 2 zones" : "Cross 2 regions", buildLassoCrossInstruction(baseEntry.regions[0], captured, opts.lang), stripped, buildLassoCrossAttachments(baseEntry.regions[0], captured), preState);
        return stripImg(captured);
      }
      await runLiveGenerateTurn(mySeq, rawTuple, prevOpen, null, keepCrossStep2, preState);
      return stripImg(captured);
    },
    handleRefine: async (rawInstruction) => {
      const instruction = rawInstruction.trim(), entry = st.activeEntry;
      if (!instruction || !entry) return;
      if (!opts.hasLiveKey) { opts.onToast?.(opts.lang === "fr" ? "Ajoute une clé IA dans Réglages pour affiner en direct." : "Add an AI key in Settings for live refine."); return; }
      await runLivePatchTurn(nextReq(), entry, "lasso-refine", instruction.slice(0, 48), instruction, entry.regions);
    },
    dispose: () => { nextReq(); abortFlight(); listeners.clear(); },
  };
}

export function useLassoSession(opts: UseLassoSessionOptions): UseLassoSessionResult {
  const ref = useRef<LassoSessionController | null>(null);
  if (!ref.current) ref.current = createLassoSessionController(opts);
  ref.current.setOptions(opts);
  const ctrl = ref.current, snap = useSyncExternalStore(ctrl.subscribe, ctrl.getSnapshot, ctrl.getSnapshot), watchLoops = hasDetachableLoops(snap);
  useEffect(() => {
    if (typeof window === "undefined" || !watchLoops) return;
    const onScroll = (ev: Event) => {
      const t = ev.target;
      if (typeof Element !== "undefined" && t instanceof Element && t.closest(".lasso-surface, [data-lasso-chrome]")) return;
      ctrl.markLoopsDetached();
    };
    const onResize = () => ctrl.markLoopsDetached();
    window.addEventListener("scroll", onScroll, { capture: true, passive: true }); window.addEventListener("resize", onResize, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll, { capture: true }); window.removeEventListener("resize", onResize); };
  }, [ctrl, watchLoops]);
  useEffect(() => () => { ctrl.dispose(); }, [ctrl]);
  return {
    ...snap,
    setCrossMode: ctrl.setCrossMode, setLiveState: ctrl.setLiveState, arm: ctrl.arm, disarm: ctrl.disarm,
    handleStrokeComplete: ctrl.handleStrokeComplete, handleRefine: ctrl.handleRefine, handleUndo: ctrl.handleUndo,
    selectEntry: ctrl.selectEntry, removeEntry: ctrl.removeEntry, dismissResult: ctrl.dismissResult,
    runLocalFallback: ctrl.runLocalFallback, retryActive: ctrl.retryActive,
  };
}
