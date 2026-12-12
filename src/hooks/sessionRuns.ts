import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { LiveStreamError } from "@/engine/liveClient";
import { LOCAL_PATCHES } from "@/engine/scenarios";
import { diffOpenUiStatements } from "@/engine/statementDiff";
import { streamOpenUiPatch, type StreamedPatch } from "@/engine/streamClient";
import { hasRenderableSurface } from "@/engine/transport";
import type { EngineSource, LiveErrorInfo, StreamMetrics, StreamMode } from "@/engine/types";
import { createCustomWorkspaceId, isPrivateWorkspace, sanitizeStateSnapshot, workspaceIdForScenario, type SavedWorkspace } from "@/engine/workspaceStore";
import { storyboardProgress } from "@/plan/storyboard";
import { isAbortError, metricsAfterPatch, surfaceHeaderTitle, type RunSurfaceOptions } from "@/hooks/sessionHelpers";
import { executeInstantSurface, executeLiveSurface } from "@/hooks/sessionStream";
import type { RunRegistry, WorkspaceRun } from "@/hooks/runRegistry";
import type { HistorySnapshot } from "@/hooks/useWorkspaceHistory";

/** Everything the run actions may read or show; visible setters only fire for the active workspace. */
export interface RunContext {
  registry: RunRegistry;
  activeId: MutableRefObject<string>;
  code: MutableRefObject<string>;
  liveState: MutableRefObject<Record<string, unknown>>;
  patchCount: MutableRefObject<number>;
  mode: MutableRefObject<StreamMode>;
  renamed: MutableRefObject<Set<string>>;
  workspaces: MutableRefObject<SavedWorkspace[]>;
  persistNow: (workspace: SavedWorkspace) => void;
  stage: (workspace: SavedWorkspace) => void;
  flushSaves: () => void;
  recordUndo: (workspaceId: string, snapshot: HistorySnapshot) => void;
  clearUndo: (workspaceId: string) => void;
  notify: (message: string, undoable?: boolean) => void;
  reapprove?: (id: string, text: string) => void;
  show: (workspace: SavedWorkspace, engine?: EngineSource) => void;
  setCode: (code: string) => void;
  setTitle: (title: string) => void;
  setScenarioId: (id: string) => void;
  setMetrics: Dispatch<SetStateAction<StreamMetrics>>;
  setPatchCount: (count: number) => void;
  setLiveError: (info: LiveErrorInfo | null) => void;
  setHydrated: (state: Record<string, unknown> | undefined) => void;
  bumpRender: () => void;
  highlight: (symbols: readonly string[], lines: readonly number[]) => void;
}

const record = (ctx: RunContext, id: string) => ctx.workspaces.current.find((item) => item.id === id);
const isActive = (ctx: RunContext, id: string) => ctx.activeId.current === id;

function withoutRun(workspace: SavedWorkspace): SavedWorkspace {
  const next = { ...workspace };
  delete next.run;
  return next;
}

