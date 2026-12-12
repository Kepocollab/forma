import { FileText, MessageSquarePlus } from "lucide-react";
import { useMemo, useState, type DragEvent } from "react";
import { Renderer } from "@openuidev/react-lang";
import { ImpactGenericCard, ImpactPlanBar } from "@/components/context";
import { GenerationBlueprint } from "@/components/GenerationBlueprint";
import { RunNotice } from "@/components/RunNotice";
import { SurfaceErrorBoundary } from "@/components/SurfaceErrorBoundary";
import { hasRenderableSurface } from "@/engine/transport";
import type { useFormaSession } from "@/hooks/useFormaSession";
import { FormaHostContext, type FormaHost, type HostImpactBridge } from "@/openui/hostContext";
import { formaLibrary } from "@/openui/library";
import { PatchHighlightProvider } from "@/openui/patchHighlight";
import { storyboardProgress } from "@/plan/storyboard";

type Session = ReturnType<typeof useFormaSession>;

export interface SurfaceStageProps {
  session: Session;
  onStateUpdate: (state: Record<string, unknown>) => void;
  onReset: () => void;
  hostContext?: HostImpactBridge;
  onDropFiles?: (files: FileList) => void;
  onDropText?: (text: string) => void;
  onTrySampleFollowUp?: () => void;
}

/** The living surface of the visible workspace, with its own run state, provenance, and in-place impact simulation. */
export function SurfaceStage({
  session,
  onStateUpdate,
  onReset,
  hostContext,
  onDropFiles,
  onDropText,
  onTrySampleFollowUp,
}: SurfaceStageProps) {
  const [dragOver, setDragOver] = useState(false);
  const activeId = session.activeWorkspaceId;
  const saved = session.workspaces.find((item) => item.id === activeId);
  const run = session.registry.get(activeId);
  const surfaceReady = hasRenderableSurface(session.code);
  const version = session.runVersion;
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [activeId, version, saved?.status, saved?.run, progress, hostContext]);
  const interrupted = saved?.run && run?.phase !== "streaming" ? saved.run : null;

  const proposal = hostContext?.proposal ?? null;
  const hasSources = (hostContext?.sourcesCount ?? 0) > 0;
  const isBriefPlan = Boolean(hostContext?.briefQuote && session.code.includes("ProjectPlan("));
  const [showFullPlanViews, setShowFullPlanViews] = useState(false);
  const hideDuplicatePlan = Boolean(proposal?.kind === "plan" && !showFullPlanViews);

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
        <RunNotice prompt={interrupted.prompt} onRelaunch={() => session.relaunchWorkspace(activeId)} onKeep={() => session.keepWorkspace(activeId)} canKeep={session.code.length > 0} />
      ) : null}
      <div
        onDragOver={(e) => { if (onDropFiles || onDropText) { e.preventDefault(); setDragOver(true); } }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        className={`relative min-h-[420px] rounded-[20px] border bg-[var(--surface)] shadow-[var(--shadow-card)] transition-colors ${dragOver ? "border-[var(--signal)] ring-2 ring-[var(--signal)]/30" : "border-[var(--line)]"}`}
      >
        {hasSources && hostContext ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2 text-[12px]">
            <button
              type="button"
              data-testid="surface-sources-trigger"
              onClick={() => hostContext.openSource(hostContext.briefSourceId)}
              className="forma-press inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-alt)] px-2.5 py-1 font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]"
            >
              <FileText size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>{hostContext.sourcesCount === 1 ? "Source (1)" : `Sources (${hostContext.sourcesCount})`}</span>
            </button>
            {proposal?.kind === "plan" ? (
              <button
                type="button"
                data-testid="surface-toggle-plan-views"
                onClick={() => setShowFullPlanViews((prev) => !prev)}
                className="forma-press inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium text-[var(--fg-muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--fg)]"
              >
                <span>{showFullPlanViews ? "Vue impact" : "Diagramme & vues"}</span>
              </button>
            ) : isBriefPlan && !proposal && onTrySampleFollowUp ? (
              <button
                type="button"
                data-testid="surface-sample-followup"
                onClick={onTrySampleFollowUp}
                className="forma-press inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium text-[var(--fg-muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--fg)]"
              >
                <MessageSquarePlus size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>Simuler un message</span>
              </button>
            ) : null}
          </div>
        ) : null}

        {proposal && hostContext ? (
          <div className={hideDuplicatePlan ? "p-3 sm:p-5" : "border-b border-[var(--line)] p-3 sm:p-4"}>
            {proposal.kind === "plan" ? (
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
          <div className={hideDuplicatePlan ? "hidden" : "relative"}>
            <PatchHighlightProvider patchedSymbols={session.patchedSymbols} pulseKey={session.patchPulseKey}>
              <FormaHostContext.Provider value={host}>
                <Renderer
                  key={session.renderKey}
                  response={session.code}
                  library={formaLibrary}
                  isStreaming={session.isStreaming}
                  initialState={session.hydratedState}
                  publishObservability={false}
                  onAction={session.handleAction}
                  onStateUpdate={onStateUpdate}
                  onParseResult={session.handleParseResult}
                  onError={session.handleErrors}
                />
              </FormaHostContext.Provider>
            </PatchHighlightProvider>
          </div>
        ) : (
          <GenerationBlueprint phase={session.streamPhase} isStreaming={session.isStreaming} prompt={session.activePrompt || saved?.prompt || ""} hasFirstChunk={session.metrics.linesReceived > 0} linesReceived={session.metrics.linesReceived} />
        )}
      </div>
    </SurfaceErrorBoundary>
  );
}
