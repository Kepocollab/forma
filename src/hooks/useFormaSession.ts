import { useEffect, useRef, useState } from "react";
import type { OpenUIError, ParseResult } from "@openuidev/react-lang";
import { deriveChainedState } from "@/engine/chainState";
import {
  DEFAULT_LIVE_STATUS, LiveStreamError, clearLiveKey, configureLiveKey, fetchLiveStatus, hasSessionLiveKey, type LiveKeyConfig,
} from "@/engine/liveClient";
import { LOCAL_PATCHES } from "@/engine/scenarios";
import { buildShareUrl, clearShareHashFromUrl, decodeShareHash } from "@/engine/shareLink";
import { diffOpenUiStatements } from "@/engine/statementDiff";
import { streamOpenUiPatch, type StreamedPatch } from "@/engine/streamClient";
import type { EngineSource, LiveErrorInfo, LiveStatus, StreamMetrics, StreamMode } from "@/engine/types";
import {
  createCustomWorkspaceId, readLocalWorkspaceMirror, sanitizeDecisionNote, sanitizeStateSnapshot, workspaceIdForScenario, type SavedWorkspace,
} from "@/engine/workspaceStore";
import { parseImportedOpenUiSnapshot } from "@/engine/openuiImport";
import { migrateLegacyRentWorkspace } from "@/engine/rentHorizonMigration";
import {
  INITIAL_METRICS, dispatchAction, exportWorkspaceBundle, formatEngineLabel, resetSnapshot, surfaceHeaderTitle,
  isAbortError, metricsAfterPatch, metricsForRestoredWorkspace, nextForkTitle, resumeWorkspace, upsertWorkspaceList, type ExportKind, type FormaActionEvent, type RunSurfaceOptions,
} from "@/hooks/sessionHelpers";
import { executeInstantSurface, executeLiveSurface } from "@/hooks/sessionStream";
import { resolveBootMode, shouldBootHome } from "@/hooks/autoLive";
import { useWorkspacePersistence } from "@/hooks/useWorkspacePersistence";
import { useWorkspaceHistory, type HistorySnapshot } from "@/hooks/useWorkspaceHistory";
export interface ToastNotice { id: number; message: string; undoable?: boolean }
export interface HistoryEntry { workspaceId?: string; scenarioId: string; title: string; }
const EMPTY_SYMBOLS: ReadonlySet<string> = new Set(); const EMPTY_LINES: ReadonlySet<number> = new Set();
const DESIGNING_PHASE = "Designing workspace…";
const REFINING_PHASE = "Refining workspace…";
export function useFormaSession() {
  const [scenarioId, setScenarioId] = useState("rent-vs-buy"); const [title, setTitle] = useState("Rent vs Buy Home Simulator");
  const [code, setCode] = useState(""); const [isStreaming, setIsStreaming] = useState(false);
  const [metrics, setMetrics] = useState<StreamMetrics>(INITIAL_METRICS); const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [patchCount, setPatchCount] = useState(0); const [patchPulseKey, setPatchPulseKey] = useState(0);
  const [patchedSymbols, setPatchedSymbols] = useState<ReadonlySet<string>>(EMPTY_SYMBOLS); const [highlightedLines, setHighlightedLines] = useState<ReadonlySet<number>>(EMPTY_LINES);
  const [history, setHistory] = useState<HistoryEntry[]>([]); const [toast, setToast] = useState<ToastNotice | null>(null);
  const [renderKey, setRenderKey] = useState(0); const [activeWorkspaceId, setActiveWorkspaceId] = useState("");
  const [hydratedState, setHydratedState] = useState<Record<string, unknown> | undefined>();
  const [mode, setModeState] = useState<StreamMode>("instant"); const [streamPhase, setStreamPhase] = useState(""); const [promptMode, setPromptModeState] = useState<"new" | "refine">("new"); const [activePrompt, setActivePrompt] = useState("");
  const [showHome, setShowHome] = useState<boolean>(() => shouldBootHome({ hasSavedWorkspace: readLocalWorkspaceMirror().some((ws) => ws.code.length > 0), hasShareHash: typeof window !== "undefined" && window.location.hash.includes("forma=") }));
  const [liveStatus, setLiveStatus] = useState<LiveStatus>(DEFAULT_LIVE_STATUS); const [liveError, setLiveError] = useState<LiveErrorInfo | null>(null);
  const { workspaces, workspacesRef, persistNow, scheduleSave, settlePendingSave, replaceList, removePersisted, loadInto } =
    useWorkspacePersistence();
  const undoHistory = useWorkspaceHistory(); const patchCountRef = useRef(0);

  const abortRef = useRef<AbortController | null>(null); const codeRef = useRef(""); const toastTimerRef = useRef<number | null>(null);
  const liveStateRef = useRef<Record<string, unknown>>({}); const streamingRef = useRef(false); const modeRef = useRef<StreamMode>("instant");
  const userActedRef = useRef(false); const explicitInstantRef = useRef(false); const activeIdRef = useRef<string>(activeWorkspaceId); const scenarioIdRef = useRef<string>(scenarioId); const manuallyRenamedRef = useRef(new Set<string>());
  activeIdRef.current = activeWorkspaceId; scenarioIdRef.current = scenarioId; modeRef.current = mode;
  function notify(message: string, undoable = false): void {
    setToast(undoable ? { id: Date.now(), message, undoable: true } : { id: Date.now(), message }); if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current); toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }
  function currentSnapshot(): HistorySnapshot { return { code: codeRef.current, state: liveStateRef.current, patchCount: patchCountRef.current }; }
  function setMode(next: StreamMode): void { explicitInstantRef.current = next === "instant"; setModeState(next); if (next === "instant") setLiveError(null); }
  function markStreaming(value: boolean): void { streamingRef.current = value; setIsStreaming(value); }
  function clearPatchHighlights(): void { setPatchedSymbols(EMPTY_SYMBOLS); setHighlightedLines(EMPTY_LINES); }
  function restoreWorkspace(workspace: SavedWorkspace, engine: EngineSource): void {
    abortRef.current?.abort(); abortRef.current = null; markStreaming(false); setLiveError(null); clearPatchHighlights(); setShowHome(false); setToast(null);
    const state = sanitizeStateSnapshot(workspace.state); liveStateRef.current = state; codeRef.current = workspace.code;
    setScenarioId(workspace.scenarioId); setTitle(workspace.title); setCode(workspace.code); setPatchCount(workspace.patchCount); patchCountRef.current = workspace.patchCount;
    activeIdRef.current = workspace.id; setActiveWorkspaceId(workspace.id); setParseErrors([]); setHydratedState(Object.keys(state).length > 0 ? state : undefined);
    setMetrics(metricsForRestoredWorkspace(workspace.code, engine)); setRenderKey((k) => k + 1);
  }

  async function runSurface(opts: RunSurfaceOptions): Promise<void> { userActedRef.current = true; return startSurface(opts); }
  function openNewHome(): void { settlePendingSave("flush"); abortRef.current?.abort(); abortRef.current = null; markStreaming(false); setStreamPhase(""); setToast(null); setShowHome(true); }
  function runScenarioStarter(id: string): void { void runSurface({ scenarioId: id, pushHistory: false, instantStarter: true }); }
  async function startSurface(opts: RunSurfaceOptions): Promise<void> {
    settlePendingSave("flush"); clearPatchHighlights(); setToast(null); setShowHome(false); setActivePrompt(opts.prompt ?? "");
    const isLive = modeRef.current === "live" && opts.instantStarter !== true; const requestedId = opts.scenarioId; const inherited = opts.inheritedState && Object.keys(opts.inheritedState).length > 0 ? sanitizeStateSnapshot(opts.inheritedState) : undefined;
    if (opts.pushHistory && codeRef.current.length > 0) {
      setHistory((prev) => [...prev.slice(-4), { workspaceId: activeWorkspaceId, scenarioId, title }]);
    } else if (!opts.pushHistory) setHistory([]);
    const isChainedScreen = Boolean(requestedId && opts.pushHistory); // chained @ToAssistant: restore saved target + merge inherited state, never re-stream
    if (!isLive && requestedId && (!opts.prompt || isChainedScreen)) {
      const saved = workspacesRef.current.find((item) => item.id === workspaceIdForScenario(requestedId) && item.code.length > 0);
      if (saved) {
        const updated = resumeWorkspace(saved, inherited, workspacesRef.current);
        restoreWorkspace(updated, metrics.engine); persistNow(updated); return;
      }
    }
    abortRef.current?.abort(); const controller = new AbortController(); abortRef.current = controller;
    if (!opts.pushHistory) { codeRef.current = ""; setCode(""); liveStateRef.current = inherited ? { ...inherited } : {}; }
    const initialId = !isLive && requestedId && (!opts.prompt || isChainedScreen) ? workspaceIdForScenario(requestedId) : createCustomWorkspaceId(); undoHistory.clear(initialId); markStreaming(true); setStreamPhase(DESIGNING_PHASE); setMetrics((prev) => ({ ...prev, linesReceived: 0 }));
    const callbacks = {
      signal: controller.signal, initialId, currentCode: codeRef.current, inherited,
      onFirstLiveCommit: (id: string) => { activeIdRef.current = id; setActiveWorkspaceId(id); setPatchCount(0); patchCountRef.current = 0; liveStateRef.current = inherited ? { ...inherited } : liveStateRef.current; undoHistory.clear(id); setParseErrors([]); setHydratedState(inherited ? { ...inherited } : undefined); setRenderKey((k) => k + 1); },
      onMeta: (nextScenario: string, nextTitle: string, engine: EngineSource) => { setScenarioId(nextScenario); setTitle(nextTitle); setMetrics((prev) => ({ ...prev, engine })); },
      onChunk: (fullCode: string, patch: Partial<StreamMetrics>) => { codeRef.current = fullCode; setCode(fullCode); setMetrics((prev) => ({ ...prev, ...patch })); setStreamPhase(DESIGNING_PHASE); },
      onComplete: (workspace: SavedWorkspace, finalMetrics: StreamMetrics) => {
        codeRef.current = workspace.code; setCode(workspace.code); setScenarioId(workspace.scenarioId); setTitle(workspace.title); setMetrics(finalMetrics); activeIdRef.current = workspace.id; setActiveWorkspaceId(workspace.id); setStreamPhase(""); persistNow(workspace);
      },
    };
    try {
      if (isLive) { setLiveError(null); await executeLiveSurface(opts, callbacks); }
      else {
        codeRef.current = ""; liveStateRef.current = inherited ? { ...inherited } : {}; activeIdRef.current = initialId; setActiveWorkspaceId(initialId); setCode(""); setPatchCount(0); patchCountRef.current = 0;
        setParseErrors([]); setHydratedState(inherited); setRenderKey((k) => k + 1); await executeInstantSurface(opts, callbacks);
      }
    } catch (error) {
      if (isLive && error instanceof LiveStreamError) setLiveError(error.info);
      else if (!isAbortError(error)) notify("Stream interrupted — retry to rebuild surface.");
    } finally {
      if (abortRef.current === controller) { abortRef.current = null; markStreaming(false); setStreamPhase(""); }
    }
  }
  function commitPatch(patched: StreamedPatch, label: string): void {
    const currentId = activeIdRef.current || workspaceIdForScenario(scenarioId); const base = workspacesRef.current.find((item) => item.id === currentId); const headerBefore = surfaceHeaderTitle(codeRef.current); const headerAfter = surfaceHeaderTitle(patched.mergedCode); const syncedTitle = headerAfter !== null && headerAfter !== headerBefore && !manuallyRenamedRef.current.has(currentId) ? headerAfter : null; if (syncedTitle !== null) setTitle(syncedTitle);
    undoHistory.recordBeforeChange(currentId, currentSnapshot());
    if (patched.stateChanges) {
      liveStateRef.current = { ...liveStateRef.current, ...patched.stateChanges };
      setHydratedState(liveStateRef.current); setRenderKey((key) => key + 1);
    }
    const diff = diffOpenUiStatements(codeRef.current, patched.mergedCode); const nextPatchCount = patchCountRef.current + 1;
    codeRef.current = patched.mergedCode; setCode(patched.mergedCode); setPatchCount(nextPatchCount); patchCountRef.current = nextPatchCount;
    setPatchedSymbols(new Set(diff.symbols)); setHighlightedLines(new Set(diff.changedLines)); setPatchPulseKey((k) => k + 1);
    setMetrics((prev) => metricsAfterPatch(prev, patched.mergedCode, patched.engine, patched.durationMs)); setStreamPhase("");
    notify(`Patched live · ${label}`, true);
    persistNow({ id: base?.id ?? currentId, scenarioId: base?.scenarioId ?? scenarioId, title: syncedTitle ?? base?.title ?? title, code: patched.mergedCode, state: liveStateRef.current, status: base?.status ?? "exploring", patchCount: nextPatchCount, updatedAt: Date.now(), ...(base?.note ? { note: base.note } : {}) });
  }
  async function runPatch(patchId: string, label: string, instruction?: string): Promise<void> {
    userActedRef.current = true; const currentCode = codeRef.current;
    if (!currentCode) return;
    settlePendingSave("flush"); abortRef.current?.abort();
    const isLocalInstant = modeRef.current !== "live" && !instruction && LOCAL_PATCHES[patchId] !== undefined; // catalog Instant: commit without dock cycle; Live/refine keeps streaming.
    const controller = new AbortController(); abortRef.current = controller; if (isLocalInstant) streamingRef.current = true; else { markStreaming(true); setStreamPhase(REFINING_PHASE); }
    try {
      const patched = await streamOpenUiPatch({
        currentCode, patchId, label, ...(instruction ? { instruction } : {}), liveState: liveStateRef.current, mode: modeRef.current, liveAvailable: liveStatus.available || hasSessionLiveKey(), signal: controller.signal,
        ...(isLocalInstant ? {} : { onPatchLine: () => setStreamPhase(REFINING_PHASE) }),
      });
      if (controller.signal.aborted) return;
      commitPatch(patched, label);
    } catch (error) {
      if (!isAbortError(error)) notify(error instanceof Error && error.message ? error.message : "Could not apply live patch.");
    } finally {
      if (abortRef.current === controller) { abortRef.current = null; streamingRef.current = false; if (!isLocalInstant) { markStreaming(false); setStreamPhase(""); } }
    }
  }
  async function applyPatch(patchId: string, label: string): Promise<void> { return runPatch(patchId, label); }
  /** Refines the living surface in place from a natural-language instruction. */
  async function refineSurface(instruction: string): Promise<void> {
    const clean = instruction.trim(); if (clean.length === 0 || codeRef.current.length === 0) return;
    return runPatch("refine-in-place", clean.length <= 48 ? clean : `${clean.slice(0, 47)}…`, clean);
  }
  function handleStateUpdate(snapshot: Record<string, unknown>): void {
    if (streamingRef.current || codeRef.current.length === 0) return;
    userActedRef.current = true; const state = sanitizeStateSnapshot(snapshot); undoHistory.scheduleDragSnapshot(activeIdRef.current, currentSnapshot());
    liveStateRef.current = state; const base = workspacesRef.current.find((item) => item.id === activeIdRef.current);
    if (!base) return;
    const next: SavedWorkspace = { ...base, code: codeRef.current, state, status: base.status ?? "exploring", updatedAt: Date.now() };
    workspacesRef.current = upsertWorkspaceList(workspacesRef.current, next); scheduleSave(next);
    if (Object.keys(base.state).length === 0 && Object.keys(state).length > 0) replaceList(workspacesRef.current);
  }

  function applyHistorySnapshot(target: HistorySnapshot): void {
    const base = workspacesRef.current.find((item) => item.id === activeIdRef.current);
    settlePendingSave("cancel"); clearPatchHighlights(); const state = sanitizeStateSnapshot(target.state);
    codeRef.current = target.code; liveStateRef.current = state; patchCountRef.current = target.patchCount;
    setCode(target.code); setPatchCount(target.patchCount); setParseErrors([]);
    setHydratedState(Object.keys(state).length > 0 ? state : undefined);
    setMetrics(metricsForRestoredWorkspace(target.code, metrics.engine)); setRenderKey((k) => k + 1);
    if (base) persistNow({ ...base, code: target.code, state, patchCount: target.patchCount, updatedAt: Date.now() });
  }
  function stepHistory(kind: "undo" | "redo"): void {
    if (streamingRef.current || codeRef.current.length === 0) return;
    const target = kind === "undo" ? undoHistory.undo(activeIdRef.current, currentSnapshot()) : undoHistory.redo(activeIdRef.current, currentSnapshot());
    if (!target) return;
    userActedRef.current = true; applyHistorySnapshot(target); notify(kind === "undo" ? "Undid change" : "Redid change");
  }
  function undo(): void { stepHistory("undo"); }
  function redo(): void { stepHistory("redo"); }
  function updateWorkspaceNote(note: string): void {
    const clean = sanitizeDecisionNote(note);
    settlePendingSave("flush");
    const base = workspacesRef.current.find((item) => item.id === activeIdRef.current);
    if (!base || sanitizeDecisionNote(base.note) === clean) return;
    userActedRef.current = true;
    const next: SavedWorkspace = { ...base, updatedAt: Date.now() };
    if (clean) next.note = clean; else delete next.note;
    persistNow(next); notify(clean ? "Decision note saved" : "Decision note cleared");
  }

  function selectWorkspace(id: string): void {
    userActedRef.current = true; if (id === activeIdRef.current && !showHome && !streamingRef.current && codeRef.current.length > 0) return;
    const saved = workspacesRef.current.find((item) => item.id === id); if (!saved) return;
    settlePendingSave("flush"); setHistory([]); restoreWorkspace(saved, metrics.engine); persistNow({ ...saved, updatedAt: Date.now() });
  }
  function renameWorkspace(id: string, nextTitle: string): void {
    const clean = nextTitle.trim(); const saved = clean ? workspacesRef.current.find((item) => item.id === id) : undefined;
    if (!saved || saved.title === clean) return;
    userActedRef.current = true; manuallyRenamedRef.current.add(id); if (id === activeIdRef.current) setTitle(clean); persistNow({ ...saved, title: clean, updatedAt: Date.now() });
  }
  function duplicateWorkspace(id: string): void {
    const saved = workspacesRef.current.find((item) => item.id === id); if (!saved) return;
    userActedRef.current = true; settlePendingSave("flush");
    const copy: SavedWorkspace = { ...saved, id: createCustomWorkspaceId(), status: "exploring", title: nextForkTitle(saved.title, workspacesRef.current.map((item) => item.title)), state: id === activeIdRef.current ? sanitizeStateSnapshot(liveStateRef.current) : saved.state, updatedAt: Date.now() };
    restoreWorkspace(copy, metrics.engine); persistNow(copy); notify(`Duplicated · ${copy.title}`);
  }
  function toggleWorkspaceStatus(id: string): void {
    const saved = workspacesRef.current.find((item) => item.id === id); if (!saved) return;
    userActedRef.current = true; settlePendingSave("flush"); const locked = saved.status !== "locked";
    persistNow({ ...saved, status: locked ? "locked" : "exploring", updatedAt: Date.now() }); notify(locked ? "Decision locked" : "Marked exploring");
  }
  function importOpenUiSnapshot(rawText: string, filename: string): void {
    const result = parseImportedOpenUiSnapshot(rawText, filename); if (!result.ok) { notify(`Invalid .openui — ${result.error}`); return; }
    const workspace: SavedWorkspace = migrateLegacyRentWorkspace({ id: createCustomWorkspaceId(), scenarioId: result.scenarioId, title: result.title, code: result.code, status: "exploring", state: {}, patchCount: 0, updatedAt: Date.now() });
    userActedRef.current = true; settlePendingSave("flush"); setHistory([]); restoreWorkspace(workspace, metrics.engine); persistNow(workspace); notify(`Imported · ${result.title}`);
  }
  function removeWorkspace(id: string): void {
    userActedRef.current = true; undoHistory.clear(id); manuallyRenamedRef.current.delete(id); const removingActive = id === activeIdRef.current; if (removingActive) settlePendingSave("cancel");
    const remaining = removePersisted(id); if (!removingActive) return;
    setHistory([]); const next = remaining[0]; if (next) restoreWorkspace(next, metrics.engine);
    else { codeRef.current = ""; setCode(""); activeIdRef.current = ""; setActiveWorkspaceId(""); setPatchCount(0); patchCountRef.current = 0; setShowHome(true); }
  }
  function resetSurface(): void {
    const active = workspacesRef.current.find((item) => item.id === activeIdRef.current);
    if (!active || streamingRef.current) return;
    userActedRef.current = true; undoHistory.recordBeforeChange(active.id, currentSnapshot());
    applyHistorySnapshot(resetSnapshot(active)); notify("Workspace reset", true);
  }
  function goBack(): void {
    const previous = history[history.length - 1]; if (!previous) return;
    userActedRef.current = true; const saved = workspacesRef.current.find((item) => item.id === previous.workspaceId && item.code.length > 0);
    settlePendingSave("flush"); setHistory((prev) => prev.slice(0, -1));
    if (saved) restoreWorkspace(saved, metrics.engine);
    else void runSurface({ scenarioId: previous.scenarioId, pushHistory: false });
  }
  async function connectLiveKey(config: LiveKeyConfig): Promise<void> {
    const status = await configureLiveKey(config); setLiveStatus(status); setLiveError(null); explicitInstantRef.current = false; setModeState("live"); notify("Live OpenUI connected (session RAM only)");
  }
  async function disconnectLiveKey(): Promise<void> {
    const status = await clearLiveKey(); setLiveStatus(status); setLiveError(null); if (!status.available) setModeState("instant"); notify("Live key disconnected");
  }
  function exportActiveWorkspace(kind: ExportKind): void {
    const currentId = activeIdRef.current || workspaceIdForScenario(scenarioId); const base = workspacesRef.current.find((item) => item.id === currentId);
    const note = sanitizeDecisionNote(base?.note);
    if (kind === "copy-share-link") {
      void buildShareUrl({ title, scenarioId, code: codeRef.current, state: liveStateRef.current, ...(note ? { note } : {}) })
        .then((url) => navigator.clipboard?.writeText(url).catch(() => undefined)).then(() => notify("Copied share link")).catch(() => notify("This workspace is too large for a share link."));
      return;
    }
    notify(exportWorkspaceBundle({ id: currentId, scenarioId, title, code: codeRef.current, state: liveStateRef.current, status: base?.status ?? "exploring", patchCount, updatedAt: Date.now(), ...(note ? { note } : {}) }, kind));
  }
  function handleAction(event: FormaActionEvent): void {
    dispatchAction(event, { applyPatch, notify, workspace: workspacesRef.current.find(w => w.id === activeIdRef.current), runSurface: (opts) => {
      if (!opts.scenarioId) return runSurface(opts);
      return runSurface({ ...opts, inheritedState: deriveChainedState(scenarioIdRef.current, opts.scenarioId, liveStateRef.current, codeRef.current) });
    } });
  }
  function applyErrors(messages: string[]): void { setParseErrors(messages); setMetrics((prev) => ({ ...prev, errorCount: messages.length })); }
  function handleParseResult(result: ParseResult | null): void { if (result) applyErrors(result.meta.errors.map((e) => `${e.code}: ${e.message}`)); }
  function handleErrors(errors: OpenUIError[]): void { applyErrors(errors.filter((e) => e.severity !== "warning").map((e) => `${e.code}: ${e.message}`)); }

  useEffect(() => {
    const controller = new AbortController(); const shareHash = typeof window !== "undefined" ? window.location.hash : ""; const hasShare = shareHash.includes("forma=");
    const statusPromise = fetchLiveStatus(controller.signal).catch(() => DEFAULT_LIVE_STATUS); // probe FIRST: /api/workspaces must never fire before statelessProxy is known
    const localFirst = readLocalWorkspaceMirror()[0]; const restoredLocal = !hasShare && localFirst !== undefined && localFirst.code.length > 0;
    if (restoredLocal) restoreWorkspace(localFirst, "local-fallback"); else if (!hasShare) setShowHome(shouldBootHome({ hasSavedWorkspace: false, hasShareHash: hasShare }));
    if (hasShare) {
      userActedRef.current = true;
      void statusPromise.then(() => (controller.signal.aborted ? null : decodeShareHash(shareHash))).then((res) => {
        if (!res || controller.signal.aborted) return;
        clearShareHashFromUrl(); if (!res.ok) { notify("This share link could not be opened."); setShowHome(true); return; }
        const shared: SavedWorkspace = migrateLegacyRentWorkspace({ id: createCustomWorkspaceId(), scenarioId: res.scenarioId, title: res.title, code: res.code, state: res.state ?? {}, status: "exploring", patchCount: 0, updatedAt: Date.now(), ...(res.note ? { note: res.note } : {}) });
        restoreWorkspace(shared, "local-fallback"); persistNow(shared); notify(`Opened shared workspace · ${res.title}`);
      });
    }
    void (async () => {
      const status = await statusPromise; if (controller.signal.aborted) return;
      setLiveStatus(status); if (resolveBootMode(status.available, explicitInstantRef.current) === "live") setModeState("live");
      const loaded = await loadInto(controller.signal, { merge: true }); if (controller.signal.aborted) return;
      const rustHead = loaded.workspaces[0];
      if (restoredLocal && localFirst) {
        if (loaded.source !== "rust-sse") return;
        const rustNewer = rustHead !== undefined && rustHead.code.length > 0 && (rustHead.id !== localFirst.id || rustHead.updatedAt > localFirst.updatedAt);
        if (rustNewer && !userActedRef.current) { restoreWorkspace(rustHead, "rust-sse"); return; }
        setMetrics((prev) => (prev.engine === "local-fallback" ? { ...prev, engine: "rust-sse" } : prev)); return;
      }
      if (userActedRef.current) return;
      if (loaded.source === "rust-sse" && rustHead && rustHead.code.length > 0) { replaceList(loaded.workspaces); restoreWorkspace(rustHead, "rust-sse"); }
    })();
    return () => { controller.abort(); abortRef.current?.abort(); if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const decisionNote = sanitizeDecisionNote(workspaces.find((item) => item.id === activeWorkspaceId)?.note);
  return {
    decisionNote, updateWorkspaceNote, undo, redo, canUndo: undoHistory.canUndo(activeWorkspaceId), canRedo: undoHistory.canRedo(activeWorkspaceId),
    scenarioId, title, code, isStreaming, streamPhase, activePrompt, promptMode, setPromptMode: (next: "new" | "refine") => setPromptModeState(next), refineSurface, showHome, openNewHome, runScenarioStarter,
    clearToast: () => { if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current); setToast(null); },
    metrics, parseErrors, patchCount, patchedSymbols, highlightedLines, patchPulseKey,
    history, toast, renderKey, workspaces, activeWorkspaceId, hydratedState, liveState: liveStateRef.current, mode, setMode, liveStatus, liveError,
    clearLiveError: () => setLiveError(null), engineLabel: formatEngineLabel(metrics.engine),
    runSurface, goBack, handleAction, handleParseResult, handleErrors, selectWorkspace, renameWorkspace, duplicateWorkspace,
    toggleWorkspaceStatus, importOpenUiSnapshot, removeWorkspace, resetSurface, handleStateUpdate, connectLiveKey,
    disconnectLiveKey, exportActiveWorkspace, flushPendingSave: () => settlePendingSave("flush"),
    stop: () => { abortRef.current?.abort(); abortRef.current = null; streamingRef.current = false; setIsStreaming(false); },
  };
}
export type { EngineSource };
