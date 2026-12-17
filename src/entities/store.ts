import { useCallback, useEffect, useRef, useState } from "react";
import { backendProbeKnownUnavailable, fetchWithTimeout, markBackendProbe } from "@/engine/transport";
import { isServerWorkspacesDisabledForSession } from "@/engine/workspaceStore";
import { createInitialEntityGraph, sanitizeEntityGraph } from "./defaults";
import { dispatchEntityAction } from "./dispatcher";
import { toRustActions } from "./rustBridge";
import type { DispatchResult, EntityAction, EntityGraph } from "./types";

const KEY_PREFIX = "forma:entities:v1:";
const MAX_UNDO = 40;
const PROBE_TIMEOUT_MS = 900;

let serverEntitiesDisabledForSession = false;
export function resetServerEntitiesProbe(): void { serverEntitiesDisabledForSession = false; }
const entitiesBlocked = (): boolean =>
  serverEntitiesDisabledForSession || isServerWorkspacesDisabledForSession() || backendProbeKnownUnavailable();
const isMissing = (status: number): boolean => status === 404 || status === 405 || status === 501;
const safeWsId = (id: string): string =>
  (/^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64) || "default");
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const hasPages = (raw: unknown): boolean => {
  if (!isObj(raw) || !isObj(raw.entities)) return false;
  const pages = raw.entities.notebook_pages ?? raw.entities.notebookPages;
  return Array.isArray(pages) && pages.length > 0;
};

export function loadLocalEntityGraph(workspaceId: string): { graph: EntityGraph; found: boolean } {
  try {
    if (typeof localStorage === "undefined") return { graph: createInitialEntityGraph(), found: false };
    const raw = localStorage.getItem(`${KEY_PREFIX}${workspaceId}`);
    const clean = raw ? sanitizeEntityGraph(JSON.parse(raw)) : null;
    return clean ? { graph: clean, found: true } : { graph: createInitialEntityGraph(), found: false };
  } catch {
    return { graph: createInitialEntityGraph(), found: false };
  }
}

export function saveLocalEntityGraph(workspaceId: string, graph: EntityGraph): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(`${KEY_PREFIX}${workspaceId}`, JSON.stringify(graph));
    return true;
  } catch {
    return false;
  }
}

const hasUserContent = (g: EntityGraph): boolean =>
  g.tasks.length > 0 || g.timeBlocks.length > 0 || g.notes.length > 0 ||
  g.savedSheets.length > 0 || g.looseSheets.length > 0 || g.notebookPages.some((p) => p.items.length > 0);

interface HistoryState { past: EntityGraph[]; present: EntityGraph; future: EntityGraph[]; }

export interface EntityWorkspaceHandle {
  graph: EntityGraph;
  dispatch: (action: EntityAction) => DispatchResult;
  dispatchBatch: (actions: readonly EntityAction[]) => DispatchResult;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  lastConflicts: string[];
  lastWarnings: string[];
  lastSummary: string;
  syncedWithRust: boolean;
}

async function postEntityApi(path: string, body: Record<string, unknown>): Promise<{ ok: boolean; payload?: unknown }> {
  if (typeof fetch !== "function" || entitiesBlocked()) return { ok: false };
  try {
    const res = await fetchWithTimeout(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, new AbortController().signal, PROBE_TIMEOUT_MS);
    if (!res.ok) { if (isMissing(res.status)) serverEntitiesDisabledForSession = true; else markBackendProbe(false); return { ok: false }; }
    markBackendProbe(true);
    try { return { ok: true, payload: await res.json() }; } catch { return { ok: true }; }
  } catch { markBackendProbe(false); return { ok: false }; }
}

async function syncActionsToRust(workspaceId: string, actions: readonly EntityAction[], graphBefore: EntityGraph, seedDefaultPage: boolean): Promise<{ ok: boolean; seededPage: boolean }> {
  const mapped = toRustActions(actions, graphBefore);
  const needsPage = seedDefaultPage && mapped.some((a) => a.page_id === "page-1" || a.target_page_id === "page-1" || a.source_page_id === "page-1");
  if (needsPage) mapped.unshift({ type: "create_notebook_page", id: "page-1", title: "Page 1", items: [] });
  if (!mapped.length) return { ok: !entitiesBlocked(), seededPage: false };
  const res = await postEntityApi("/api/entities/action", { workspaceId: safeWsId(workspaceId), actions: mapped });
  const raw = isObj(res.payload) && "graph" in res.payload ? res.payload.graph : undefined;
  return { ok: res.ok, seededPage: res.ok && (needsPage || hasPages(raw)) };
}

