import { ArrowLeft } from "lucide-react";
import { useEffect, useMemo, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from "react";
import { Renderer } from "@openuidev/react-lang";
import { isManualProject } from "@/plan/manualProject";
import { ImpactGenericCard, ImpactPlanBar } from "@/components/context";
import { GenerationBlueprint } from "@/components/GenerationBlueprint";
import { RunNotice } from "@/components/RunNotice";
import { SurfaceErrorBoundary } from "@/components/SurfaceErrorBoundary";
import type { ContextLang } from "@/context/types";
import { tabDrafts } from "@/engine/tabDraft";
import { hasRenderableSurface } from "@/engine/transport";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import type { useFormaSession } from "@/hooks/useFormaSession";
import { FormaHostContext, type FormaHost, type HostImpactBridge } from "@/openui/hostContext";
import { formaLibrary } from "@/openui/library";
import { withoutRetiredPromotion } from "@/openui/legacyPrompts";
import { workspaceInk } from "@/openui/workspaceInk";
import { PatchHighlightProvider } from "@/openui/patchHighlight";
import { storyboardProgress } from "@/plan/storyboard";

type Session = ReturnType<typeof useFormaSession>;

export interface SurfaceStageProps {
  session: Session;
  onStateUpdate: (state: Record<string, unknown>) => void;
  onReset: () => void;
  hostContext?: HostImpactBridge;
  lang?: ContextLang;
  onDropFiles?: (files: FileList) => void;
  onDropText?: (text: string) => void;
  showFullPlanViews?: boolean;
  reviewing?: boolean;
  onEndReview?: () => void;
  onClickCapture?: (event: ReactMouseEvent<HTMLElement>) => void;
}

/** The living surface of the visible workspace, with its own run state, provenance, and in-place impact simulation. */
export function SurfaceStage({
  session,
  onStateUpdate,
  onReset,
  hostContext,
  lang = "en",
  onDropFiles,
  onDropText,
  showFullPlanViews, reviewing, onEndReview,
  onClickCapture,
}: SurfaceStageProps) {
  const [dragOver, setDragOver] = useState(false);
  const [holdingBefore, setHoldingBefore] = useState(false);
  const prevSnap = session.previousSnapshot ?? null;
  const canHoldBefore = Boolean(prevSnap && !session.isStreaming && (!hostContext?.proposal || hostContext.proposal.status === "applied"));

  useEffect(() => {
    if (!canHoldBefore) { setHoldingBefore(false); return; }
    const onDown = (e: KeyboardEvent) => {
      if (e.key !== "\\" || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      setHoldingBefore(true);
    };
    const onUp = (e: KeyboardEvent) => { if (e.key === "\\") setHoldingBefore(false); };
    const onBlur = () => setHoldingBefore(false);
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    return () => { window.removeEventListener("keydown", onDown); window.removeEventListener("keyup", onUp); window.removeEventListener("blur", onBlur); };
  }, [canHoldBefore]);
  const activeId = session.activeWorkspaceId;
  const saved = session.workspaces.find((item) => item.id === activeId);
  const run = session.registry.get(activeId);
  const surfaceReady = hasRenderableSurface(session.code);
  const version = session.runVersion;
  const creating = run?.phase === "streaming" && run.kind === "create" && !run.preserved;
  const progress = useMemo(() => storyboardProgress(session.code), [session.code]);
  const host = useMemo<FormaHost>(() => ({
    workspaceId: activeId,
    run: run
      ? { status: run.phase === "streaming" ? "running" : run.phase, ...(run.progress ? { done: run.progress.done, total: run.progress.total } : {}) }
      : saved?.run ? { status: "stopped", ...(progress ?? {}) } : null,
    progress,
    stop: () => session.stopWorkspace(activeId),
    regenerate: () => session.relaunchWorkspace(activeId),
    readOnly: saved?.status === "locked",
    context: hostContext,
    ...(saved && isManualProject(saved.code) ? {
      manualProject: { title: saved.title, commit: (next) =>
        session.commitLocalPatch({ title: next.title, code: next.code, stateChanges: next.initialState, suppressToast: true }) },
    } : {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [activeId, version, saved?.status, saved?.run, saved?.scenarioId, saved?.title, progress, hostContext]);
  const stopped = run?.phase === "stopped" && run.kind === "create";
  const interrupted = run?.phase === "error" || stopped ? run : saved?.run && run?.phase !== "streaming" ? saved.run : null;

  const proposal = hostContext?.proposal ?? null;
  const appliedManual = proposal?.status === "applied" && isManualProject(session.code);
  const hideDuplicatePlan = Boolean(proposal?.kind === "plan" && !showFullPlanViews && !appliedManual && !reviewing && !holdingBefore);
  const showImpactCard = Boolean(proposal && hostContext && !(proposal.kind === "plan" && showFullPlanViews));
  const simulatingInPlace = Boolean(
    proposal &&
    proposal.status === "preview" &&
    (["quotes", "ledger", "utility", "activity"].includes(proposal.kind) || (proposal.kind === "plan" && showFullPlanViews)) &&
    (proposal.nextCode || Object.keys(proposal.stateChanges).length > 0),
  );
  const showBefore = (holdingBefore || reviewing) && canHoldBefore && prevSnap !== null;
  const readOnlyHost = useMemo(() => ({ ...host, readOnly: true }), [host]);
  const beforeCode = useMemo(
    () => (showBefore && prevSnap ? applyStateOverridesToCode(prevSnap.code, prevSnap.state) : ""),
    [prevSnap, showBefore],
  );
  const previewState = useMemo(
    () => simulatingInPlace && proposal ? { ...session.liveState, ...proposal.stateChanges }
      : Object.keys(session.liveState).length ? session.liveState : session.hydratedState,
    // Snapshot when replacing a renderer. Passing each live change back resets in-progress edits.
    [session.renderKey, session.hydratedState, creating ? session.code : null, simulatingInPlace, proposal, host.readOnly],
  );
  const effectiveCode = useMemo(() => {
    if (!simulatingInPlace || !proposal) return session.code;
    return applyStateOverridesToCode(proposal.nextCode ?? session.code, previewState ?? {});
  }, [previewState, proposal, session.code, simulatingInPlace]);
  const effectiveRenderKey = simulatingInPlace && proposal
    ? `${session.renderKey}:sim:${proposal.id}:${proposal.kind === "plan" ? JSON.stringify(proposal.stateChanges) : ""}`
    : `${session.renderKey}:${host.readOnly ? "locked" : "active"}`;
  // A read-only ProjectPlan has its own fieldset, allowing navigation across views.
  const staticSurface = (code: string) => !/^\s*\w+\s*=\s*ProjectPlan\(/m.test(code);

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    if (!onDropFiles && !onDropText) return;
    event.preventDefault();
    setDragOver(false);
    if (event.dataTransfer.files.length > 0 && onDropFiles) {
      onDropFiles(event.dataTransfer.files);
      return;
    }
    const text = event.dataTransfer.getData("text/plain").trim();
    if (text && onDropText) onDropText(text);
  }

  return (
    <SurfaceErrorBoundary resetKey={session.renderKey} onRetry={onReset}>
      {interrupted ? (
        <RunNotice prompt={interrupted.prompt} lang={lang} failure={run?.error} failed={run?.phase === "error"} stopped={stopped}
          onRelaunch={() => session.relaunchWorkspace(activeId)} onKeep={() => session.keepWorkspace(activeId)} canKeep={surfaceReady}
          onEdit={!surfaceReady && tabDrafts("home").prompt ? session.openNewHome : undefined}/>
      ) : null}
      <div
        onClickCapture={onClickCapture}
        onDragOver={(e) => { if (onDropFiles || onDropText) { e.preventDefault(); setDragOver(true); } }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        data-holding-before={showBefore ? "true" : "false"}
        data-building={run?.kind === "create" && !run.preserved && surfaceReady ? "true" : undefined}
        data-ink={workspaceInk({ id: activeId, scenarioId: saved?.scenarioId, code: saved?.code || session.code, ink: saved?.ink })}
        className={`relative min-h-[420px] rounded-[20px] border bg-[var(--surface)] shadow-[var(--shadow-card)] transition-colors ${dragOver ? "border-[var(--signal)] ring-2 ring-[var(--signal)]/30" : "border-[var(--line)]"}`}
      >
        {showBefore && <div className="fs-before">
          <span>{lang === "fr" ? "Version précédente" : "Previous version"}</span>
          {reviewing && <button type="button" className="fq-btn" data-testid="space-return-current" onClick={onEndReview}>
            <ArrowLeft size={14}/>{lang === "fr" ? "Revenir à maintenant" : "Back to current"}
          </button>}
        </div>}
        {showImpactCard && proposal && hostContext && !showBefore ? (
          <div className={hideDuplicatePlan ? "p-3 sm:p-5" : "border-b border-[var(--line)] p-3 sm:p-4"}>
            {proposal.kind === "plan" && !appliedManual ? (
              <ImpactPlanBar
                proposal={proposal}
                briefQuote={hostContext.briefQuote}
                targetDate={hostContext.targetDate}
                onPreview={hostContext.previewImpact}
                onApply={hostContext.applyImpact}
                onRevert={hostContext.revertImpact}
                onUndo={hostContext.undoAppliedImpact}
                onSavePlanB={hostContext.keepAsPlanB}
                onRecalculate={hostContext.recalculateImpact}
                onToggleParallel={hostContext.toggleParallel}
                onSetParallelOverlap={hostContext.setParallelOverlap}
                onInspectProvenance={hostContext.inspectProvenance}
                onInspectBrief={() => hostContext.openSource(hostContext.briefSourceId)}
              />
            ) : (
              <ImpactGenericCard
                proposal={proposal}
                onPreview={hostContext.previewImpact}
                onApply={hostContext.applyImpact}
                onRevert={hostContext.revertImpact}
                onUndo={hostContext.undoAppliedImpact}
                onSavePlanB={hostContext.keepAsPlanB}
                onRecalculate={hostContext.recalculateImpact}
                onResolveChoice={(choice) =>
                  hostContext.resolveAmbiguity({
                    taskId: choice.taskId,
                    daysDelta: choice.daysDelta,
                    endDateIso: choice.endDateIso,
                  })
                }
                onInspectProvenance={hostContext.inspectProvenance}
              />
            )}
          </div>
        ) : null}

        {surfaceReady ? (
          <>
            {showBefore && prevSnap ? (
              <fieldset disabled={staticSurface(beforeCode)} className="relative min-w-0" data-testid="hold-before-surface">
                <FormaHostContext.Provider value={readOnlyHost}>
                  <Renderer
                    key={`${session.renderKey}:hold-before`}
                    response={withoutRetiredPromotion(beforeCode)}
                    library={formaLibrary}
                    isStreaming={false}
                    initialState={prevSnap.state}
                    publishObservability={false}
                    onAction={() => undefined}
                    onStateUpdate={() => undefined}
                  />
                </FormaHostContext.Provider>
              </fieldset>
            ) : null}
            <fieldset disabled={(simulatingInPlace || host.readOnly) && staticSurface(effectiveCode)}
              className={hideDuplicatePlan || showBefore ? "hidden" : "relative min-w-0"}>
              <PatchHighlightProvider patchedSymbols={session.patchedSymbols} pulseKey={session.patchPulseKey}>
                <FormaHostContext.Provider value={simulatingInPlace ? readOnlyHost : host}>
                  <Renderer
                    key={effectiveRenderKey}
                    response={withoutRetiredPromotion(effectiveCode)}
                    library={formaLibrary}
                    isStreaming={false}
                    initialState={previewState}
                    publishObservability={false}
                    onAction={simulatingInPlace || host.readOnly || creating ? () => undefined : session.handleAction}
                    onStateUpdate={simulatingInPlace || host.readOnly ? () => undefined : onStateUpdate}
                    onParseResult={session.handleParseResult}
                    onError={session.handleErrors}
                  />
                </FormaHostContext.Provider>
              </PatchHighlightProvider>
            </fieldset>
          </>
        ) : interrupted ? null : (
          <GenerationBlueprint lang={lang} phase={session.streamPhase} isStreaming={session.isStreaming} prompt={saved?.localOnly ? "" : session.activePrompt || saved?.prompt || ""} hasFirstChunk={session.metrics.linesReceived > 0} linesReceived={session.metrics.linesReceived} />
        )}
        {creating && surfaceReady && <span className="forma-still-building" role="status">{lang === "fr" ? "L’outil prend forme…" : "The tool is taking shape…"}</span>}
      </div>
    </SurfaceErrorBoundary>
  );
}
