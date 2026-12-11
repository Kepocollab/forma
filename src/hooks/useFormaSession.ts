import { useEffect, useRef, useState } from "react";
import type { OpenUIError, ParseResult } from "@openuidev/react-lang";
import { LOCAL_PROGRAMS } from "@/engine/scenarios";
import { streamOpenUiPatch, streamOpenUiProgram } from "@/engine/streamClient";
import type { EngineSource, StreamMetrics } from "@/engine/types";
import { createCustomWorkspaceId, deleteWorkspace, loadWorkspaces, sanitizeStateSnapshot,
  saveWorkspace, workspaceIdForScenario, type SavedWorkspace } from "@/engine/workspaceStore";
import { INITIAL_METRICS, dispatchAction, isAbortError, metricsAfterPatch,
  metricsForRestoredWorkspace, streamMetrics, upsertWorkspaceList,
  type FormaActionEvent, type RunSurfaceOptions } from "@/hooks/sessionHelpers";

export interface ToastNotice { id: number; message: string; }
export interface HistoryEntry { workspaceId?: string; scenarioId: string; title: string; }

export function useFormaSession() {
  const [scenarioId, setScenarioId] = useState("savings");
  const [title, setTitle] = useState("Savings & Runway Simulator");
  const [code, setCode] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [metrics, setMetrics] = useState<StreamMetrics>(INITIAL_METRICS);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [patchCount, setPatchCount] = useState(0);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [renderKey, setRenderKey] = useState(0);
  const [workspaces, setWorkspaces] = useState<SavedWorkspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState("");
  const [hydratedState, setHydratedState] = useState<Record<string, unknown> | undefined>();

  const abortRef = useRef<AbortController | null>(null);
  const codeRef = useRef("");
  const toastTimerRef = useRef<number | null>(null);
  const liveStateRef = useRef<Record<string, unknown>>({});
  const pendingSaveRef = useRef<{ workspace: SavedWorkspace; timer: number } | null>(null);
  const streamingRef = useRef(false);
  const workspacesRef = useRef<SavedWorkspace[]>(workspaces);
  const activeIdRef = useRef<string>(activeWorkspaceId);
  workspacesRef.current = workspaces;
  activeIdRef.current = activeWorkspaceId;

  function notify(message: string): void {
    setToast({ id: Date.now(), message });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }
  function settlePendingSave(mode: "flush" | "cancel", keepalive = false): void {
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    if (mode === "flush") void saveWorkspace(pending.workspace, { keepalive });
  }
  function scheduleSave(workspace: SavedWorkspace): void {
    if (pendingSaveRef.current) window.clearTimeout(pendingSaveRef.current.timer);
    const timer = window.setTimeout(() => {
      const pending = pendingSaveRef.current;
      pendingSaveRef.current = null;
      if (pending) void saveWorkspace(pending.workspace);
    }, 220);
    pendingSaveRef.current = { workspace, timer };
  }
  function persistNow(workspace: SavedWorkspace): void {
    const nextList = upsertWorkspaceList(workspacesRef.current, workspace);
    workspacesRef.current = nextList;
    setWorkspaces(nextList);
    void saveWorkspace(workspace);
  }
  function markStreaming(value: boolean): void {
    streamingRef.current = value;
    setIsStreaming(value);
  }

  function restoreWorkspace(workspace: SavedWorkspace, engine: EngineSource): void {
    abortRef.current?.abort();
    abortRef.current = null;
    markStreaming(false);
    const state = sanitizeStateSnapshot(workspace.state);
    liveStateRef.current = state;
    codeRef.current = workspace.code;
    setScenarioId(workspace.scenarioId); setTitle(workspace.title);
    setCode(workspace.code); setPatchCount(workspace.patchCount);
    activeIdRef.current = workspace.id;
    setParseErrors([]); setActiveWorkspaceId(workspace.id);
    setHydratedState(Object.keys(state).length > 0 ? state : undefined);
    setMetrics(metricsForRestoredWorkspace(workspace.code, engine)); setRenderKey((key) => key + 1);
    if (typeof window !== "undefined") window.scrollTo(0, 0);
  }

  async function runSurface(opts: RunSurfaceOptions): Promise<void> {
    settlePendingSave("flush");
    const requestedId = opts.scenarioId;
    if (opts.pushHistory && codeRef.current.length > 0) {
      setHistory((prev) => [...prev.slice(-4), { workspaceId: activeWorkspaceId, scenarioId, title }]);
    } else if (!opts.pushHistory) setHistory([]);
    if (!opts.forceFresh && requestedId && !opts.prompt) {
      const saved = workspacesRef.current.find(
        (item) => item.id === workspaceIdForScenario(requestedId) && item.code.length > 0,
      );
      if (saved) {
        restoreWorkspace(saved, metrics.engine);
        persistNow({ ...saved, updatedAt: Date.now() });
        return;
      }
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const initialId = requestedId ? workspaceIdForScenario(requestedId) : createCustomWorkspaceId();
    codeRef.current = ""; liveStateRef.current = {};
    activeIdRef.current = initialId;
    setActiveWorkspaceId(initialId); setCode(""); setPatchCount(0);
    setParseErrors([]); setHydratedState(undefined);
    markStreaming(true); setRenderKey((key) => key + 1);
    if (typeof window !== "undefined") window.scrollTo(0, 0);

    try {
      const result = await streamOpenUiProgram({
        scenarioId: opts.scenarioId, prompt: opts.prompt, signal: controller.signal,
        onMeta: (meta) => {
          setScenarioId(meta.scenarioId); setTitle(meta.title);
          setMetrics((prev) => ({ ...prev, engine: meta.engine }));
        },
        onChunk: (fullCode, linesReceived, engine, ttfcMs) => {
          codeRef.current = fullCode;
          setCode(fullCode);
          setMetrics((prev) => ({ ...prev, ...streamMetrics(fullCode, engine, ttfcMs, linesReceived) }));
        },
      });
      if (controller.signal.aborted) return;
      codeRef.current = result.code; setCode(result.code);
      setScenarioId(result.scenarioId); setTitle(result.title); setMetrics(result.metrics);
      const resolvedId = !opts.prompt && result.scenarioId in LOCAL_PROGRAMS
        ? workspaceIdForScenario(result.scenarioId) : initialId;
      activeIdRef.current = resolvedId;
      if (resolvedId !== initialId) setActiveWorkspaceId(resolvedId);
      persistNow({
        id: resolvedId, scenarioId: result.scenarioId, title: result.title,
        code: result.code, state: {}, patchCount: 0, updatedAt: Date.now(),
      });
    } catch (error) {
      if (!isAbortError(error)) notify("Stream interrupted — retry to rebuild surface.");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        markStreaming(false);
      }
    }
  }

  async function applyPatch(patchId: string, label: string): Promise<void> {
    const currentCode = codeRef.current;
    if (!currentCode) return;
    settlePendingSave("flush");
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    markStreaming(true);
    try {
      const patched = await streamOpenUiPatch({ currentCode, patchId, signal: controller.signal });
      if (controller.signal.aborted) return;
      const nextPatchCount = patchCount + 1;
      codeRef.current = patched.mergedCode; setCode(patched.mergedCode);
      setPatchCount(nextPatchCount);
      setMetrics((prev) => metricsAfterPatch(prev, patched.mergedCode, patched.engine, patched.durationMs));
      notify(`Patched live · ${label} (${patched.durationMs} ms)`);
      const currentId = activeIdRef.current || workspaceIdForScenario(scenarioId);
      const base = workspacesRef.current.find((item) => item.id === currentId);
      persistNow({
        id: base?.id ?? currentId,
        scenarioId: base?.scenarioId ?? scenarioId,
        title: base?.title ?? title,
        code: patched.mergedCode,
        state: liveStateRef.current,
        patchCount: nextPatchCount,
        updatedAt: Date.now(),
      });
    } catch (error) {
      if (!isAbortError(error)) notify("Could not apply live patch.");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        markStreaming(false);
      }
    }
  }

  function handleStateUpdate(snapshot: Record<string, unknown>): void {
    if (streamingRef.current || codeRef.current.length === 0) return;
    const state = sanitizeStateSnapshot(snapshot);
    liveStateRef.current = state;
    const base = workspacesRef.current.find((item) => item.id === activeIdRef.current);
    if (!base) return;
    const next: SavedWorkspace = { ...base, code: codeRef.current, state, updatedAt: Date.now() };
    const nextList = upsertWorkspaceList(workspacesRef.current, next);
    workspacesRef.current = nextList;
    setWorkspaces(nextList);
    scheduleSave(next);
  }

  function selectWorkspace(id: string): void {
    const saved = workspacesRef.current.find((item) => item.id === id);
    if (!saved) return;
    settlePendingSave("flush"); setHistory([]);
    restoreWorkspace(saved, metrics.engine);
    persistNow({ ...saved, updatedAt: Date.now() });
  }
  function removeWorkspace(id: string): void {
    const removingActive = id === activeIdRef.current;
    if (removingActive) settlePendingSave("cancel");
    void deleteWorkspace(id);
    const remaining = workspacesRef.current.filter((item) => item.id !== id);
    workspacesRef.current = remaining;
    setWorkspaces(remaining);
    if (!removingActive) return;
    const next = remaining[0];
    if (next) restoreWorkspace(next, metrics.engine);
    else void runSurface({ scenarioId: "savings", pushHistory: false, forceFresh: true });
  }
  function resetSurface(): void {
    const currentId = activeIdRef.current;
    settlePendingSave("cancel"); void deleteWorkspace(currentId);
    const remaining = workspacesRef.current.filter((item) => item.id !== currentId);
    workspacesRef.current = remaining;
    setWorkspaces(remaining);
    void runSurface({ scenarioId, pushHistory: false, forceFresh: true });
  }
  function goBack(): void {
    const previous = history[history.length - 1];
    if (!previous) return;
    const saved = workspacesRef.current.find((item) => item.id === previous.workspaceId && item.code.length > 0);
    settlePendingSave("flush");
    setHistory((prev) => prev.slice(0, -1));
    if (saved) restoreWorkspace(saved, metrics.engine);
    else void runSurface({ scenarioId: previous.scenarioId, pushHistory: false });
  }

  function handleAction(event: FormaActionEvent): void {
    dispatchAction(event, { applyPatch, runSurface, notify });
  }

  function applyErrors(messages: string[]): void {
    setParseErrors(messages);
    setMetrics((prev) => ({ ...prev, errorCount: messages.length }));
  }
  function handleParseResult(result: ParseResult | null): void {
    if (result) applyErrors(result.meta.errors.map((e) => `${e.code}: ${e.message}`));
  }
  function handleErrors(errors: OpenUIError[]): void {
    applyErrors(errors.filter((e) => e.severity !== "warning").map((e) => `${e.code}: ${e.message}`));
  }

  useEffect(() => {
    const controller = new AbortController();
    const onPageHide = (): void => settlePendingSave("flush", true);
    window.addEventListener("pagehide", onPageHide);
    void loadWorkspaces(controller.signal).then((loaded) => {
      if (controller.signal.aborted) return;
      workspacesRef.current = loaded.workspaces;
      setWorkspaces(loaded.workspaces);
      const first = loaded.workspaces[0];
      if (first && first.code.length > 0) restoreWorkspace(first, loaded.source);
      else void runSurface({ scenarioId: "savings", pushHistory: false, forceFresh: true });
    });
    return () => {
      controller.abort(); window.removeEventListener("pagehide", onPageHide);
      abortRef.current?.abort(); if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      settlePendingSave("cancel");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return {
    scenarioId, title, code, isStreaming, metrics, parseErrors, patchCount,
    history, toast, renderKey, workspaces, activeWorkspaceId, hydratedState,
    engineLabel: metrics.engine === "rust-sse" ? "Rust SSE" : "Instant OpenUI",
    runSurface, goBack, handleAction, handleParseResult, handleErrors,
    selectWorkspace, removeWorkspace, resetSurface, handleStateUpdate,
    stop: () => { abortRef.current?.abort(); abortRef.current = null; streamingRef.current = false; setIsStreaming(false); },
  };
}

export type { EngineSource };
