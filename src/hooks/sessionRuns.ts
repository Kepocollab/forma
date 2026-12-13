import { isReviewedResult, reviewedPatch } from "@/engine/reviewedPatch";
import { changeProblem, type Accepted, type EditBridge } from "./useChangeRequests";
import { validateRequestFidelity } from "@/engine/requestFidelity";
import { progressiveSurface } from "./progressiveTools";
import { canReviseRequest, type RequestRevision } from "./requestRevision";
import { requestedGestures, validateGestures } from "@/engine/gestureIntent";
import { completeHomeRequest } from "@/engine/tabDraft";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { LiveStreamError } from "@/engine/liveClient";
import { LOCAL_PATCHES } from "@/engine/scenarios";
import { diffOpenUiStatements } from "@/engine/statementDiff";
import { streamOpenUiPatch, type StreamedPatch } from "@/engine/streamClient";
import { changedBinding, editedBinding, hasGeneratedContent, preservesBindings, renderableProgram, retainsVisiblePatchState } from "./sessionRunSafety";
import type { EngineSource, LiveErrorInfo, StreamMetrics, StreamMode } from "@/engine/types";
import { createCustomWorkspaceId, isPrivateWorkspace, sanitizeStateSnapshot, workspaceIdForScenario, type SavedWorkspace } from "@/engine/workspaceStore";
import { storyboardProgress } from "@/plan/storyboard";
import { extractVisibleToolTitle } from "@/engine/toolTitle";
import { applyStateOverridesToCode, isAbortError, metricsAfterPatch, type RunSurfaceOptions } from "@/hooks/sessionHelpers";
import { executeInstantSurface, executeLiveSurface } from "@/hooks/sessionStream";
import type { RunRegistry, WorkspaceRun } from "@/hooks/runRegistry";
import type { HistorySnapshot } from "@/hooks/useWorkspaceHistory";

/** Everything the run actions may read or show; visible setters only fire for the active workspace. */
export interface RunContext {
  changes?: EditBridge; registry: RunRegistry;
  activeId: MutableRefObject<string>; code: MutableRefObject<string>; liveState: MutableRefObject<Record<string, unknown>>;
  patchCount: MutableRefObject<number>; mode: MutableRefObject<StreamMode>; getLiveModel?: () => string;
  renamed: MutableRefObject<Set<string>>; workspaces: MutableRefObject<SavedWorkspace[]>;
  persistNow: (workspace: SavedWorkspace, requireLocalWrite?: boolean) => boolean;
  stage: (workspace: SavedWorkspace) => void; flushSaves: () => void;
  recordUndo: (workspaceId: string, snapshot: HistorySnapshot) => void; clearUndo: (workspaceId: string) => void;
  notify: (message: string, undoable?: boolean) => void; reapprove?: (id: string, text: string) => void;
  show: (workspace: SavedWorkspace, engine?: EngineSource) => void;
  setCode: (code: string) => void; setTitle: (title: string) => void; setScenarioId: (id: string) => void;
  setMetrics: Dispatch<SetStateAction<StreamMetrics>>; setPatchCount: (count: number) => void;
  setLiveError: (info: LiveErrorInfo | null) => void; setHydrated: (state: Record<string, unknown> | undefined) => void;
  bumpRender: () => void; highlight: (symbols: readonly string[], lines: readonly number[]) => void;
}