/** Drops a trailing statement cut mid-stream (unbalanced or not an assignment) so a stopped or failed run keeps a valid program. */
export function trimIncompleteTail(code: string): string {
  const lines = code.split("\n");
  while (lines.length > 0) {
    const last = (lines[lines.length - 1] ?? "").trim();
    const quotes = (last.replace(/\\./g, "").match(/"/g) ?? []).length;
    const balanced = (last.match(/\(/g) ?? []).length === (last.match(/\)/g) ?? []).length && (last.match(/\[/g) ?? []).length === (last.match(/\]/g) ?? []).length;
    if (last.length > 0 && /^[$A-Za-z_][\w]*\s*=\s*\S/.test(last) && balanced && quotes % 2 === 0) break;
    lines.pop();
  }
  return lines.join("\n");
}

/** Short tab title shown from the very first frame of a generation. */
export function pendingTitle(prompt: string): string {
  const clean = prompt.replace(/\s+/g, " ").trim();
  if (clean.length === 0) return "New workspace";
  return clean.length <= 28 ? clean : `${clean.slice(0, 27)}…`;
}

export function createRunActions(ctx: RunContext) {
  /** Creates (or relaunches) a surface in its own workspace; the tab exists from the send. */
  async function startSurface(opts: RunSurfaceOptions): Promise<void> {
    ctx.flushSaves();
    const isLive = ctx.mode.current === "live" && opts.instantStarter !== true;
    const requested = opts.scenarioId;
    const inherited = opts.inheritedState && Object.keys(opts.inheritedState).length > 0 ? sanitizeStateSnapshot(opts.inheritedState) : undefined;
    const chained = Boolean(requested && opts.pushHistory);
    const wsId = opts.workspaceId ?? (!isLive && requested && (!opts.prompt || chained) ? workspaceIdForScenario(requested) : createCustomWorkspaceId());
    const prompt = opts.prompt ?? "";
    const previous = record(ctx, wsId);
    const owner = record(ctx, ctx.activeId.current);
    const currentCode = opts.localOnly || owner && isPrivateWorkspace(owner) ? "" : ctx.code.current;
    const run = ctx.registry.start(wsId, "create", prompt);
    run.viaAi = isLive;
    const placeholder: SavedWorkspace = {
      id: wsId, scenarioId: requested ?? previous?.scenarioId ?? "custom", title: previous?.title ?? pendingTitle(prompt), code: "",
      state: inherited ?? {}, patchCount: 0, updatedAt: Date.now(), status: previous?.status ?? "exploring",
      ...(previous?.note ? { note: previous.note } : {}), ...(opts.localOnly || previous?.localOnly ? { localOnly: true, title: previous?.title ?? "Forma" }
        : prompt ? { prompt, run: { prompt, kind: "create" as const, startedAt: run.startedAt, viaAi: isLive } } : {}),
    };
    ctx.persistNow(placeholder);
    ctx.clearUndo(wsId);
    ctx.show(placeholder);
    ctx.setMetrics((prev) => ({ ...prev, linesReceived: 0 }));
    const callbacks = {
      signal: run.signal, initialId: wsId, currentCode, inherited,
      onFirstLiveCommit: () => undefined,
      onMeta: (nextScenario: string, nextTitle: string, engine: EngineSource) => {
        const base = record(ctx, wsId);
        if (!ctx.registry.isLive(run) || !base) return;
        const title = ctx.renamed.current.has(wsId) ? base.title : nextTitle;
        ctx.stage({ ...base, scenarioId: nextScenario, title });
        if (!isActive(ctx, wsId)) return;
        ctx.setScenarioId(nextScenario); ctx.setTitle(title); ctx.setMetrics((prev) => ({ ...prev, engine }));
      },
      onChunk: (fullCode: string, patch: Partial<StreamMetrics>) => {
        const base = record(ctx, wsId);
        const settled = trimIncompleteTail(fullCode);
        if (!base || !ctx.registry.update(run, { code: fullCode, lastRenderable: hasRenderableSurface(settled) ? settled : run.lastRenderable, progress: storyboardProgress(fullCode) })) return;
        ctx.stage({ ...base, code: fullCode, updatedAt: Date.now() });
        if (!isActive(ctx, wsId)) return;
        ctx.code.current = fullCode; ctx.setCode(fullCode); ctx.setMetrics((prev) => ({ ...prev, ...patch }));
      },
      onComplete: (workspace: SavedWorkspace, finalMetrics: StreamMetrics) => {
        const base = record(ctx, wsId);
        if (!base || !ctx.registry.isLive(run)) return;
        const title = ctx.renamed.current.has(wsId) ? base.title : workspace.title;
        const done = withoutRun({ ...base, scenarioId: workspace.scenarioId, title, code: workspace.code, updatedAt: Date.now() });
        ctx.persistNow(done);
        ctx.registry.finish(run, "done");
        if (!isActive(ctx, wsId)) return;
        ctx.code.current = done.code; ctx.setCode(done.code); ctx.setScenarioId(done.scenarioId); ctx.setTitle(title); ctx.setMetrics(finalMetrics);
      },
    };
    try {
      if (isLive) { ctx.setLiveError(null); await executeLiveSurface(opts, callbacks); }
      else await executeInstantSurface(opts, callbacks);
    } catch (error) {
      if (!ctx.registry.isCurrent(run) || isAbortError(error) || run.signal.aborted) return;
      const message = error instanceof Error ? error.message : "Stream interrupted";
      ctx.registry.finish(run, "error", message);
      const base = record(ctx, wsId);
      if (base) ctx.persistNow(withoutRun({ ...base, code: run.lastRenderable || base.code }));
      if (!isActive(ctx, wsId)) return;
      if (isLive && error instanceof LiveStreamError) ctx.setLiveError(error.info);
      else ctx.notify("Stream interrupted — retry to rebuild surface.");
    } finally {
      if (ctx.registry.isCurrent(run) && run.phase === "streaming" && !run.signal.aborted) ctx.registry.finish(run, "done");
    }
  }

  /** Applies a patch to its own workspace, whichever workspace is visible when it lands. */
  function commitPatch(wsId: string, patched: StreamedPatch, label: string): void {
    const base = record(ctx, wsId);
    if (!base || ctx.registry.isDeleted(wsId)) return;
    const active = isActive(ctx, wsId);
    const beforeCode = active ? ctx.code.current : base.code;
    const beforeState = active ? ctx.liveState.current : base.state;
    const beforeCount = active ? ctx.patchCount.current : base.patchCount;
    const headerAfter = surfaceHeaderTitle(patched.mergedCode);
    const synced = headerAfter !== null && headerAfter !== surfaceHeaderTitle(beforeCode) && !ctx.renamed.current.has(wsId) ? headerAfter : null;
    ctx.recordUndo(wsId, { code: beforeCode, state: beforeState, patchCount: beforeCount });
    const state = patched.stateChanges ? sanitizeStateSnapshot({ ...beforeState, ...patched.stateChanges }) : beforeState;
    const patchCount = beforeCount + 1;
    ctx.persistNow(withoutRun({ ...base, title: synced ?? base.title, code: patched.mergedCode, state, patchCount, updatedAt: Date.now() }));
    if (!active) return;
    const diff = diffOpenUiStatements(beforeCode, patched.mergedCode);
    if (synced !== null) ctx.setTitle(synced);
    if (patched.stateChanges) { ctx.liveState.current = state; ctx.setHydrated(state); ctx.bumpRender(); }
    ctx.code.current = patched.mergedCode; ctx.setCode(patched.mergedCode); ctx.patchCount.current = patchCount; ctx.setPatchCount(patchCount);
    ctx.highlight(diff.symbols, diff.changedLines);
    ctx.setMetrics((prev) => metricsAfterPatch(prev, patched.mergedCode, patched.engine, patched.durationMs));
    ctx.notify(`Patched live · ${label}`, true);
  }

  /** Refines the active workspace; the run stays bound to that workspace until it settles. */
  async function runPatch(patchId: string, label: string, instruction?: string, local = false): Promise<void> {
    const wsId = ctx.activeId.current;
    const base = record(ctx, wsId);
    const currentCode = ctx.code.current;
    if (!currentCode || !base) return;
    const mode = local || isPrivateWorkspace(base) ? "instant" : ctx.mode.current;
    if (base.status === "locked") { ctx.notify("Locked decision — unlock it to edit."); return; }
    ctx.flushSaves();
    const localInstant = mode !== "live" && !instruction && LOCAL_PATCHES[patchId] !== undefined;
    const run: WorkspaceRun | null = localInstant ? null : ctx.registry.start(wsId, "refine", instruction ?? label);
    if (run) {
      run.viaAi = mode === "live";
      run.retryPatch = { patchId, label, instruction };
    }
    const controller = localInstant ? new AbortController() : null;
    const signal = run?.signal ?? controller?.signal ?? new AbortController().signal;
    try {
      const patched = await streamOpenUiPatch({
        currentCode, patchId, label, ...(instruction ? { instruction } : {}), liveState: ctx.liveState.current,
        mode, signal,
      });
      if (signal.aborted || (run && !ctx.registry.isLive(run))) return;
      commitPatch(wsId, patched, label);
      if (run) ctx.registry.finish(run, "done");
    } catch (error) {
      if (isAbortError(error) || signal.aborted || (run && !ctx.registry.isCurrent(run))) return;
      const message = error instanceof Error && error.message ? error.message : "Could not apply live patch.";
      if (run) ctx.registry.finish(run, "error", message);
      if (!isActive(ctx, wsId)) return;
      ctx.notify(message);
    }
  }

  async function relaunch(id: string) {
    const saved = record(ctx, id);
    const run = ctx.registry.get(id);
    if (!saved || saved.status === "locked" || run?.phase === "streaming") return;
    if ((run?.viaAi ?? saved.run?.viaAi) && ctx.mode.current !== "live") {
      ctx.notify(/"fr"/.test(saved.code) ? "Choisis « Avec l’IA » pour réessayer." : "Choose With AI to retry.");
      return;
    }
    if (run?.phase === "error" && run.kind === "refine") {
      ctx.flushSaves();
      ctx.show(saved);
      const patch = run.retryPatch ?? { patchId: "refine-in-place", label: run.prompt, instruction: run.prompt };
      return runPatch(patch.patchId, patch.label, patch.instruction, run.viaAi === false);
    }
    const prompt = run?.prompt || saved.run?.prompt || saved.prompt;
    if (!prompt) return;
    if (saved.localOnly && run?.viaAi) { ctx.reapprove?.(id, prompt); return; }
    await startSurface({ prompt, workspaceId: id, pushHistory: false, localOnly: saved.localOnly,
      instantStarter: !run?.viaAi && (run?.viaAi === false || isPrivateWorkspace(saved) || !saved.run?.viaAi) });
  }
  return { startSurface, commitPatch, runPatch, relaunch };
}
