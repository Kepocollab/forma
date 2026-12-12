import { progressiveSurface } from "./progressiveTools"; import { asksForVerticalDays, hasVerticalDayControl } from "@/engine/verticalIntent";
import { setTabDraft, tabDrafts } from "@/engine/tabDraft";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { LiveStreamError } from "@/engine/liveClient";
import { LOCAL_PATCHES } from "@/engine/scenarios";
import { diffOpenUiStatements } from "@/engine/statementDiff";
import { streamOpenUiPatch, type StreamedPatch } from "@/engine/streamClient";
import { changedBinding, editedBinding, preservesBindings, renderableProgram } from "./sessionRunSafety";
import type { EngineSource, LiveErrorInfo, StreamMetrics, StreamMode } from "@/engine/types";
import { createCustomWorkspaceId, isPrivateWorkspace, sanitizeStateSnapshot, workspaceIdForScenario, type SavedWorkspace } from "@/engine/workspaceStore";
import { storyboardProgress } from "@/plan/storyboard";
import { applyStateOverridesToCode, isAbortError, metricsAfterPatch, surfaceHeaderTitle, type RunSurfaceOptions } from "@/hooks/sessionHelpers";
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
  persistNow: (workspace: SavedWorkspace, requireLocalWrite?: boolean) => boolean;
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
    const needsVertical = isLive && asksForVerticalDays(prompt);
    const previous = record(ctx, wsId);
    const owner = record(ctx, ctx.activeId.current);
    const currentCode = opts.localOnly || owner && isPrivateWorkspace(owner) ? "" : ctx.code.current;
    const previousRun = ctx.registry.get(wsId);
    const run = ctx.registry.start(wsId, "create", prompt);
    run.viaAi = isLive;
    const preserve = Boolean(previous?.code && previousRun?.phase !== "streaming" && renderableProgram(previous.code));
    run.preserved = preserve;
    const placeholder: SavedWorkspace = {
      id: wsId, scenarioId: requested ?? previous?.scenarioId ?? "custom", title: previous?.title ?? pendingTitle(prompt), code: "",
      state: inherited ?? {}, patchCount: 0, updatedAt: Date.now(), status: previous?.status ?? "exploring",
      ...(previous?.note ? { note: previous.note } : {}), ...(opts.localOnly || previous?.localOnly ? { localOnly: true, title: previous?.title ?? "Forma" }
        : prompt ? { prompt, run: { prompt, kind: "create" as const, startedAt: run.startedAt, viaAi: isLive } } : {}),
    };
    if (!preserve) { ctx.persistNow(placeholder); ctx.clearUndo(wsId); ctx.show(placeholder); }
    else if (previous && !isActive(ctx, wsId)) ctx.show(previous);
    ctx.setMetrics((prev) => ({ ...prev, linesReceived: 0 }));
    let saveFailed = false;
    const callbacks = {
      signal: run.signal, initialId: wsId, currentCode, inherited,
      onFirstLiveCommit: () => undefined,
      onRepair: () => { ctx.registry.update(run, { activity: "repairing" }); },
      onMeta: (nextScenario: string, nextTitle: string, engine: EngineSource) => {
        const base = record(ctx, wsId);
        if (!ctx.registry.isLive(run) || !base) return;
        if (preserve) return;
        const title = ctx.renamed.current.has(wsId) ? base.title : nextTitle;
        ctx.stage({ ...base, scenarioId: nextScenario, title });
        if (!isActive(ctx, wsId)) return;
        ctx.setScenarioId(nextScenario); ctx.setTitle(title); ctx.setMetrics((prev) => ({ ...prev, engine }));
      },
      onChunk: (fullCode: string, patch: Partial<StreamMetrics>) => {
        const base = record(ctx, wsId);
        if (!base || !ctx.registry.isLive(run)) return;
        const settled = trimIncompleteTail(fullCode);
        const candidate = renderableProgram(settled) ? settled : isLive && !preserve ? progressiveSurface(settled) : "";
        const edits = isActive(ctx, wsId) ? ctx.liveState.current : base.state;
        const ready = candidate && (!needsVertical || hasVerticalDayControl(candidate)) && preservesBindings(candidate, edits) ? candidate : run.lastRenderable;
        if (!ctx.registry.update(run, { code: fullCode, lastRenderable: ready, progress: storyboardProgress(fullCode) })) return;
        if (!preserve && ready && ready !== base.code) ctx.stage({ ...base, code: ready, updatedAt: Date.now() });
        if (!isActive(ctx, wsId)) return;
        if (!preserve && ready && ready !== ctx.code.current) { ctx.code.current = ready; ctx.setCode(ready); }
        ctx.setMetrics((prev) => ({ ...prev, ...patch }));
      },
      onComplete: (workspace: SavedWorkspace, finalMetrics: StreamMetrics) => {
        const base = record(ctx, wsId);
        if (!base || !ctx.registry.isLive(run)) return;
        if (!renderableProgram(workspace.code)) throw new Error("The generated tool is incomplete. Your last valid version was kept.");
        const state = isActive(ctx, wsId) ? ctx.liveState.current : base.state;
        if (!preservesBindings(workspace.code, state) || (preserve && (base.code !== previous?.code || base.status !== previous.status))) {
          throw new Error("This regeneration would replace existing work. The previous tool was kept.");
        }
        const title = ctx.renamed.current.has(wsId) ? base.title : workspace.title;
        const nextCode = preserve ? applyStateOverridesToCode(workspace.code, state) : workspace.code;
        const done = withoutRun({ ...base, state, scenarioId: workspace.scenarioId, title, code: nextCode, updatedAt: Date.now() });
        ctx.flushSaves();
        if (!ctx.persistNow(done, true)) { saveFailed = true; throw new Error("Could not save this tool. No saved version was replaced."); }
        if (preserve) ctx.recordUndo(wsId, { code: base.code, state, patchCount: base.patchCount });
        ctx.registry.finish(run, "done");
        const draft = tabDrafts("home").prompt;
        if (!opts.pushHistory && typeof draft === "string" && draft.trim() === prompt) setTabDraft("home", "prompt", null);
        if (!isActive(ctx, wsId)) return;
        if (preserve) { ctx.setHydrated(state); ctx.bumpRender(); }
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
      if (base && !preserve && !saveFailed) {
        const kept = { ...base, code: run.lastRenderable || base.code };
        ctx.persistNow(isLive && !isPrivateWorkspace(kept) ? kept : withoutRun(kept));
      }
      if (!isActive(ctx, wsId)) return;
      if (isLive && error instanceof LiveStreamError) ctx.setLiveError(error.info);
      else ctx.notify(message);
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
    const state = patched.stateChanges ? sanitizeStateSnapshot({ ...beforeState, ...patched.stateChanges }) : beforeState;
    const patchCount = beforeCount + 1;
    ctx.flushSaves();
    if (!ctx.persistNow(withoutRun({ ...base, title: synced ?? base.title, code: patched.mergedCode, state, patchCount, updatedAt: Date.now() }), true)) {
      throw new Error("Could not save the change. The previous version was kept.");
    }
    ctx.recordUndo(wsId, { code: beforeCode, state: beforeState, patchCount: beforeCount });
    if (!active) return;
    const diff = diffOpenUiStatements(beforeCode, patched.mergedCode);
    if (synced !== null) ctx.setTitle(synced);
    if (patched.stateChanges) { ctx.liveState.current = state; ctx.setHydrated(state); ctx.bumpRender(); }
    ctx.code.current = patched.mergedCode; ctx.setCode(patched.mergedCode); ctx.patchCount.current = patchCount; ctx.setPatchCount(patchCount);
    ctx.highlight(diff.symbols, diff.changedLines);
    ctx.setMetrics((prev) => metricsAfterPatch(prev, patched.mergedCode, patched.engine, patched.durationMs));
    ctx.notify(/"fr"|\\"fr\\"/.test(patched.mergedCode) ? "Modification appliquée" : `Updated · ${label}`, true);
  }

  /** Refines the active workspace; the run stays bound to that workspace until it settles. */
  async function runPatch(patchId: string, label: string, instruction?: string, local = false): Promise<void> {
    const wsId = ctx.activeId.current;
    const base = record(ctx, wsId);
    const currentCode = ctx.code.current;
    if (!currentCode || !base) return;
    const deterministic = !instruction && (patchId === "sub-trim" || patchId === "rent-stress");
    const mode = local || deterministic || isPrivateWorkspace(base) ? "instant" : ctx.mode.current;
    if (base.status === "locked") { ctx.notify("Locked decision — unlock it to edit."); return; }
    ctx.flushSaves();
    const localInstant = mode !== "live" && !instruction && LOCAL_PATCHES[patchId] !== undefined;
    const run: WorkspaceRun | null = localInstant ? null : ctx.registry.start(wsId, "refine", instruction ?? label);
    if (run) {
      run.viaAi = mode === "live";
      run.retryPatch = { patchId, label, instruction };
    }
    const signal = run?.signal ?? new AbortController().signal;
    const sentState = sanitizeStateSnapshot(ctx.liveState.current);
    try {
      let patched = await streamOpenUiPatch({
        currentCode, patchId, label, ...(instruction ? { instruction } : {}), liveState: sentState,
        mode, signal, onRepair: () => { if (run) ctx.registry.update(run, { activity: "repairing" }); },
      });
      if (signal.aborted || (run && !ctx.registry.isLive(run))) return;
      const latest = record(ctx, wsId);
      if (!latest || latest.code !== currentCode || latest.status === "locked") throw new Error("This tool changed while the edit was running. Your changes were kept.");
      const observed = isActive(ctx, wsId) ? ctx.liveState.current : latest.state;
      const writes = patched.stateChanges ?? changedBinding(patched.mergedCode, patched.patchCode);
      if (editedBinding(sentState, observed, writes)) throw new Error("You edited the same value while this change was running. Your value was kept.");
      if (Object.keys(writes).length > 0) patched = { ...patched, stateChanges: writes };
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