export function useEntityWorkspace(workspaceId: string): EntityWorkspaceHandle {
  const [history, setHistory] = useState<HistoryState>(() => ({ past: [], present: loadLocalEntityGraph(workspaceId).graph, future: [] }));
  const historyRef = useRef<HistoryState>(history);
  const epochRef = useRef(0);
  const wsRef = useRef(workspaceId);
  const [lastConflicts, setLastConflicts] = useState<string[]>([]);
  const [lastWarnings, setLastWarnings] = useState<string[]>([]);
  const [lastSummary, setLastSummary] = useState("");
  const [syncedWithRust, setSyncedWithRust] = useState(false);
  const syncedRef = useRef(false);
  const rustEmptyPagesRef = useRef(false);
  const markSynced = useCallback((ok: boolean) => { syncedRef.current = ok; setSyncedWithRust(ok); }, []);

  if (wsRef.current !== workspaceId) {
    wsRef.current = workspaceId; epochRef.current += 1;
    const next: HistoryState = { past: [], present: loadLocalEntityGraph(workspaceId).graph, future: [] };
    historyRef.current = next; syncedRef.current = false; rustEmptyPagesRef.current = false;
    setHistory(next); setSyncedWithRust(false); setLastConflicts([]); setLastWarnings([]); setLastSummary("");
  }

  useEffect(() => {
    let active = true;
    const bootEpoch = epochRef.current;
    const { found: hadLocal } = loadLocalEntityGraph(workspaceId);
    if (typeof fetch !== "function" || entitiesBlocked()) { markSynced(false); return; }
    const ctrl = new AbortController();
    fetchWithTimeout(`/api/entities?workspace=${encodeURIComponent(safeWsId(workspaceId))}`, { method: "GET", headers: { Accept: "application/json" } }, ctrl.signal, PROBE_TIMEOUT_MS)
      .then(async (res) => {
        if (!res.ok) {
          if (isMissing(res.status)) serverEntitiesDisabledForSession = true;
          else markBackendProbe(false);
          if (active) markSynced(false);
          return;
        }
        markBackendProbe(true);
        const payload: unknown = await res.json();
        if (!active || epochRef.current !== bootEpoch) return;
        const raw = isObj(payload) && "graph" in payload ? payload.graph : payload;
        rustEmptyPagesRef.current = !hasPages(raw);
        const remote = sanitizeEntityGraph(raw);
        if (remote && (!hadLocal || (!hasUserContent(historyRef.current.present) && hasUserContent(remote)))) {
          const next: HistoryState = { past: [], present: remote, future: [] };
          historyRef.current = next;
          setHistory(next);
          saveLocalEntityGraph(workspaceId, remote);
        }
        markSynced(true);
      })
      .catch(() => { markBackendProbe(false); if (active) markSynced(false); });
    return () => { active = false; ctrl.abort(); };
  }, [markSynced, workspaceId]);

  const dispatchBatch = useCallback((actions: readonly EntityAction[]): DispatchResult => {
    const start = historyRef.current.present;
    let current = start;
    const conflicts: string[] = [];
    const warnings: string[] = [];
    let summary = "";
    let anyApplied = false;
    for (const action of actions) {
      const res = dispatchEntityAction(current, action);
      conflicts.push(...res.conflicts);
      warnings.push(...res.warnings);
      if (res.applied) { anyApplied = true; current = res.graph; summary = res.summary; }
      else if (!summary) summary = res.summary;
    }
    const uniqueConflicts = [...new Set(conflicts)];
    setLastConflicts(uniqueConflicts);
    setLastWarnings([...new Set(warnings)]);
    setLastSummary(summary);
    if (anyApplied && current !== start) {
      epochRef.current += 1;
      const next: HistoryState = { past: [...historyRef.current.past, start].slice(-MAX_UNDO), present: current, future: [] };
      historyRef.current = next;
      setHistory(next);
      saveLocalEntityGraph(workspaceId, current);
      void syncActionsToRust(workspaceId, actions, start, rustEmptyPagesRef.current).then(({ ok, seededPage }) => {
        if (wsRef.current !== workspaceId) return;
        if (seededPage) rustEmptyPagesRef.current = false;
        markSynced(ok);
      });
    }
    return { graph: current, conflicts: uniqueConflicts, warnings, summary, applied: anyApplied };
  }, [markSynced, workspaceId]);

  const dispatch = useCallback((action: EntityAction): DispatchResult => dispatchBatch([action]), [dispatchBatch]);

  const stepHistory = useCallback((kind: "undo" | "redo") => {
    const h = historyRef.current;
    const target = kind === "undo" ? h.past[h.past.length - 1] : h.future[0];
    if (!target) return;
    epochRef.current += 1;
    const next: HistoryState = kind === "undo"
      ? { past: h.past.slice(0, -1), present: target, future: [h.present, ...h.future].slice(0, MAX_UNDO) }
      : { past: [...h.past, h.present].slice(-MAX_UNDO), present: target, future: h.future.slice(1) };
    historyRef.current = next;
    setHistory(next);
    setLastConflicts([]); setLastWarnings([]); setLastSummary(kind === "undo" ? "Undone" : "Redone");
    saveLocalEntityGraph(workspaceId, target);
    if (syncedRef.current) {
      void postEntityApi(`/api/entities/${kind}`, { workspaceId: safeWsId(workspaceId) }).then((r) => {
        if (wsRef.current === workspaceId) markSynced(r.ok);
      });
    }
  }, [markSynced, workspaceId]);

  const undo = useCallback(() => stepHistory("undo"), [stepHistory]);
  const redo = useCallback(() => stepHistory("redo"), [stepHistory]);

  return { graph: history.present, dispatch, dispatchBatch, undo, redo, canUndo: history.past.length > 0, canRedo: history.future.length > 0, lastConflicts, lastWarnings, lastSummary, syncedWithRust };
}
