import { useChangeRequests } from "./useChangeRequests";
import { resolveLocalUpdate, sameEditorState, type LocalPatch } from "./sessionLocalEdit";
import { completeHomeRequest } from "@/engine/tabDraft";
import { projectRangeSnapshot } from "@/openui/components/interactive/formaRangeTransaction";
import { homeCommands } from "./sessionHomeDay";
import { exportWorkspaceBundle, type ExportGuard } from "./sessionExports";
import { useRef, useState, useSyncExternalStore } from "react";
import type { OpenUIError, ParseResult } from "@openuidev/react-lang";
import { deriveChainedState } from "@/engine/chainState";
import { useSessionConnection } from "./useSessionConnection";
import { useSessionBoot } from "./useSessionBoot";
import { localStatus } from "@/engine/storageStatus";
import type { EngineSource, LiveErrorInfo, LiveStatus, StreamMetrics, StreamMode } from "@/engine/types";
import { createCustomWorkspaceId, isPrivateWorkspace, readLocalWorkspaceMirror, sanitizeDecisionNote, sanitizeStateSnapshot, workspaceIdForScenario, type SavedWorkspace } from "@/engine/workspaceStore";
import { parseImportedOpenUiSnapshot } from "@/engine/openuiImport";
import { migrateLegacyRentWorkspace } from "@/engine/rentHorizonMigration";
import { INITIAL_METRICS, streamPhaseLabel, applyStateOverridesToCode, dispatchAction, formatEngineLabel, resetSnapshot, isFrenchLanguageSelected, readSavedLiveModel, saveLiveModelChoice, metricsForRestoredWorkspace, nextForkLabel, nextForkTitle, resumeWorkspace, upsertWorkspaceList, type ExportKind, type FormaActionEvent, type RunSurfaceOptions } from "@/hooks/sessionHelpers";
import { RunRegistry } from "@/hooks/runRegistry";
import { createRunActions } from "@/hooks/sessionRuns";
import { shouldBootHome, reloadingWorkspace, rememberMode, rememberWorkspace, savedMode } from "@/hooks/autoLive";
import { useWorkspacePersistence } from "@/hooks/useWorkspacePersistence";
import { useWorkspaceHistory, type HistorySnapshot } from "@/hooks/useWorkspaceHistory";
export interface ToastNotice { id: number; message: string; undoable?: boolean }
export interface HistoryEntry { workspaceId?: string; scenarioId: string; title: string; }
const EMPTY_SYMBOLS: ReadonlySet<string> = new Set(); const EMPTY_LINES: ReadonlySet<number> = new Set();
export function useFormaSession() {
  const [scenarioId, setScenarioId] = useState("rent-vs-buy"); const [title, setTitle] = useState("Rent vs Buy Home Simulator");
  const [code, setCode] = useState(""); const [metrics, setMetrics] = useState<StreamMetrics>(INITIAL_METRICS); const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [patchCount, setPatchCount] = useState(0); const [patchPulseKey, setPatchPulseKey] = useState(0);
  const [patchedSymbols, setPatchedSymbols] = useState<ReadonlySet<string>>(EMPTY_SYMBOLS); const [highlightedLines, setHighlightedLines] = useState<ReadonlySet<number>>(EMPTY_LINES);
  const [history, setHistory] = useState<HistoryEntry[]>([]); const [toast, setToast] = useState<ToastNotice | null>(null);
  const [renderKey, setRenderKey] = useState(0); const [activeWorkspaceId, setActiveWorkspaceId] = useState(""); const [hydratedState, setHydratedState] = useState<Record<string, unknown> | undefined>();
  const [mode, setModeState] = useState<StreamMode>(() => savedMode() ?? "live");
  const reapprove = useRef<((id: string, text: string) => void) | undefined>(undefined);
  const [showHome, setShowHome] = useState<boolean>(() => shouldBootHome({ restoring: Boolean(reloadingWorkspace(readLocalWorkspaceMirror())), hasShareHash: typeof window !== "undefined" && window.location.hash.includes("forma=") }));
  const [liveError, setLiveError] = useState<LiveErrorInfo | null>(null);
  const { liveStatus, setLiveStatus, connection } = useSessionConnection(notify, () => setMode("live"), () => setLiveError(null));
  const savedModelRef = useRef<string | null>(readSavedLiveModel());
  const applyLiveStatus = (next: LiveStatus) => setLiveStatus(savedModelRef.current && next.available && next.models.includes(savedModelRef.current) ? { ...next, model: savedModelRef.current } : next);
  function selectLiveModel(nextModel: string): void {
    const clean = nextModel.trim(); if (!clean) return;
    savedModelRef.current = clean; saveLiveModelChoice(clean);
    setLiveStatus((prev) => ({ ...prev, model: clean })); notify(isFrenchLanguageSelected() ? `Modèle · ${clean}` : `Model · ${clean}`);
  }
  const [registry] = useState(() => new RunRegistry()); useSyncExternalStore(registry.subscribe, registry.getVersion);
  const { workspaces, workspacesRef, persistNow, stageWorkspace, scheduleSave, settlePendingSave, replaceList, removePersisted, loadInto, peerDrafts, refreshFromDisk, acceptNumber, acceptAssignment } = useWorkspacePersistence(() => new Set([activeIdRef.current, ...registry.streamingIds()]), onPeer, id => registry.get(id)?.phase === "streaming");
  const undoHistory = useWorkspaceHistory(); const patchCountRef = useRef(0);
  const revisionRef = useRef<((id: string) => number | undefined) | undefined>(undefined); const forkRef = useRef<((id: string, dest: string) => void) | undefined>(undefined);
  const historyListenerRef = useRef<((wsId: string, contextRevision: number | undefined) => void) | null>(null);
  const exportGuardRef = useRef<ExportGuard | null>(null); const removeListenerRef = useRef<((wsId: string) => void) | null>(null);
  const codeRef = useRef(""); const toastTimerRef = useRef<number | null>(null); const lastLockedRef = useRef(0);
  const pendingDeleteRef = useRef<{ workspace: SavedWorkspace; wasActive: boolean; returnHome: boolean; timer: number } | null>(null);
  const liveStateRef = useRef<Record<string, unknown>>({}); const modeRef = useRef<StreamMode>(mode);
  const userActedRef = useRef(false); const selectedMode = useRef<StreamMode | null>(savedMode()); const activeIdRef = useRef<string>(activeWorkspaceId); const scenarioIdRef = useRef<string>(scenarioId); const manuallyRenamedRef = useRef(new Set<string>());
  activeIdRef.current = activeWorkspaceId; scenarioIdRef.current = scenarioId; modeRef.current = mode;
  function discardPendingDelete(): void { const p = pendingDeleteRef.current; if (!p) return; pendingDeleteRef.current = null; window.clearTimeout(p.timer); undoHistory.clear(p.workspace.id); }
  function notify(message: string, undoable = false, durationMs = undoable ? 5000 : 2400): void {
    discardPendingDelete(); setToast(undoable ? { id: Date.now(), message, undoable: true } : { id: Date.now(), message });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current); toastTimerRef.current = window.setTimeout(() => setToast(null), durationMs);
  }
  const notifyLocked = (): void => { const now = Date.now(); if (now - lastLockedRef.current < 1800) return; lastLockedRef.current = now; notify(french() ? "Espace verrouillé · Déverrouille-le pour modifier." : "Space is locked · Unlock to make changes."); };
  function onPeer(id: string, version?: SavedWorkspace, copy?: SavedWorkspace, previous?: SavedWorkspace) {
    if (registry.stop(id)) registry.forget(id); // The in-flight reply no longer owns this version.
    undoHistory.clear(id);
    if (previous) undoHistory.recordBeforeChange(id,{title:previous.title,code:previous.code,state:previous.state,patchCount:previous.patchCount,contextRevision:revisionRef.current?.(id)});
    if (copy) forkRef.current?.(id, copy.id);
    const next = copy ?? version;
    if (!showHome && activeIdRef.current === id) { if (next) restoreWorkspace(next); else openNewHome(); }
    if (copy) notify(french() ? "Deux modifications simultanées. Ta copie est séparée." : "Concurrent edits saved in separate copies.");
  }
  const french = isFrenchLanguageSelected;
  const clearPatchHighlights = () => { setPatchedSymbols(EMPTY_SYMBOLS); setHighlightedLines(EMPTY_LINES); };
  const activeStreaming = () => registry.get(activeIdRef.current)?.phase === "streaming";
  const currentSnapshot = (): HistorySnapshot => ({ title, contextRevision: revisionRef.current?.(activeIdRef.current), code: codeRef.current, state: liveStateRef.current, patchCount: patchCountRef.current });
  const setMode = (next: StreamMode) => { selectedMode.current = next; rememberMode(next); setModeState(next); if (next === "instant") setLiveError(null); };
  /** Shows a workspace; never aborts, resets or restarts any generation (its own keeps streaming). */
  function restoreWorkspace(workspace: SavedWorkspace, engine: EngineSource = metrics.engine): void {
    setLiveError(null); clearPatchHighlights(); setShowHome(false); setToast(null); rememberWorkspace(workspace.id);
    const state = sanitizeStateSnapshot(workspace.state); liveStateRef.current = state; codeRef.current = workspace.code;
    setScenarioId(workspace.scenarioId); setTitle(workspace.title); setCode(workspace.code); setPatchCount(workspace.patchCount); patchCountRef.current = workspace.patchCount;
    activeIdRef.current = workspace.id; setActiveWorkspaceId(workspace.id); setParseErrors([]); setHydratedState(Object.keys(state).length > 0 ? state : undefined);
    setMetrics(metricsForRestoredWorkspace(workspace.code, engine)); setRenderKey((k) => k + 1);
  }
  const change = useChangeRequests({ activeId:activeWorkspaceId,showHome,status:liveStatus,live:mode==="live",registry,notify, current:()=>workspacesRef.current.find(w=>w.id===activeIdRef.current),flush:()=>settlePendingSave("flush"), patch:(...args):Promise<void>=>runs.runPatch(...args),start:runSurface });
  const runs = createRunActions({ changes:change.bridge, reapprove: (id, text) => reapprove.current?.(id, text), registry, activeId: activeIdRef, code: codeRef, liveState: liveStateRef, patchCount: patchCountRef, mode: modeRef, renamed: manuallyRenamedRef, workspaces: workspacesRef, persistNow, stage: stageWorkspace, flushSaves: () => settlePendingSave("flush"), recordUndo: (id, snapshot) => undoHistory.recordBeforeChange(id, snapshot), clearUndo: (id) => undoHistory.clear(id), notify, show: (workspace, engine) => restoreWorkspace(workspace, engine), setCode, setTitle, setScenarioId, setMetrics, setPatchCount, setLiveError, setHydrated: setHydratedState, bumpRender: () => setRenderKey((k) => k + 1), highlight: (symbols, lines) => { setPatchedSymbols(new Set(symbols)); setHighlightedLines(new Set(lines)); setPatchPulseKey((k) => k + 1); } });
  async function runSurface(opts: RunSurfaceOptions): Promise<void> { userActedRef.current = true; return startSurface(opts); }
  function openNewHome(): void { userActedRef.current = true; settlePendingSave("flush"); setToast(null); setShowHome(true); rememberWorkspace(""); }
  function runScenarioStarter(id: string): void { void runSurface({ scenarioId: id, pushHistory: false, instantStarter: true }); }
  async function startSurface(opts: RunSurfaceOptions): Promise<void> {
    clearPatchHighlights(); setToast(null); setShowHome(false);
    const isLive = modeRef.current === "live" && opts.instantStarter !== true; const requestedId = opts.scenarioId; const inherited = opts.inheritedState && Object.keys(opts.inheritedState).length > 0 ? sanitizeStateSnapshot(opts.inheritedState) : undefined;
    if (opts.pushHistory && codeRef.current.length > 0) setHistory((prev) => [...prev.slice(-4), { workspaceId: activeWorkspaceId, scenarioId, title }]); else if (!opts.pushHistory) setHistory([]);
    const isChainedScreen = Boolean(requestedId && opts.pushHistory);
    if (!isLive && requestedId && (!opts.prompt || isChainedScreen) && !opts.workspaceId) {
      const saved = workspacesRef.current.find((item) => item.id === workspaceIdForScenario(requestedId) && item.code.length > 0 && !item.run);
      if (saved) { const updated = resumeWorkspace(opts.localOnly ? {...saved,localOnly:true} : saved, inherited, workspacesRef.current); restoreWorkspace(updated); persistNow(updated); return; }
    }
    return runs.startSurface(opts);
  }
  function relaunchWorkspace(id: string, revision?: Parameters<typeof runs.relaunch>[1]): void {
    userActedRef.current = true;
    if (!liveStatus.available && (revision || registry.get(id)?.viaAi || workspacesRef.current.find(w=>w.id===id)?.viaAi)) notify(french() ? "IA indisponible. Ta demande reste ici." : "AI is unavailable. Your request is still here."); else void runs.relaunch(id, revision);
  }
  function keepWorkspace(id: string): void {
    const phase = registry.get(id)?.phase; if (phase === "error" || phase === "stopped") { registry.forget(id); if (id === activeIdRef.current) setLiveError(null); }
    const saved = workspacesRef.current.find((item) => item.id === id); if (!saved?.run) return;
    const kept = { ...saved, updatedAt: Date.now() }; delete kept.run; persistNow(kept);
  }
  function stopWorkspace(id: string): void {
    const stopped = registry.stop(id); const saved = workspacesRef.current.find((item) => item.id === id); if (!stopped || !saved) return;
    const kept = { ...saved, code: stopped.preserved ? saved.code : stopped.lastRenderable || saved.code, updatedAt: Date.now() };
    if (stopped.preserved || stopped.kind !== "create" || isPrivateWorkspace(kept)) delete kept.run; persistNow(kept);
    if (id === activeIdRef.current && kept.code !== codeRef.current) { codeRef.current = kept.code; setCode(kept.code); }
  }
  const runPatch = runs.runPatch;
  async function applyPatch(patchId: string, label: string): Promise<void> { return runPatch(patchId, label, undefined, true); }
  async function refineSurface(instruction: string): Promise<void> {
    const clean = instruction.trim(); if (clean.length === 0 || codeRef.current.length === 0) return;
    return runPatch("refine-in-place", clean.length <= 48 ? clean : `${clean.slice(0, 47)}…`, clean);
  }
  function handleStateUpdate(snapshot: Record<string, unknown>): void {
    if (activeWorkspaceId !== activeIdRef.current || codeRef.current.length === 0) return;
    if (workspacesRef.current.some(w => w.id === activeWorkspaceId && w.status === "locked")) { notifyLocked(); return; }
    const routed = projectRangeSnapshot(activeWorkspaceId, snapshot, liveStateRef.current, handleStateUpdate);
    if (!routed) return;
    userActedRef.current = true; const state = sanitizeStateSnapshot(routed); if (sameEditorState(state,liveStateRef.current,codeRef.current)) return; undoHistory.scheduleDragSnapshot(activeIdRef.current, currentSnapshot());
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
    const restoredTitle = base && !manuallyRenamedRef.current.has(base.id) ? target.title : undefined;
    if (restoredTitle!==undefined) setTitle(restoredTitle);
    if (base) persistNow({ ...base, title:restoredTitle ?? base.title, code:target.code, state, patchCount:target.patchCount, updatedAt:Date.now() });
    if (activeIdRef.current) historyListenerRef.current?.(activeIdRef.current, target.contextRevision);
  }
  function stepHistory(kind: "undo" | "redo"): void {
    if (kind === "undo" && pendingDeleteRef.current) {
      const pending = pendingDeleteRef.current; pendingDeleteRef.current = null; window.clearTimeout(pending.timer);
      const restored: SavedWorkspace = { ...pending.workspace, updatedAt: Date.now() };
      userActedRef.current = true; persistNow(restored);
      if (pending.wasActive && !pending.returnHome) restoreWorkspace(restored, metrics.engine);
      notify(french() ? `« ${restored.title} » restauré` : `Restored "${restored.title}"`); return;
    }
    if (activeStreaming() || codeRef.current.length === 0) return;
    if (workspacesRef.current.some((item) => item.id === activeIdRef.current && item.status === "locked")) { notifyLocked(); return; }
    const target = kind === "undo" ? undoHistory.undo(activeIdRef.current, currentSnapshot()) : undoHistory.redo(activeIdRef.current, currentSnapshot());
    if (!target) return;
    const fr = french();
    userActedRef.current = true; applyHistorySnapshot(target); notify(kind === "undo" ? (fr ? "Mise à jour annulée" : "Undid change") : (fr ? "Modification rétablie" : "Redid change"));
  }
  const undo = () => stepHistory("undo"); const redo = () => stepHistory("redo");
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
    settlePendingSave("flush");
    const saved = workspacesRef.current.find((item) => item.id === id); if (!saved) return;
    setHistory([]); restoreWorkspace(saved); persistNow({ ...saved, updatedAt: Date.now() }); if (registry.get(id)?.phase === "done") registry.forget(id);
  }
  function renameWorkspace(id: string, nextTitle: string): void {
    const clean = nextTitle.trim(); const saved = clean ? workspacesRef.current.find((item) => item.id === id) : undefined;
    if (!saved || saved.title === clean) return;
    userActedRef.current = true; manuallyRenamedRef.current.add(id); if (id === activeIdRef.current) setTitle(clean); persistNow({ ...saved, title: clean, updatedAt: Date.now() });
  }
  function commitFork(base: SavedWorkspace, extra: Partial<SavedWorkspace>): string {
    const titles = workspacesRef.current.map((item) => item.title); const label = nextForkLabel(base.title, titles);
    const copy: SavedWorkspace = { ...base, id: createCustomWorkspaceId(), status: "exploring", title: nextForkTitle(base.title, titles), updatedAt: Date.now(), ...extra };
    manuallyRenamedRef.current.add(copy.id); restoreWorkspace(copy, metrics.engine); persistNow(copy);
    notify(french() ? `${label} créé · ${copy.title}` : `Created ${label} · ${copy.title}`); return copy.id;
  }
  function duplicateWorkspace(id: string): void {
    const saved = workspacesRef.current.find((item) => item.id === id); if (!saved) return;
    userActedRef.current = true; settlePendingSave("flush");
    forkRef.current?.(id, commitFork(saved, { state: id === activeIdRef.current ? sanitizeStateSnapshot(liveStateRef.current) : saved.state }));
  }
  function toggleWorkspaceStatus(id: string): void {
    userActedRef.current = true; settlePendingSave("flush");
    const saved = workspacesRef.current.find((item) => item.id === id); if (!saved) return;
    const locked = saved.status !== "locked";
    if (persistNow({ ...saved, status: locked ? "locked" : "exploring", updatedAt: Date.now() }, true)) notify(locked ? french() ? "Espace verrouillé" : "Decision locked" : french() ? "Espace déverrouillé" : "Marked exploring");
  }
  function importOpenUiSnapshot(rawText: string, filename: string): void {
    const result = parseImportedOpenUiSnapshot(rawText, filename); if (!result.ok) { notify(french() ? "Fichier OpenUI invalide. Vérifie le format et sa taille." : `Invalid .openui: ${result.error}`); return; }
    const workspace: SavedWorkspace = migrateLegacyRentWorkspace({ id: createCustomWorkspaceId(), scenarioId: result.scenarioId, title: result.title, code: result.code, localOnly: true, status: "exploring", state: {}, patchCount: 0, updatedAt: Date.now() });
    userActedRef.current = true; settlePendingSave("flush"); setHistory([]); restoreWorkspace(workspace, metrics.engine); persistNow(workspace); notify(`${french() ? "Importé" : "Imported"} · ${result.title}`);
  }
  function openLocalSurface(opts: { submittedPrompt?: string; id?: string; scenarioId: string; title: string; code: string; state?: Record<string, unknown>; localOnly?: boolean }): string {
    userActedRef.current = true; settlePendingSave("flush"); setHistory([]);
    const ws: SavedWorkspace = { id: opts.id ?? createCustomWorkspaceId(), scenarioId: opts.scenarioId, title: opts.title, code: opts.code, state: sanitizeStateSnapshot(opts.state ?? {}), status: "exploring", patchCount: 0, updatedAt: Date.now(), ...(opts.localOnly ? { localOnly: true } : {}) };
    restoreWorkspace(ws, "local-fallback");
    if (persistNow(ws)) completeHomeRequest(opts.submittedPrompt);
    return ws.id;
  }
  function commitLocalPatch(opts: LocalPatch): boolean {
    const id = activeIdRef.current; userActedRef.current = true; if (!opts.editorTarget) settlePendingSave("flush");
    const base = workspacesRef.current.find((item) => item.id === id);
    if (!base || activeIdRef.current !== id) return false;
    if (base.status === "locked") { notifyLocked(); return false; }
    const resolved = resolveLocalUpdate(opts,base,codeRef.current,liveStateRef.current,activeStreaming());
    if (!resolved) return false;
    const {nextCode,nextState}=resolved;
    const nextPatch = patchCountRef.current + 1; const nextTitle = opts.title?.trim() || base.title;
    if (!persistNow({ ...base, title: nextTitle, code: nextCode, state: nextState, patchCount: nextPatch, localOnly: true, updatedAt: Date.now() }, true,!!opts.editorTarget)) return false;
    undoHistory.recordBeforeChange(base.id, { ...currentSnapshot(), ...(opts.prevContextRevision !== undefined ? { contextRevision: opts.prevContextRevision } : {}) });
    if (nextTitle !== base.title) { manuallyRenamedRef.current.add(base.id); setTitle(nextTitle); }
    codeRef.current = nextCode; liveStateRef.current = nextState; patchCountRef.current = nextPatch;
    setCode(nextCode); setPatchCount(nextPatch);
    if (!opts.editorTarget) { setHydratedState(Object.keys(nextState).length > 0 ? nextState : undefined); setRenderKey((k) => k + 1); }
    if (opts.label && !opts.suppressToast) notify(opts.label, true); return true;
  }
  function forkWithChanges(opts: { code?: string; stateChanges?: Record<string, unknown>; localOnly?: boolean }): string | null {
    const base = workspacesRef.current.find((item) => item.id === activeIdRef.current); if (!base) return null;
    userActedRef.current = true; settlePendingSave("flush");
    const state = sanitizeStateSnapshot({ ...liveStateRef.current, ...(opts.stateChanges ?? {}) });
    return commitFork(base, { code: applyStateOverridesToCode(opts.code ?? codeRef.current, state), state, patchCount: base.patchCount + 1, ...(opts.localOnly || base.localOnly ? { localOnly: true } : {}) });
  }
  function removeWorkspace(id: string): void {
    settlePendingSave("flush"); const doomed = workspacesRef.current.find((item) => item.id === id); const remaining = removePersisted(id);
    if (!remaining) { notify(french() ? "Suppression impossible. L’espace est conservé." : "Could not delete. Your space was kept."); return; }
    userActedRef.current = true; registry.kill(id); change.bridge.forget(id); manuallyRenamedRef.current.delete(id); removeListenerRef.current?.(id); const removingActive = id === activeIdRef.current;
    if (removingActive) {
      setHistory([]); const next = !showHome ? remaining[0] : undefined; if (next) restoreWorkspace(next, metrics.engine);
      else { codeRef.current = ""; setCode(""); activeIdRef.current = ""; setActiveWorkspaceId(""); setPatchCount(0); patchCountRef.current = 0; setShowHome(true); }
    }
    if (doomed) {
      notify(french() ? `« ${doomed.title} » supprimé` : `Removed "${doomed.title}"`, true, 5000);
      pendingDeleteRef.current = { workspace: doomed, wasActive: removingActive, returnHome: showHome, timer: window.setTimeout(discardPendingDelete, 5000) };
    } else undoHistory.clear(id);
  }
  function resetSurface(): void {
    const active = workspacesRef.current.find((item) => item.id === activeIdRef.current);
    if (!active || activeStreaming() || isPrivateWorkspace(active)) return;
    if (active.status === "locked") { notifyLocked(); return; }
    userActedRef.current = true; undoHistory.recordBeforeChange(active.id, currentSnapshot());
    applyHistorySnapshot(resetSnapshot(active)); notify(french() ? "Espace réinitialisé" : "Workspace reset", true);
  }
  function goBack(): void {
    const previous = history[history.length - 1]; if (!previous) return;
    userActedRef.current = true; const saved = workspacesRef.current.find((item) => item.id === previous.workspaceId && item.code.length > 0);
    settlePendingSave("flush"); setHistory((prev) => prev.slice(0, -1));
    if (saved) restoreWorkspace(saved, metrics.engine); else void runSurface({ scenarioId: previous.scenarioId, pushHistory: false });
  }
  function exportActiveWorkspace(kind: ExportKind): void {
    const base = workspacesRef.current.find((item) => item.id === activeIdRef.current); if (!base) return;
    void exportWorkspaceBundle({ ...base, title, code: codeRef.current, state: liveStateRef.current, updatedAt: Date.now() }, kind, exportGuardRef.current, notify);
  }
  function handleAction(event: FormaActionEvent): void {
    dispatchAction(event, { applyPatch, prepare:change.propose, notify, workspace: workspacesRef.current.find(w => w.id === activeIdRef.current),
      runSurface: (opts) => runSurface(opts.scenarioId ? { ...opts, inheritedState: deriveChainedState(scenarioIdRef.current, opts.scenarioId, liveStateRef.current, codeRef.current) } : opts) });
  }
  function applyErrors(messages: string[]): void { setParseErrors(messages); setMetrics((prev) => ({ ...prev, errorCount: messages.length })); }
  function handleParseResult(result: ParseResult | null): void { if (result) applyErrors(result.meta.errors.map((e) => `${e.code}: ${e.message}`)); }
  function handleErrors(errors: OpenUIError[]): void { applyErrors(errors.filter((e) => e.severity !== "warning").map((e) => `${e.code}: ${e.message}`)); }
  useSessionBoot({ registry, userActedRef, selectedMode, toastTimerRef, restoreWorkspace, persistNow, loadInto, notify, setShowHome, setLiveStatus: applyLiveStatus, setModeState });
  const decisionNote = sanitizeDecisionNote(workspaces.find((item) => item.id === activeWorkspaceId)?.note); const activeRun = registry.get(activeWorkspaceId);
  return {
    decisionNote, updateWorkspaceNote, undo, redo, canUndo: undoHistory.canUndo(activeWorkspaceId), canRedo: undoHistory.canRedo(activeWorkspaceId), previousSnapshot: undoHistory.peekPrevious(activeWorkspaceId),
    scenarioId, title, code, isStreaming: activeRun?.phase === "streaming", streamPhase: streamPhaseLabel(activeRun), activePrompt: activeRun?.prompt ?? "", refineSurface, showHome, openNewHome, runScenarioStarter,
    clearToast: () => { discardPendingDelete(); if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current); setToast(null); },
    metrics, parseErrors, patchCount, patchedSymbols, highlightedLines, patchPulseKey,
    history, toast, renderKey, workspaces, activeWorkspaceId, hydratedState, get liveState() { return liveStateRef.current; }, mode, setMode, liveStatus, liveError,
    clearLiveError: () => setLiveError(null), engineLabel: formatEngineLabel(metrics.engine),
    change, runSurface, goBack, handleAction, handleParseResult, handleErrors, selectWorkspace, renameWorkspace, duplicateWorkspace,
    toggleWorkspaceStatus, importOpenUiSnapshot, removeWorkspace, resetSurface, handleStateUpdate, selectLiveModel, ...connection,
    exportActiveWorkspace, flushPendingSave: () => settlePendingSave("flush"),
    stop: () => stopWorkspace(activeIdRef.current), stopWorkspace, relaunchWorkspace, keepWorkspace, registry, runVersion: registry.getVersion(),
    openLocalSurface, commitLocalPatch, forkWithChanges, notify, peerDrafts, refreshFromDisk, acceptNumber, acceptAssignment,
    homeActions: homeCommands({ showHome, current: id => workspacesRef.current.find(w => w.id === id), busy: id => registry.get(id)?.phase === "streaming",
      save: next => persistNow({ ...next, updatedAt:Date.now() },true), revision: revisionRef.current },undoHistory),
    currentWorkspace: (id: string) => workspacesRef.current.find(w => w.id === id),
    restoreCopy: (item: SavedWorkspace) => { userActedRef.current = true; settlePendingSave("flush"); setHistory([]); restoreWorkspace(item, "local-fallback"); persistNow(item); },
    registerContextHooks: (hooks: { reapprove?: (id: string, text: string) => void; getRevision?: (id: string) => number | undefined; onFork?: (id: string, dest: string) => void; onHistory?: (wsId: string, rev: number | undefined) => void; guardExport?: ExportGuard; onRemove?: (wsId: string) => void }) => {
      revisionRef.current = hooks.getRevision; forkRef.current = hooks.onFork; reapprove.current = hooks.reapprove;
      historyListenerRef.current = hooks.onHistory ?? null; exportGuardRef.current = hooks.guardExport ?? null; removeListenerRef.current = hooks.onRemove ?? null;
    },
  };
}
export type { EngineSource };