const record = (ctx: RunContext, id: string) => ctx.workspaces.current.find((item) => item.id === id);
const isActive = (ctx: RunContext, id: string) => ctx.activeId.current === id;
function withoutRun(workspace: SavedWorkspace): SavedWorkspace {
  const { run: _, ...next } = workspace;
  return next;
}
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
export function pendingTitle(prompt: string): string {
  const clean = prompt.replace(/\s+/g, " ").trim();
  return clean.length === 0 ? "New workspace" : clean.length <= 28 ? clean : `${clean.slice(0, 27)}…`;
}
export function createRunActions(ctx: RunContext) {
  /** Creates (or relaunches) a surface in its own workspace; the tab exists from the send. */
  async function startSurface(opts: RunSurfaceOptions): Promise<void> {
    ctx.flushSaves();
    const isLive = ctx.mode.current === "live" && opts.instantStarter !== true;
    const requested = opts.scenarioId;
    const inherited = opts.inheritedState && Object.keys(opts.inheritedState).length > 0 ? sanitizeStateSnapshot(opts.inheritedState) : undefined;
    const wsId = opts.workspaceId ?? (!isLive && requested && (!opts.prompt || Boolean(requested && opts.pushHistory)) ? workspaceIdForScenario(requested) : createCustomWorkspaceId());
    const prompt = opts.prompt ?? "", gestures = isLive ? requestedGestures(prompt) : null;
    const previous = record(ctx, wsId), owner = record(ctx, ctx.activeId.current);
    const currentCode = opts.localOnly || owner && isPrivateWorkspace(owner) ? "" : ctx.code.current;
    const previousRun = ctx.registry.get(wsId), run = ctx.registry.start(wsId, "create", prompt);
    run.viaAi = isLive;
    const preserve = Boolean(previous?.code && previousRun?.phase !== "streaming" && renderableProgram(previous.code));
    run.preserved = preserve;
    const placeholder: SavedWorkspace = {
      id: wsId, viaAi: isLive, scenarioId: requested ?? previous?.scenarioId ?? "custom", title: previous?.title ?? pendingTitle(prompt), code: "",
      state: inherited ?? {}, patchCount: 0, updatedAt: Date.now(), status: previous?.status ?? "exploring",
      ...(previous?.note ? { note: previous.note } : {}), ...(opts.localOnly || previous?.localOnly ? { localOnly: true, title: previous?.title ?? "Forma" }
        : prompt ? { prompt, run: { prompt, kind: "create" as const, startedAt: run.startedAt, viaAi: isLive } } : {}),
    };
    if (!preserve) {
      ctx.persistNow(placeholder);
      if (!ctx.registry.isLive(run)) return;
      ctx.clearUndo(wsId); ctx.show(placeholder);
    } else if (previous && !isActive(ctx, wsId)) ctx.show(previous);
    ctx.setMetrics((prev) => ({ ...prev, linesReceived: 0 }));
    let saveFailed = false, lastMetricsAt = 0, lastParsedLen = -1, lastSettled = "";
    const pending: { chunk: { code: string; patch: Partial<StreamMetrics> } | null } = { chunk: null };
    const creation = isLive && prompt && !opts.pushHistory && !opts.localOnly && !opts.approvedVariant && !previous && !requested && !opts.workspaceId && !inherited ? ctx.changes?.creation : undefined;
    const commitChunk = (fullCode: string, patch: Partial<StreamMetrics>, flush = false) => {
      const base = record(ctx, wsId);
      if (!base || !ctx.registry.isLive(run)) return;
      const firstChunk = run.code.length === 0 && fullCode.length > 0, nowMs = Date.now();
      const atBoundary = flush || firstChunk || fullCode.endsWith("\n") || (!run.lastRenderable && fullCode.endsWith(")")) || fullCode.length - lastParsedLen >= 160;
      if (!atBoundary) {
        pending.chunk = { code: fullCode, patch };
        run.code = fullCode;
        if (isActive(ctx, wsId) && nowMs - lastMetricsAt >= 250) { lastMetricsAt = nowMs; ctx.setMetrics((prev) => ({ ...prev, ...patch })); }
        return;
      }
      pending.chunk = null;
      lastParsedLen = fullCode.length;
      const settled = trimIncompleteTail(fullCode);
      let ready = run.lastRenderable;
      if (settled !== lastSettled || firstChunk) {
        lastSettled = settled;
        const candidate = renderableProgram(settled) ? settled : isLive && !preserve ? progressiveSurface(settled) : "";
        const edits = isActive(ctx, wsId) ? ctx.liveState.current : base.state;
        const conflict = isLive && !opts.localOnly && candidate && validateRequestFidelity(prompt, candidate).length;
        if (candidate && !conflict && (!isLive || hasGeneratedContent(candidate)) && !validateGestures(gestures, candidate, true).length && preservesBindings(candidate, edits, base.code)) ready = candidate;
      }
      const nextProgress = storyboardProgress(fullCode), readyChanged = ready !== run.lastRenderable;
      if (firstChunk || readyChanged || nextProgress?.done !== run.progress?.done) {
        if (!ctx.registry.update(run, { code: fullCode, lastRenderable: ready, progress: nextProgress })) return;
      } else run.code = fullCode;
      const visibleTitle = !preserve && isLive && ready && !ctx.renamed.current.has(wsId) ? extractVisibleToolTitle(ready) : null;
      const nextTitle = visibleTitle && visibleTitle !== base.title ? visibleTitle : base.title;
      if (!preserve && ready && (ready !== base.code || nextTitle !== base.title)) ctx.stage({ ...base, title: nextTitle, code: ready, updatedAt: Date.now() });
      if (!isActive(ctx, wsId)) return;
      if (!preserve && nextTitle !== base.title) ctx.setTitle(nextTitle);
      if (!preserve && ready && ready !== ctx.code.current) { ctx.code.current = ready; ctx.setCode(ready); }
      if (firstChunk || readyChanged || nowMs - lastMetricsAt >= 250) { lastMetricsAt = nowMs; ctx.setMetrics((prev) => ({ ...prev, ...patch })); }
    };
    const callbacks = {
      creation, model: creation ? undefined : ctx.getLiveModel?.(), signal: run.signal, initialId: wsId, currentCode, inherited,
      onFirstLiveCommit: () => undefined,
      onRepair: () => { ctx.registry.update(run, { activity: "repairing" }); },
      onMeta: (nextScenario: string, nextTitle: string, engine: EngineSource) => {
        const base = record(ctx, wsId);
        if (!ctx.registry.isLive(run) || !base || preserve) return;
        const title = ctx.renamed.current.has(wsId) ? base.title : nextTitle;
        ctx.stage({ ...base, scenarioId: nextScenario, title });
        if (!isActive(ctx, wsId)) return;
        ctx.setScenarioId(nextScenario); ctx.setTitle(title); ctx.setMetrics((prev) => ({ ...prev, engine }));
      },
      onChunk: (fullCode: string, patch: Partial<StreamMetrics>) => commitChunk(fullCode, patch, false),
      onComplete: (workspace: SavedWorkspace, finalMetrics: StreamMetrics) => {
        pending.chunk = null;
        const base = record(ctx, wsId);
        if (!base || !ctx.registry.isLive(run)) return;
        if (!renderableProgram(workspace.code) || isLive && !hasGeneratedContent(workspace.code)) throw new Error("The generated tool is incomplete. Your last valid version was kept.");
        const state = isActive(ctx, wsId) ? ctx.liveState.current : base.state;
        if (!preservesBindings(workspace.code, state, base.code) || (preserve && (base.code !== previous?.code || base.status !== previous.status))) {
          throw new Error("This regeneration would replace existing work. The previous tool was kept.");
        }
        const title = ctx.renamed.current.has(wsId) ? base.title : (isLive ? (extractVisibleToolTitle(workspace.code) ?? workspace.title) : workspace.title);
        const done = withoutRun({ ...base, state, viaAi: isLive, scenarioId: workspace.scenarioId, title, code: preserve ? applyStateOverridesToCode(workspace.code, state) : workspace.code, updatedAt: Date.now() });
        if (!ctx.persistNow(done, true)) { saveFailed = true; throw new Error("Could not save this tool. No saved version was replaced."); }
        if (creation && !isPrivateWorkspace(done)) ctx.changes?.received(wsId, done.code);
        else ctx.changes?.forget(wsId);
        if (preserve) ctx.recordUndo(wsId, { code: base.code, state, patchCount: base.patchCount });
        ctx.registry.finish(run, "done");
        if (!opts.pushHistory && opts.submittedHomePrompt !== null) completeHomeRequest(opts.submittedHomePrompt ?? prompt);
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
      if (pending.chunk && ctx.registry.isLive(run)) commitChunk(pending.chunk.code, pending.chunk.patch, true);
      const message = error instanceof Error ? error.message : "Stream interrupted";
      ctx.registry.finish(run, "error", message, error instanceof LiveStreamError ? error.info.type : null);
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
  function commitPatch(wsId: string, patched: StreamedPatch, label: string, adding=false): void {
    const base = record(ctx, wsId);
    if (!base || ctx.registry.isDeleted(wsId)) return;
    const active = isActive(ctx, wsId);
    const beforeCode = active ? ctx.code.current : base.code;
    const beforeState = active ? ctx.liveState.current : base.state;
    const beforeCount = active ? ctx.patchCount.current : base.patchCount;
    const titleAfter = extractVisibleToolTitle(patched.mergedCode);
    const synced = !adding && titleAfter !== null && titleAfter !== extractVisibleToolTitle(beforeCode) && !ctx.renamed.current.has(wsId) ? titleAfter : null;
    const state = patched.stateChanges ? sanitizeStateSnapshot({ ...beforeState, ...patched.stateChanges }) : beforeState;
    const patchCount = beforeCount + 1;
    if (!ctx.persistNow(withoutRun({ ...base, title: synced ?? base.title, code: patched.mergedCode, state, patchCount, updatedAt: Date.now() }), true)) {
      throw new Error("Could not save the change. The previous version was kept.");
    }
    ctx.recordUndo(wsId, { code: beforeCode, state: beforeState, patchCount: beforeCount, ...(synced !== null ? {title:base.title} : {}) });
    if (!active) return;
    const diff = diffOpenUiStatements(beforeCode, patched.mergedCode);
    if (synced !== null) ctx.setTitle(synced);
    if (patched.stateChanges) {
      ctx.liveState.current = state;
      ctx.setHydrated(state);
      const removedBinding = Object.keys(beforeState).some((k) => k.startsWith("$") && !Object.hasOwn(state, k));
      const nonBindingWrite = Object.keys(patched.stateChanges).some((k) => !k.startsWith("$"));
      if (removedBinding || nonBindingWrite) ctx.bumpRender();
    }
    ctx.code.current = patched.mergedCode; ctx.setCode(patched.mergedCode); ctx.patchCount.current = patchCount; ctx.setPatchCount(patchCount);
    ctx.highlight(diff.symbols, diff.changedLines);
    ctx.setMetrics((prev) => metricsAfterPatch(prev, patched.mergedCode, patched.engine, patched.durationMs));
    ctx.notify(globalThis.document?.documentElement.lang === "fr" ? "Modification appliquée" : `Updated · ${label}`, true);
  }

  /** Refines the active workspace; the run stays bound to that workspace until it settles. */
  async function runPatch(patchId: string, label: string, instruction?: string, local = false, accepted?:Accepted): Promise<void> {
    // A flush can split the active workspace. Read the new owner before starting the edit.
    ctx.flushSaves();
    const wsId = ctx.activeId.current;
    const base = record(ctx, wsId);
    const currentCode = ctx.code.current;
    if (!currentCode || !base) return;
    const deterministic = !instruction && (patchId === "sub-trim" || patchId === "rent-stress");
    const mode = !accepted && (local || deterministic || isPrivateWorkspace(base)) ? "instant" : ctx.mode.current;
    if (accepted && (mode!=="live" || accepted.id!==wsId || accepted.code!==currentCode || currentCode!==base.code ||
        !accepted.unchanged() || accepted.patchCount!==base.patchCount || accepted.consent.kind==="edit" && isPrivateWorkspace(base))) {
      ctx.notify(changeProblem("changed",currentCode)); return;
    }
    if (base.status === "locked") { ctx.notify("Locked decision — unlock it to edit."); return; }
    const localInstant = mode !== "live" && !instruction && LOCAL_PATCHES[patchId] !== undefined;
    const run: WorkspaceRun | null = localInstant ? null : ctx.registry.start(wsId, "refine", instruction ?? label);
    if (run) {
      run.viaAi = mode === "live";
      run.retryPatch = { patchId, label, instruction };
    }
    const signal = run?.signal ?? new AbortController().signal;
    const sentState = sanitizeStateSnapshot(ctx.liveState.current);
    try {
      let patched = accepted ? await reviewedPatch(accepted.consent,currentCode,sentState,signal) : await streamOpenUiPatch({
        currentCode, patchId, label, ...(instruction ? { instruction } : {}), liveState: sentState,
        mode, ...(mode === "live" && ctx.getLiveModel ? { model: ctx.getLiveModel() } : {}),
        signal, onDeviceOnly: mode !== "live", onRepair: () => { if (run) ctx.registry.update(run, { activity: "repairing" }); },
      });
      if (signal.aborted || (run && !ctx.registry.isLive(run))) return;
      const latest = record(ctx, wsId);
      if (!latest || latest.code !== currentCode || latest.status === "locked") throw new Error("This tool changed while the edit was running. Your changes were kept.");
      const observed = isActive(ctx, wsId) ? ctx.liveState.current : latest.state;
      const writes = patched.stateChanges ?? changedBinding(patched.mergedCode, patched.patchCode);
      if (editedBinding(sentState, observed, writes)) throw new Error("You edited the same value while this change was running. Your value was kept.");
      if (patched.engine === "live-gateway" && !retainsVisiblePatchState(currentCode, patched.mergedCode, patched.patchCode, observed, instruction ?? label)) {
        throw new Error("This change would hide an edited value. Your workspace was kept.");
      }
      const carry=accepted?.unchanged() && isReviewedResult(patched) ? accepted.carry : undefined;
      if (Object.keys(writes).length > 0) patched = { ...patched, stateChanges: writes };
      const save=()=>commitPatch(wsId,patched,label,accepted?.consent.kind==="add");
      if (carry) carry(patched.mergedCode,save); else { save(); ctx.changes?.forget(wsId); }
      if (run) ctx.registry.finish(run, "done");
    } catch (error) {
      if (isAbortError(error) || signal.aborted || (run && !ctx.registry.isCurrent(run))) return;
      const message = accepted ? changeProblem(error,currentCode) : error instanceof Error && error.message ? error.message : "Could not apply live patch.";
      if (run) ctx.registry.finish(run, "error", message, error instanceof LiveStreamError ? error.info.type : null);
      if (!isActive(ctx, wsId)) return;
      ctx.notify(message);
    }
  }

  async function relaunch(id: string, revision?: RequestRevision) {
    const saved = record(ctx, id);
    const run = ctx.registry.get(id);
    if (!saved || saved.status === "locked" || run?.phase === "streaming") return;
    if (revision) {
      const attempt = run ?? saved.run;
      const text = revision.text.trim();
      if ((run && run.phase !== "error" && run.phase !== "stopped") || !isActive(ctx,id) || ctx.code.current ||
        !attempt || !canReviseRequest(saved,attempt) || attempt.prompt !== revision.original ||
        attempt.startedAt !== revision.startedAt || !text || text.length > 2000 ||
        ctx.mode.current !== "live") return;
      await startSurface({ prompt:text, workspaceId:id, pushHistory:false, submittedHomePrompt:attempt.prompt });
      return;
    }
    const retrying = run?.kind === "create" || run?.phase === "error" ? run : undefined;
    const viaAi = retrying?.viaAi ?? saved.run?.viaAi ?? saved.viaAi;
    if (viaAi && ctx.mode.current !== "live") {
      ctx.notify(globalThis.document?.documentElement.lang === "fr" ? "Choisis « Reprendre avec l’IA » pour réessayer." : "Choose Resume with AI to retry.");
      return;
    }
    if (run?.phase === "error" && run.kind === "refine") {
      ctx.flushSaves();
      ctx.show(saved);
      const patch = run.retryPatch ?? { patchId: "refine-in-place", label: run.prompt, instruction: run.prompt };
      return runPatch(patch.patchId, patch.label, patch.instruction, run.viaAi === false);
    }
    const prompt = retrying?.prompt || saved.run?.prompt || saved.prompt;
    if (!prompt) return;
    if (viaAi && isPrivateWorkspace(saved)) { ctx.reapprove?.(id, prompt); return; }
    await startSurface({ prompt, workspaceId: id, pushHistory: false, localOnly: !viaAi || saved.localOnly,
      instantStarter: !viaAi });
  }
  return { startSurface, commitPatch, runPatch, relaunch };
}
