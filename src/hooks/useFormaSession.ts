import { exportWorkspaceBundle, type ExportGuard } from "./sessionExports";
import { useRef, useState, useSyncExternalStore } from "react";
import type { OpenUIError, ParseResult } from "@openuidev/react-lang";
import { deriveChainedState } from "@/engine/chainState";
import { DEFAULT_LIVE_STATUS, clearLiveKey, configureLiveKey, type LiveKeyConfig } from "@/engine/liveClient";
import { useSessionBoot } from "./useSessionBoot";
import { localStatus } from "@/engine/storageStatus";
import type { EngineSource, LiveErrorInfo, LiveStatus, StreamMetrics, StreamMode } from "@/engine/types";
import {
  createCustomWorkspaceId, isPrivateWorkspace, readLocalWorkspaceMirror, sanitizeDecisionNote, sanitizeStateSnapshot, workspaceIdForScenario, type SavedWorkspace,
} from "@/engine/workspaceStore";
import { parseImportedOpenUiSnapshot } from "@/engine/openuiImport";
import { migrateLegacyRentWorkspace } from "@/engine/rentHorizonMigration";
import {
  INITIAL_METRICS, applyStateOverridesToCode, dispatchAction, formatEngineLabel, resetSnapshot,
  metricsForRestoredWorkspace, nextForkTitle, resumeWorkspace, upsertWorkspaceList, type ExportKind, type FormaActionEvent, type RunSurfaceOptions,
} from "@/hooks/sessionHelpers";
import { RunRegistry } from "@/hooks/runRegistry";
import { createRunActions } from "@/hooks/sessionRuns";
import { shouldBootHome, reloadingWorkspace, rememberMode, rememberWorkspace, savedMode } from "@/hooks/autoLive";
import { useWorkspacePersistence } from "@/hooks/useWorkspacePersistence";
import { useWorkspaceHistory, type HistorySnapshot } from "@/hooks/useWorkspaceHistory";
export interface ToastNotice { id: number; message: string; undoable?: boolean }
export interface HistoryEntry { workspaceId?: string; scenarioId: string; title: string; }
const EMPTY_SYMBOLS: ReadonlySet<string> = new Set(); const EMPTY_LINES: ReadonlySet<number> = new Set();
const DESIGNING_PHASE = "Building the tool…"; const REFINING_PHASE = "Preparing the changes…";
export function useFormaSession() {
  const [scenarioId, setScenarioId] = useState("rent-vs-buy"); const [title, setTitle] = useState("Rent vs Buy Home Simulator");
  const [code, setCode] = useState("");
  const [metrics, setMetrics] = useState<StreamMetrics>(INITIAL_METRICS); const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [patchCount, setPatchCount] = useState(0); const [patchPulseKey, setPatchPulseKey] = useState(0);
  const [patchedSymbols, setPatchedSymbols] = useState<ReadonlySet<string>>(EMPTY_SYMBOLS); const [highlightedLines, setHighlightedLines] = useState<ReadonlySet<number>>(EMPTY_LINES);
  const [history, setHistory] = useState<HistoryEntry[]>([]); const [toast, setToast] = useState<ToastNotice | null>(null);
  const [renderKey, setRenderKey] = useState(0); const [activeWorkspaceId, setActiveWorkspaceId] = useState("");
  const [hydratedState, setHydratedState] = useState<Record<string, unknown> | undefined>();
  const [mode, setModeState] = useState<StreamMode>("instant");
  const reapprove = useRef<((id: string, text: string) => void) | undefined>(undefined);
  const [showHome, setShowHome] = useState<boolean>(() => shouldBootHome({ restoring: Boolean(reloadingWorkspace(readLocalWorkspaceMirror())), hasShareHash: typeof window !== "undefined" && window.location.hash.includes("forma=") }));
  const [liveStatus, setLiveStatus] = useState<LiveStatus>(DEFAULT_LIVE_STATUS); const [liveError, setLiveError] = useState<LiveErrorInfo | null>(null);
  const [registry] = useState(() => new RunRegistry()); useSyncExternalStore(registry.subscribe, registry.getVersion);
  const { workspaces, workspacesRef, persistNow, stageWorkspace, scheduleSave, settlePendingSave, replaceList, removePersisted, loadInto } =
    useWorkspacePersistence(() => new Set([activeIdRef.current, ...registry.streamingIds()]), onPeer,
      id => registry.get(id)?.phase === "streaming");
  const undoHistory = useWorkspaceHistory(); const patchCountRef = useRef(0);
  const revisionRef = useRef<((id: string) => number | undefined) | undefined>(undefined);
  const forkRef = useRef<((id: string, dest: string) => void) | undefined>(undefined);
  const historyListenerRef = useRef<((wsId: string, contextRevision: number | undefined) => void) | null>(null);
  const exportGuardRef = useRef<ExportGuard | null>(null);
  const removeListenerRef = useRef<((wsId: string) => void) | null>(null);

  const codeRef = useRef(""); const toastTimerRef = useRef<number | null>(null);
  const liveStateRef = useRef<Record<string, unknown>>({}); const modeRef = useRef<StreamMode>("instant");
  const userActedRef = useRef(false); const selectedMode = useRef<StreamMode | null>(savedMode()); const activeIdRef = useRef<string>(activeWorkspaceId); const scenarioIdRef = useRef<string>(scenarioId); const manuallyRenamedRef = useRef(new Set<string>());
  activeIdRef.current = activeWorkspaceId; scenarioIdRef.current = scenarioId; modeRef.current = mode;
  function notify(message: string, undoable = false): void {
    setToast(undoable ? { id: Date.now(), message, undoable: true } : { id: Date.now(), message }); if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current); toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }
  function onPeer(id: string, version?: SavedWorkspace, copy?: SavedWorkspace) {
    undoHistory.clear(id);
    if (copy) forkRef.current?.(id, copy.id);
    if (!showHome && activeIdRef.current === id) {
      if (copy || version) restoreWorkspace((copy ?? version)!);
      else openNewHome();
    }
    if (copy) notify(french() ? "Deux modifications simultanées. Ta copie est séparée." : "Concurrent edits saved in separate copies.");
  }
  function french() { return /"fr"/.test(codeRef.current) || navigator.language.startsWith("fr"); }
  function currentSnapshot(): HistorySnapshot { return { contextRevision: revisionRef.current?.(activeIdRef.current), code: codeRef.current, state: liveStateRef.current, patchCount: patchCountRef.current }; }
  function setMode(next: StreamMode): void { selectedMode.current = next; rememberMode(next); setModeState(next); if (next === "instant") setLiveError(null); }
  const activeStreaming = (): boolean => registry.get(activeIdRef.current)?.phase === "streaming";
  function clearPatchHighlights(): void { setPatchedSymbols(EMPTY_SYMBOLS); setHighlightedLines(EMPTY_LINES); }
  /** Shows a workspace; never aborts, resets or restarts any generation (its own keeps streaming). */
  function restoreWorkspace(workspace: SavedWorkspace, engine: EngineSource = metrics.engine): void {
    setLiveError(null); clearPatchHighlights(); setShowHome(false); setToast(null); rememberWorkspace(workspace.id);
    const state = sanitizeStateSnapshot(workspace.state); liveStateRef.current = state; codeRef.current = workspace.code;
    setScenarioId(workspace.scenarioId); setTitle(workspace.title); setCode(workspace.code); setPatchCount(workspace.patchCount); patchCountRef.current = workspace.patchCount;
    activeIdRef.current = workspace.id; setActiveWorkspaceId(workspace.id); setParseErrors([]); setHydratedState(Object.keys(state).length > 0 ? state : undefined);
    setMetrics(metricsForRestoredWorkspace(workspace.code, engine)); setRenderKey((k) => k + 1);
  }

  const runs = createRunActions({
    reapprove: (id, text) => reapprove.current?.(id, text),
    registry, activeId: activeIdRef, code: codeRef, liveState: liveStateRef, patchCount: patchCountRef, mode: modeRef, renamed: manuallyRenamedRef,
    workspaces: workspacesRef, persistNow, stage: stageWorkspace, flushSaves: () => settlePendingSave("flush"),
    recordUndo: (id, snapshot) => undoHistory.recordBeforeChange(id, snapshot), clearUndo: (id) => undoHistory.clear(id), notify,
    show: (workspace, engine) => restoreWorkspace(workspace, engine), setCode, setTitle, setScenarioId, setMetrics, setPatchCount, setLiveError,
    setHydrated: setHydratedState, bumpRender: () => setRenderKey((k) => k + 1),
    highlight: (symbols, lines) => { setPatchedSymbols(new Set(symbols)); setHighlightedLines(new Set(lines)); setPatchPulseKey((k) => k + 1); },
  });
  async function runSurface(opts: RunSurfaceOptions): Promise<void> { userActedRef.current = true; return startSurface(opts); }
  function openNewHome(): void { userActedRef.current = true; settlePendingSave("flush"); setToast(null); setShowHome(true); rememberWorkspace(""); }
  function runScenarioStarter(id: string): void { void runSurface({ scenarioId: id, pushHistory: false, instantStarter: true }); }
  async function startSurface(opts: RunSurfaceOptions): Promise<void> {
    clearPatchHighlights(); setToast(null); setShowHome(false);
    const isLive = modeRef.current === "live" && opts.instantStarter !== true; const requestedId = opts.scenarioId; const inherited = opts.inheritedState && Object.keys(opts.inheritedState).length > 0 ? sanitizeStateSnapshot(opts.inheritedState) : undefined;
    if (opts.pushHistory && codeRef.current.length > 0) setHistory((prev) => [...prev.slice(-4), { workspaceId: activeWorkspaceId, scenarioId, title }]);
    else if (!opts.pushHistory) setHistory([]);
    const isChainedScreen = Boolean(requestedId && opts.pushHistory); // chained @ToAssistant: restore saved target + merge inherited state, never re-stream
    if (!isLive && requestedId && (!opts.prompt || isChainedScreen) && !opts.workspaceId) {
      const saved = workspacesRef.current.find((item) => item.id === workspaceIdForScenario(requestedId) && item.code.length > 0 && !item.run);
      if (saved) { const updated = resumeWorkspace(saved, inherited, workspacesRef.current); restoreWorkspace(updated); persistNow(updated); return; }
    }
    return runs.startSurface(opts);
  }
  /** Relaunches a workspace's own request in place (interrupted, failed or « Régénérer »). */
  function relaunchWorkspace(id: string): void {
    userActedRef.current = true;
    void runs.relaunch(id);
  }
  /** Keeps what an interrupted generation produced and drops the interruption marker. */
  function keepWorkspace(id: string): void {
    const phase = registry.get(id)?.phase; if (phase === "error" || phase === "stopped") registry.forget(id);
    const saved = workspacesRef.current.find((item) => item.id === id); if (!saved?.run) return;
    const kept = { ...saved, updatedAt: Date.now() }; delete kept.run; persistNow(kept);
  }
  function stopWorkspace(id: string): void {
    const stopped = registry.stop(id); const saved = workspacesRef.current.find((item) => item.id === id);
    if (!stopped || !saved) return;
    const kept = { ...saved, code: stopped.preserved ? saved.code : stopped.lastRenderable || saved.code, updatedAt: Date.now() }; delete kept.run; persistNow(kept);
    if (id === activeIdRef.current && kept.code !== codeRef.current) { codeRef.current = kept.code; setCode(kept.code); }
  }
  const runPatch = runs.runPatch;
  async function applyPatch(patchId: string, label: string): Promise<void> { return runPatch(patchId, label); }
  /** Refines the living surface in place from a natural-language instruction. */
  async function refineSurface(instruction: string): Promise<void> {
    const clean = instruction.trim(); if (clean.length === 0 || codeRef.current.length === 0) return;
    return runPatch("refine-in-place", clean.length <= 48 ? clean : `${clean.slice(0, 47)}…`, clean);
  }
  function handleStateUpdate(snapshot: Record<string, unknown>): void {
    const run = registry.get(activeIdRef.current);
    const creating = run?.phase === "streaming" && run.kind === "create" && !run.preserved;
    if (activeWorkspaceId !== activeIdRef.current || creating || codeRef.current.length === 0 || workspacesRef.current.some(w => w.id === activeWorkspaceId && w.status === "locked")) return;
    userActedRef.current = true; const state = sanitizeStateSnapshot(snapshot); undoHistory.scheduleDragSnapshot(activeIdRef.current, currentSnapshot());
    liveStateRef.current = state; const base = workspacesRef.current.find((item) => item.id === activeIdRef.current);
    if (!base) return;
    const next: SavedWorkspace = { ...base, code: codeRef.current, state, status: base.status ?? "exploring", updatedAt: Date.now() };
    workspacesRef.current = upsertWorkspaceList(workspacesRef.current, next, new Set(registry.streamingIds())); scheduleSave(next);
    if (Object.keys(base.state).length === 0 && Object.keys(state).length > 0) replaceList(workspacesRef.current);
  }

  function applyHistorySnapshot(target: HistorySnapshot): void {
    const base = workspacesRef.current.find((item) => item.id === activeIdRef.current);
    settlePendingSave("cancel", false, activeIdRef.current); clearPatchHighlights(); const state = sanitizeStateSnapshot(target.state);
    codeRef.current = target.code; liveStateRef.current = state; patchCountRef.current = target.patchCount;
    setCode(target.code); setPatchCount(target.patchCount); setParseErrors([]);
    setHydratedState(Object.keys(state).length > 0 ? state : undefined);
    setMetrics(metricsForRestoredWorkspace(target.code, metrics.engine)); setRenderKey((k) => k + 1);
    if (base) persistNow({ ...base, code: target.code, state, patchCount: target.patchCount, updatedAt: Date.now() });
    if (activeIdRef.current) historyListenerRef.current?.(activeIdRef.current, target.contextRevision);
  }
  function stepHistory(kind: "undo" | "redo"): void {
    if (activeStreaming() || codeRef.current.length === 0) return;
    if (workspacesRef.current.some((item) => item.id === activeIdRef.current && item.status === "locked")) return;
    const target = kind === "undo" ? undoHistory.undo(activeIdRef.current, currentSnapshot()) : undoHistory.redo(activeIdRef.current, currentSnapshot());
    if (!target) return;
    const fr = french();
    userActedRef.current = true; applyHistorySnapshot(target); notify(kind === "undo" ? (fr ? "Mise à jour annulée" : "Undid change") : (fr ? "Modification rétablie" : "Redid change"));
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
    persistNow(next);
    if (localStatus(base.id) !== "failed") notify(clean ? french() ? "Note enregistrée" : "Decision note saved" : french() ? "Note effacée" : "Decision note cleared");
  }

  function selectWorkspace(id: string): void {
    userActedRef.current = true; if (id === activeIdRef.current && !showHome && codeRef.current.length > 0) return;
    const saved = workspacesRef.current.find((item) => item.id === id); if (!saved) return;
    settlePendingSave("flush"); setHistory([]); restoreWorkspace(saved); persistNow({ ...saved, updatedAt: Date.now() }); if (registry.get(id)?.phase === "done") registry.forget(id);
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
    forkRef.current?.(id, copy.id);
    restoreWorkspace(copy, metrics.engine); persistNow(copy); notify(`Plan B · ${copy.title}`);
  }
  function toggleWorkspaceStatus(id: string): void {
    userActedRef.current = true; settlePendingSave("flush");
    const saved = workspacesRef.current.find((item) => item.id === id); if (!saved) return;
    const locked = saved.status !== "locked";
    if (persistNow({ ...saved, status: locked ? "locked" : "exploring", updatedAt: Date.now() }, true)) notify(locked ? french() ? "Espace verrouillé" : "Decision locked" : french() ? "Espace déverrouillé" : "Marked exploring");
  }
  function importOpenUiSnapshot(rawText: string, filename: string): void {
    const result = parseImportedOpenUiSnapshot(rawText, filename); if (!result.ok) { notify(`Invalid .openui — ${result.error}`); return; }
    const workspace: SavedWorkspace = migrateLegacyRentWorkspace({ id: createCustomWorkspaceId(), scenarioId: result.scenarioId, title: result.title, code: result.code, localOnly: true, status: "exploring", state: {}, patchCount: 0, updatedAt: Date.now() });
    userActedRef.current = true; settlePendingSave("flush"); setHistory([]); restoreWorkspace(workspace, metrics.engine); persistNow(workspace); notify(`Imported · ${result.title}`);
  }
  function openLocalSurface(opts: { id?: string; scenarioId: string; title: string; code: string; state?: Record<string, unknown>; localOnly?: boolean }): string {
    userActedRef.current = true; settlePendingSave("flush"); setHistory([]);
    const ws: SavedWorkspace = { id: opts.id ?? createCustomWorkspaceId(), scenarioId: opts.scenarioId, title: opts.title, code: opts.code, state: sanitizeStateSnapshot(opts.state ?? {}), status: "exploring", patchCount: 0, updatedAt: Date.now(), ...(opts.localOnly ? { localOnly: true } : {}) };
    restoreWorkspace(ws, "local-fallback"); persistNow(ws); return ws.id;
  }
  function commitLocalPatch(opts: { code?: string; title?: string; stateChanges: Record<string, unknown>; prevContextRevision?: number; label?: string; suppressToast?: boolean }): boolean {
    const id = activeIdRef.current; userActedRef.current = true; settlePendingSave("flush");
    const base = workspacesRef.current.find((item) => item.id === id);
    if (!base || base.status === "locked" || activeIdRef.current !== id) return false;
    const nextState = sanitizeStateSnapshot({ ...liveStateRef.current, ...opts.stateChanges });
    const nextCode = applyStateOverridesToCode(opts.code ?? codeRef.current, nextState);
    const nextPatch = patchCountRef.current + 1; const nextTitle = opts.title?.trim() || base.title;
    if (!persistNow({ ...base, title: nextTitle, code: nextCode, state: nextState, patchCount: nextPatch, localOnly: true, updatedAt: Date.now() }, true)) return false;
    undoHistory.recordBeforeChange(base.id, { ...currentSnapshot(), ...(opts.prevContextRevision !== undefined ? { contextRevision: opts.prevContextRevision } : {}) });
    if (nextTitle !== base.title) { manuallyRenamedRef.current.add(base.id); setTitle(nextTitle); }
    codeRef.current = nextCode; liveStateRef.current = nextState; patchCountRef.current = nextPatch;
    setCode(nextCode); setPatchCount(nextPatch); setHydratedState(Object.keys(nextState).length > 0 ? nextState : undefined); setRenderKey((k) => k + 1);
    if (opts.label && !opts.suppressToast) notify(opts.label, true); return true;
  }
  function forkWithChanges(opts: { code?: string; stateChanges?: Record<string, unknown>; localOnly?: boolean }): string | null {
    const base = workspacesRef.current.find((item) => item.id === activeIdRef.current); if (!base) return null;
    userActedRef.current = true; settlePendingSave("flush");
    const nextState = sanitizeStateSnapshot({ ...liveStateRef.current, ...(opts.stateChanges ?? {}) });
    const copy: SavedWorkspace = { ...base, id: createCustomWorkspaceId(), status: "exploring", title: nextForkTitle(base.title, workspacesRef.current.map((item) => item.title)), code: applyStateOverridesToCode(opts.code ?? codeRef.current, nextState), state: nextState, patchCount: base.patchCount + 1, updatedAt: Date.now(), ...(opts.localOnly || base.localOnly ? { localOnly: true } : {}) };
    restoreWorkspace(copy, metrics.engine); persistNow(copy); notify(`Plan B · ${copy.title}`); return copy.id;
  }
  function removeWorkspace(id: string): void {
    const remaining = removePersisted(id);
    if (!remaining) { notify(french() ? "Suppression impossible. L’espace est conservé." : "Could not delete. Your space was kept."); return; }
    userActedRef.current = true; registry.kill(id); undoHistory.clear(id); manuallyRenamedRef.current.delete(id); removeListenerRef.current?.(id); const removingActive = id === activeIdRef.current;
    if (!removingActive) return;
    setHistory([]); const next = remaining[0]; if (next) restoreWorkspace(next, metrics.engine);
    else { codeRef.current = ""; setCode(""); activeIdRef.current = ""; setActiveWorkspaceId(""); setPatchCount(0); patchCountRef.current = 0; setShowHome(true); }
  }
  function resetSurface(): void {
    const active = workspacesRef.current.find((item) => item.id === activeIdRef.current);
    if (!active || activeStreaming() || active.status === "locked" || isPrivateWorkspace(active)) return;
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
  async function connectLiveKey(config: LiveKeyConfig, lang = "en"): Promise<void> {
    const status = await configureLiveKey(config); setLiveStatus(status); setLiveError(null); setMode("live");
    notify(lang === "fr" ? "Clé prête pour cette session" : "Key ready for this session");
  }
  async function disconnectLiveKey(lang = "en"): Promise<void> {
    setMode("instant");
    const status = await clearLiveKey(); setLiveStatus(status); setLiveError(null);
    notify(lang === "fr" ? "Clé retirée" : "Personal key removed");
  }
  function exportActiveWorkspace(kind: ExportKind): void {
    const base = workspacesRef.current.find((item) => item.id === activeIdRef.current);
    if (!base) return;
    void exportWorkspaceBundle({ ...base, title, code: codeRef.current, state: liveStateRef.current, updatedAt: Date.now() },
      kind, exportGuardRef.current, notify);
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

  useSessionBoot({ registry, userActedRef, selectedMode, toastTimerRef, restoreWorkspace, persistNow,
    loadInto, notify, setShowHome, setLiveStatus, setModeState });
  const decisionNote = sanitizeDecisionNote(workspaces.find((item) => item.id === activeWorkspaceId)?.note); const activeRun = registry.get(activeWorkspaceId);
  return {
    decisionNote, updateWorkspaceNote, undo, redo, canUndo: undoHistory.canUndo(activeWorkspaceId), canRedo: undoHistory.canRedo(activeWorkspaceId), previousSnapshot: undoHistory.peekPrevious(activeWorkspaceId),
    scenarioId, title, code, isStreaming: activeRun?.phase === "streaming", streamPhase: activeRun?.phase === "streaming" ? (activeRun.activity === "repairing" ? "Checking and repairing the tool…" : activeRun.kind === "create" ? DESIGNING_PHASE : REFINING_PHASE) : "", activePrompt: activeRun?.prompt ?? "", refineSurface, showHome, openNewHome, runScenarioStarter,
    clearToast: () => { if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current); setToast(null); },
    metrics, parseErrors, patchCount, patchedSymbols, highlightedLines, patchPulseKey,
    history, toast, renderKey, workspaces, activeWorkspaceId, hydratedState, get liveState() { return liveStateRef.current; }, mode, setMode, liveStatus, liveError,
    clearLiveError: () => setLiveError(null), engineLabel: formatEngineLabel(metrics.engine),
    runSurface, goBack, handleAction, handleParseResult, handleErrors, selectWorkspace, renameWorkspace, duplicateWorkspace,
    toggleWorkspaceStatus, importOpenUiSnapshot, removeWorkspace, resetSurface, handleStateUpdate, connectLiveKey,
    disconnectLiveKey, exportActiveWorkspace, flushPendingSave: () => settlePendingSave("flush"),
    stop: () => stopWorkspace(activeIdRef.current), stopWorkspace, relaunchWorkspace, keepWorkspace, registry, runVersion: registry.getVersion(),
    openLocalSurface, commitLocalPatch, forkWithChanges, notify,
    currentWorkspace: (id: string) => workspacesRef.current.find(w => w.id === id),
    restoreCopy: (item: SavedWorkspace) => {
      userActedRef.current = true; settlePendingSave("flush"); setHistory([]); restoreWorkspace(item, "local-fallback"); persistNow(item);
    },
    registerContextHooks: (hooks: { reapprove?: (id: string, text: string) => void; getRevision?: (id: string) => number | undefined; onFork?: (id: string, dest: string) => void;
      onHistory?: (wsId: string, rev: number | undefined) => void; guardExport?: ExportGuard; onRemove?: (wsId: string) => void }) => {
      revisionRef.current = hooks.getRevision; forkRef.current = hooks.onFork;
      reapprove.current = hooks.reapprove;
      historyListenerRef.current = hooks.onHistory ?? null; exportGuardRef.current = hooks.guardExport ?? null; removeListenerRef.current = hooks.onRemove ?? null;
    },
  };
}
export type { EngineSource };
