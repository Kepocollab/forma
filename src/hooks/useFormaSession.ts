import { useEffect, useRef, useState } from "react";
import type { OpenUIError, ParseResult } from "@openuidev/react-lang";
import { DEFAULT_LIVE_STATUS, LiveStreamError, fetchLiveStatus, streamLiveOpenUi } from "@/engine/liveClient";
import { LOCAL_PROGRAMS, SCENARIO_CATALOG } from "@/engine/scenarios";
import { streamOpenUiPatch, streamOpenUiProgram } from "@/engine/streamClient";
import type { EngineSource, LiveErrorInfo, LiveStatus, StreamMetrics, StreamMode } from "@/engine/types";
import { createCustomWorkspaceId, readLocalWorkspaceMirror, sanitizeStateSnapshot, workspaceIdForScenario, type SavedWorkspace } from "@/engine/workspaceStore";
import { INITIAL_METRICS, dispatchAction, formatEngineLabel, isAbortError, metricsAfterPatch, metricsForRestoredWorkspace, streamMetrics, upsertWorkspaceList, type FormaActionEvent, type RunSurfaceOptions } from "@/hooks/sessionHelpers";
import { useWorkspacePersistence } from "@/hooks/useWorkspacePersistence";

export interface ToastNotice { id: number; message: string; }
export interface HistoryEntry { workspaceId?: string; scenarioId: string; title: string; }

export function useFormaSession() {
  const [scenarioId, setScenarioId] = useState("savings"); const [title, setTitle] = useState("Savings & Runway Simulator");
  const [code, setCode] = useState(""); const [isStreaming, setIsStreaming] = useState(false);
  const [metrics, setMetrics] = useState<StreamMetrics>(INITIAL_METRICS); const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [patchCount, setPatchCount] = useState(0); const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [toast, setToast] = useState<ToastNotice | null>(null); const [renderKey, setRenderKey] = useState(0);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState(""); const [hydratedState, setHydratedState] = useState<Record<string, unknown> | undefined>();
  const [mode, setModeState] = useState<StreamMode>("instant"); const [liveStatus, setLiveStatus] = useState<LiveStatus>(DEFAULT_LIVE_STATUS);
  const [liveError, setLiveError] = useState<LiveErrorInfo | null>(null);
  const { workspaces, workspacesRef, persistNow, scheduleSave, settlePendingSave, replaceList, removePersisted, loadInto } =
    useWorkspacePersistence();
  const abortRef = useRef<AbortController | null>(null); const codeRef = useRef(""); const toastTimerRef = useRef<number | null>(null);
  const liveStateRef = useRef<Record<string, unknown>>({}); const streamingRef = useRef(false); const modeRef = useRef<StreamMode>("instant");
  const userActedRef = useRef(false);
  const activeIdRef = useRef<string>(activeWorkspaceId); activeIdRef.current = activeWorkspaceId; modeRef.current = mode;

  function notify(message: string): void {
    setToast({ id: Date.now(), message });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }
  function setMode(next: StreamMode): void { setModeState(next); if (next === "instant") setLiveError(null); }
  function markStreaming(value: boolean): void { streamingRef.current = value; setIsStreaming(value); }

  function restoreWorkspace(workspace: SavedWorkspace, engine: EngineSource): void {
    abortRef.current?.abort(); abortRef.current = null;
    markStreaming(false); setLiveError(null);
    const state = sanitizeStateSnapshot(workspace.state);
    liveStateRef.current = state; codeRef.current = workspace.code;
    setScenarioId(workspace.scenarioId); setTitle(workspace.title);
    setCode(workspace.code); setPatchCount(workspace.patchCount);
    activeIdRef.current = workspace.id; setActiveWorkspaceId(workspace.id);
    setParseErrors([]); setHydratedState(Object.keys(state).length > 0 ? state : undefined);
    setMetrics(metricsForRestoredWorkspace(workspace.code, engine)); setRenderKey((key) => key + 1);
    if (typeof window !== "undefined") window.scrollTo(0, 0);
  }

  /** Public entry point: any user-triggered run overrides boot reconciliation. */
  async function runSurface(opts: RunSurfaceOptions): Promise<void> {
    userActedRef.current = true;
    return startSurface(opts);
  }

  async function startSurface(opts: RunSurfaceOptions): Promise<void> {
    settlePendingSave("flush");
    const requestedId = opts.scenarioId;
    if (opts.pushHistory && codeRef.current.length > 0) {
      setHistory((prev) => [...prev.slice(-4), { workspaceId: activeWorkspaceId, scenarioId, title }]);
    } else if (!opts.pushHistory) setHistory([]);
    if (modeRef.current === "instant" && !opts.forceFresh && requestedId && !opts.prompt) {
      const saved = workspacesRef.current.find((item) => item.id === workspaceIdForScenario(requestedId) && item.code.length > 0);
      if (saved) { restoreWorkspace(saved, metrics.engine); persistNow({ ...saved, updatedAt: Date.now() }); return; }
    }
    abortRef.current?.abort(); const controller = new AbortController(); abortRef.current = controller;
    const isLive = modeRef.current === "live";
    const initialId = !isLive && requestedId ? workspaceIdForScenario(requestedId) : createCustomWorkspaceId();
    markStreaming(true);

    try {
      if (isLive) {
        const livePrompt = opts.prompt || SCENARIO_CATALOG.find((s) => s.id === opts.scenarioId)?.prompt || "";
        const requestScenario = opts.scenarioId ?? "live";
        let committed = false;
        setLiveError(null);
        const live = await streamLiveOpenUi({
          prompt: livePrompt, currentCode: opts.pushHistory ? codeRef.current : undefined, signal: controller.signal,
          onMeta: (meta) => {
            setScenarioId(requestScenario); setTitle(meta.title);
            setMetrics((prev) => ({ ...prev, engine: meta.engine }));
          },
          onChunk: (fullCode, linesReceived, engine, ttfcMs) => {
            if (!committed) {
              committed = true; activeIdRef.current = initialId;
              setActiveWorkspaceId(initialId); setPatchCount(0);
              setParseErrors([]); setHydratedState(undefined); setRenderKey((key) => key + 1);
            }
            codeRef.current = fullCode; setCode(fullCode);
            setMetrics((prev) => ({ ...prev, ...streamMetrics(fullCode, engine, ttfcMs, linesReceived) }));
          },
        });
        if (controller.signal.aborted) return;
        codeRef.current = live.code; setCode(live.code);
        setScenarioId(requestScenario); setTitle(live.title); setMetrics(live.metrics); activeIdRef.current = initialId; setActiveWorkspaceId(initialId);
        persistNow({ id: initialId, scenarioId: requestScenario, title: live.title, code: live.code, state: {}, patchCount: 0, updatedAt: Date.now() });
        return;
      }
      codeRef.current = ""; liveStateRef.current = {};
      activeIdRef.current = initialId; setActiveWorkspaceId(initialId);
      setCode(""); setPatchCount(0); setParseErrors([]); setHydratedState(undefined);
      setRenderKey((key) => key + 1); if (typeof window !== "undefined") window.scrollTo(0, 0);
      const result = await streamOpenUiProgram({
        scenarioId: opts.scenarioId, prompt: opts.prompt, signal: controller.signal,
        onMeta: (meta) => { setScenarioId(meta.scenarioId); setTitle(meta.title); setMetrics((prev) => ({ ...prev, engine: meta.engine })); },
        onChunk: (fullCode, linesReceived, engine, ttfcMs) => {
          codeRef.current = fullCode; setCode(fullCode);
          setMetrics((prev) => ({ ...prev, ...streamMetrics(fullCode, engine, ttfcMs, linesReceived) }));
        },
      });
      if (controller.signal.aborted) return;
      codeRef.current = result.code; setCode(result.code); setScenarioId(result.scenarioId); setTitle(result.title); setMetrics(result.metrics);
      const resolvedId = !opts.prompt && result.scenarioId in LOCAL_PROGRAMS ? workspaceIdForScenario(result.scenarioId) : initialId;
      activeIdRef.current = resolvedId;
      if (resolvedId !== initialId) setActiveWorkspaceId(resolvedId);
      persistNow({ id: resolvedId, scenarioId: result.scenarioId, title: result.title, code: result.code, state: {}, patchCount: 0, updatedAt: Date.now() });
    } catch (error) {
      if (isLive && error instanceof LiveStreamError) setLiveError(error.info);
      else if (!isAbortError(error)) notify("Stream interrupted — retry to rebuild surface.");
    } finally {
      if (abortRef.current === controller) { abortRef.current = null; markStreaming(false); }
    }
  }

  async function applyPatch(patchId: string, label: string): Promise<void> {
    userActedRef.current = true;
    const currentCode = codeRef.current;
    if (!currentCode) return;
    settlePendingSave("flush"); abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller; markStreaming(true);
    try {
      const patched = await streamOpenUiPatch({ currentCode, patchId, signal: controller.signal });
      if (controller.signal.aborted) return;
      const nextPatchCount = patchCount + 1;
      codeRef.current = patched.mergedCode; setCode(patched.mergedCode); setPatchCount(nextPatchCount);
      setMetrics((prev) => metricsAfterPatch(prev, patched.mergedCode, patched.engine, patched.durationMs));
      notify(`Patched live · ${label} (${patched.durationMs} ms)`);
      const currentId = activeIdRef.current || workspaceIdForScenario(scenarioId);
      const base = workspacesRef.current.find((item) => item.id === currentId);
      persistNow({ id: base?.id ?? currentId, scenarioId: base?.scenarioId ?? scenarioId, title: base?.title ?? title,
        code: patched.mergedCode, state: liveStateRef.current, patchCount: nextPatchCount, updatedAt: Date.now() });
    } catch (error) {
      if (!isAbortError(error)) notify("Could not apply live patch.");
    } finally {
      if (abortRef.current === controller) { abortRef.current = null; markStreaming(false); }
    }
  }

  function handleStateUpdate(snapshot: Record<string, unknown>): void {
    if (streamingRef.current || codeRef.current.length === 0) return;
    userActedRef.current = true;
    const state = sanitizeStateSnapshot(snapshot);
    liveStateRef.current = state;
    const base = workspacesRef.current.find((item) => item.id === activeIdRef.current);
    if (!base) return;
    const next: SavedWorkspace = { ...base, code: codeRef.current, state, updatedAt: Date.now() };
    workspacesRef.current = upsertWorkspaceList(workspacesRef.current, next);
    scheduleSave(next);
    // Only the first non-empty state needs an immediate commit (lights the dot);
    // the debounced save mirrors every later slider tick into React once.
    if (Object.keys(base.state).length === 0 && Object.keys(state).length > 0) {
      replaceList(workspacesRef.current);
    }
  }

  function selectWorkspace(id: string): void {
    userActedRef.current = true;
    if (id === activeIdRef.current && !streamingRef.current && codeRef.current.length > 0) return;
    const saved = workspacesRef.current.find((item) => item.id === id);
    if (!saved) return;
    settlePendingSave("flush"); setHistory([]); restoreWorkspace(saved, metrics.engine);
    persistNow({ ...saved, updatedAt: Date.now() });
  }
  function removeWorkspace(id: string): void {
    userActedRef.current = true;
    const removingActive = id === activeIdRef.current;
    if (removingActive) settlePendingSave("cancel");
    const remaining = removePersisted(id);
    if (!removingActive) return;
    setHistory([]);
    const next = remaining[0];
    if (next) restoreWorkspace(next, metrics.engine);
    else void runSurface({ scenarioId: "savings", pushHistory: false, forceFresh: true });
  }
  function resetSurface(): void {
    userActedRef.current = true;
    settlePendingSave("cancel"); removePersisted(activeIdRef.current);
    void runSurface({ scenarioId, pushHistory: false, forceFresh: true });
  }
  function goBack(): void {
    const previous = history[history.length - 1];
    if (!previous) return;
    userActedRef.current = true;
    const saved = workspacesRef.current.find((item) => item.id === previous.workspaceId && item.code.length > 0);
    settlePendingSave("flush"); setHistory((prev) => prev.slice(0, -1));
    if (saved) restoreWorkspace(saved, metrics.engine);
    else void runSurface({ scenarioId: previous.scenarioId, pushHistory: false });
  }

  function handleAction(event: FormaActionEvent): void { dispatchAction(event, { applyPatch, runSurface, notify }); }
  function applyErrors(messages: string[]): void {
    setParseErrors(messages); setMetrics((prev) => ({ ...prev, errorCount: messages.length }));
  }
  function handleParseResult(result: ParseResult | null): void {
    if (result) applyErrors(result.meta.errors.map((e) => `${e.code}: ${e.message}`));
  }
  function handleErrors(errors: OpenUIError[]): void {
    applyErrors(errors.filter((e) => e.severity !== "warning").map((e) => `${e.code}: ${e.message}`));
  }

  useEffect(() => {
    const controller = new AbortController();
    void fetchLiveStatus(controller.signal).then((status) => { if (!controller.signal.aborted) setLiveStatus(status); });
    const localFirst = readLocalWorkspaceMirror()[0];
    const restoredLocal = localFirst !== undefined && localFirst.code.length > 0;
    if (restoredLocal) restoreWorkspace(localFirst, "local-fallback");
    else void startSurface({ scenarioId: "savings", pushHistory: false, forceFresh: true });
    void loadInto(controller.signal, { merge: true }).then((loaded) => {
      if (controller.signal.aborted) return;
      const rustHead = loaded.workspaces[0];
      if (restoredLocal && localFirst) {
        if (loaded.source !== "rust-sse") return;
        const rustNewer = rustHead !== undefined && rustHead.code.length > 0
          && (rustHead.id !== localFirst.id || rustHead.updatedAt > localFirst.updatedAt);
        if (rustNewer && !userActedRef.current) {
          restoreWorkspace(rustHead, "rust-sse");
          return;
        }
        setMetrics((prev) => (prev.engine === "local-fallback" ? { ...prev, engine: "rust-sse" } : prev));
        return;
      }
      if (userActedRef.current) return;
      if (loaded.source === "rust-sse" && rustHead && rustHead.code.length > 0) {
        replaceList(loaded.workspaces);
        restoreWorkspace(rustHead, "rust-sse");
      }
    });
    return () => {
      controller.abort(); abortRef.current?.abort();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return {
    scenarioId, title, code, isStreaming, metrics, parseErrors, patchCount,
    history, toast, renderKey, workspaces, activeWorkspaceId, hydratedState,
    mode, setMode, liveStatus, liveError, clearLiveError: () => setLiveError(null),
    engineLabel: formatEngineLabel(metrics.engine),
    runSurface, goBack, handleAction, handleParseResult, handleErrors,
    selectWorkspace, removeWorkspace, resetSurface, handleStateUpdate,
    stop: () => { abortRef.current?.abort(); abortRef.current = null; streamingRef.current = false; setIsStreaming(false); },
  };
}

export type { EngineSource };
