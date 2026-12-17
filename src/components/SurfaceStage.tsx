import { ArrowLeft } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from "react";
import { Renderer } from "@openuidev/react-lang";
import { isManualProject } from "@/plan/manualProject";
import { ImpactGenericCard, ImpactPlanBar } from "@/components/context";
import { GenerationBlueprint } from "@/components/GenerationBlueprint";
import { StreamTailGhost } from "@/components/studio/BlueprintGhost";
import { isPlanBWorkspace } from "@/components/studio/ModeSafetyBanner";
import { ToolThemeBackdrop } from "@/components/studio/ToolThemeBackdrop";
import { RunNotice } from "@/components/RunNotice";
import { SurfaceErrorBoundary } from "@/components/SurfaceErrorBoundary";
import type { ContextLang } from "@/context/types";
import { canReviseRequest } from "@/hooks/requestRevision";
import { isPrivateWorkspace } from "@/engine/workspaceStore";
import { hasRenderableSurface } from "@/engine/transport";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import type { useFormaSession } from "@/hooks/useFormaSession";
import { FormaHostContext, type FormaHost, type HostImpactBridge } from "@/openui/hostContext";
import { addressReader, matrixBadgeSource } from "@/engine/instrumentOwnership";
import { formaLibrary } from "@/openui/library";
import { proveRedundantHeader } from "@/openui/components/blocks/surfaceHeaderPolicy";
import { withoutRetiredPromotion } from "@/openui/legacyPrompts";
import { workspaceInk } from "@/openui/workspaceInk";
import { PatchHighlightProvider } from "@/openui/patchHighlight";
import { storyboardProgress } from "@/plan/storyboard";
import { readQuotes } from "@/context/impact/quoteModel";
import { localEditors } from "./localEditors";
import { useLayoutContinuity } from "@/hooks/useLayoutContinuity";

type Session = ReturnType<typeof useFormaSession>;

export interface SurfaceStageProps {
  session: Session;
  onStateUpdate: (state: Record<string, unknown>) => void;
  hostContext?: HostImpactBridge;
  lang?: ContextLang;
  onDropFiles?: (files: FileList) => void;
  onDropText?: (text: string) => void;
  showFullPlanViews?: boolean;
  reviewing?: boolean;
  onEndReview?: () => void;
  onClickCapture?: (event: ReactMouseEvent<HTMLElement>) => void; onOpenConnectLive?: () => void;
}

const isLockedControl = (t: EventTarget | null): boolean =>
  t instanceof Element && !t.closest('summary, .fp-options, [data-testid^="provenance-trigger-"]') &&
  Boolean(t.closest('button, input, select, textarea, [role="slider"], [role="switch"], [role="checkbox"], [role="radio"], [data-measure-plot], [data-spatial-item], .fm-plane, .dy-track, .rd-face, .forma-range-wrap, .fs-day-plot'));

/** The living surface of the visible workspace, with its own run state, provenance, and in-place impact simulation. */
export function SurfaceStage({
  session,
  onStateUpdate,
  hostContext,
  lang = "en",
  onDropFiles,
  onDropText,
  showFullPlanViews, reviewing, onEndReview,
  onClickCapture, onOpenConnectLive,
}: SurfaceStageProps) {
  const [dragOver, setDragOver] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const localDrag = useRef(false);
  const lockedNoticeRef = useRef(0);
  const [holdingBefore, setHoldingBefore] = useState(false);
  const [blueprintExiting, setBlueprintExiting] = useState(false);
  const prevReadyRef = useRef(false);
  const prevSnap = session.previousSnapshot ?? null;
  const canHoldBefore = Boolean(prevSnap && !session.isStreaming && (!hostContext?.proposal || hostContext.proposal.status === "applied"));

  useEffect(() => {
    if (!canHoldBefore) { setHoldingBefore(false); return; }
    const onDown = (e: KeyboardEvent) => {
      if (e.key !== "\\" || e.defaultPrevented || e.isComposing || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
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
  useLayoutContinuity(stageRef, activeId);
  const saved = session.workspaces.find((item) => item.id === activeId);
  const run = session.registry.get(activeId);
  const surfaceReady = hasRenderableSurface(session.code);
  const version = session.runVersion;
  const creating = run?.phase === "streaming" && run.kind === "create" && !run.preserved;
  const progress = useMemo(() => storyboardProgress(session.code), [session.code]);
  const cleanCode = useMemo(() => withoutRetiredPromotion(session.code), [session.code]);
  const boardAddress = useMemo(() => addressReader(cleanCode), [cleanCode]);
  const matrixBadge = useMemo(() => matrixBadgeSource(cleanCode), [cleanCode]);
  const headerProofCode = creating ? run?.code ?? session.code : session.code;
  const headerProof = useMemo(() => proveRedundantHeader(withoutRetiredPromotion(headerProofCode)), [headerProofCode]);
  useEffect(() => {
    const prevReady = prevReadyRef.current;
    prevReadyRef.current = surfaceReady;
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    if (!surfaceReady || !creating || reduced) {
      setBlueprintExiting(false);
      return;
    }
    if (!prevReady && surfaceReady) {
      setBlueprintExiting(true);
      const timer = window.setTimeout(() => setBlueprintExiting(false), 140);
      return () => window.clearTimeout(timer);
    }
  }, [surfaceReady, creating, activeId]);
  const proposal = hostContext?.proposal ?? null;
  const inlineQuoteImpact = proposal?.kind === "quotes" && saved?.status !== "locked" && !reviewing && !holdingBefore &&
    /^root = Surface\(\[decision\]\)$/m.test(session.code) &&
    /^decision = QuoteDecision\(\$quoteBook,/m.test(session.code) && !!readQuotes(session.code, session.liveState);
  const writable=!!saved && saved.status!=="locked" && !session.isStreaming && !reviewing && !holdingBefore &&
    (!proposal || proposal.status==="applied") && !hostContext?.sourcesCount;
  const host = useMemo<FormaHost>(() => ({
    inlineQuoteImpact,
    ...(writable ? localEditors(session,activeId,lang) : {}),
    workspaceId: activeId,
    lang,
    boardAddress,
    matrixBadge,
    headerProof,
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
  }), [activeId, version, saved?.status, saved?.run, saved?.scenarioId, saved?.title, progress, hostContext, writable, inlineQuoteImpact, boardAddress, matrixBadge, headerProof, lang]);
  const stopped = run?.phase === "stopped" && run.kind === "create";
  const canShowRequest = !!saved && !isPrivateWorkspace(saved) && !isPrivateWorkspace({ code: session.code });
  const interrupted = run?.phase === "error" || stopped ? run : saved?.run && run?.phase !== "streaming" ? saved.run : null;

  const editable = interrupted && saved && !session.code && !hostContext?.sourcesCount &&
    canShowRequest && canReviseRequest(saved,interrupted);

  const appliedManual = proposal?.status === "applied" && isManualProject(session.code);
  const hideDuplicatePlan = Boolean(proposal?.kind === "plan" && !showFullPlanViews && !appliedManual && !reviewing && !holdingBefore);
  const showImpactCard = Boolean(proposal && hostContext && !inlineQuoteImpact && !(proposal.kind === "plan" && showFullPlanViews));
  const simulatingInPlace = Boolean(
    proposal &&
    proposal.status === "preview" &&
    (["quotes", "ledger", "utility", "activity"].includes(proposal.kind) || (proposal.kind === "plan" && showFullPlanViews)) &&
    (proposal.nextCode || Object.keys(proposal.stateChanges).length > 0),
  );
  const showBefore = (holdingBefore || reviewing) && canHoldBefore && prevSnap !== null;
  const beforeCode = useMemo(
    () => (showBefore && prevSnap ? applyStateOverridesToCode(prevSnap.code, prevSnap.state) : ""),
    [prevSnap, showBefore],
  );
  const previewState = useMemo(
    () => simulatingInPlace && proposal ? { ...session.liveState, ...proposal.stateChanges }
      : Object.keys(session.liveState).length ? session.liveState : session.hydratedState,
    // Snapshot when replacing a renderer. Passing each token back resets in-progress edits and thrashes store.initialize.
    [session.renderKey, session.hydratedState, simulatingInPlace, proposal, host.readOnly],
  );
  const effectiveCode = useMemo(() => {
    if (!simulatingInPlace || !proposal) return session.code;
    return applyStateOverridesToCode(proposal.nextCode ?? session.code, previewState ?? {});
  }, [previewState, proposal, session.code, simulatingInPlace]);
  const readOnlyHost = useMemo(() => ({ ...host, tableEdit: undefined, reviewEdit: undefined, numericEdit: undefined, readOnly: true,
    boardAddress: addressReader(withoutRetiredPromotion(effectiveCode)),
    headerProof: proveRedundantHeader(withoutRetiredPromotion(effectiveCode)),
    matrixBadge: matrixBadgeSource(withoutRetiredPromotion(effectiveCode)) }), [host, effectiveCode]);
  const beforeHost = useMemo(() => ({ ...readOnlyHost, boardAddress: addressReader(withoutRetiredPromotion(beforeCode)),
    headerProof: proveRedundantHeader(withoutRetiredPromotion(beforeCode)),
    matrixBadge: matrixBadgeSource(withoutRetiredPromotion(beforeCode)) }),
    [readOnlyHost, beforeCode]);
  const effectiveRenderKey = simulatingInPlace && proposal
    ? `${session.renderKey}:sim:${proposal.id}:${proposal.kind === "plan" ? JSON.stringify(proposal.stateChanges) : ""}`
    : `${session.renderKey}:${host.readOnly ? "locked" : "active"}`;
  // A read-only ProjectPlan has its own fieldset, allowing navigation across views.
  const staticSurface = (code: string) => !/^\s*\w+\s*=\s*ProjectPlan\(/m.test(code);

  function acceptsSource(event: DragEvent<HTMLDivElement>): boolean {
    if (event.defaultPrevented || localDrag.current) return false;
    const types = event.dataTransfer.types;
    return Boolean((onDropFiles && types.includes("Files")) || (onDropText && types.includes("text/plain")));
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    if (!acceptsSource(event)) return;
    event.preventDefault();
    setDragOver(false);
    if (event.dataTransfer.files.length > 0 && onDropFiles) {
      onDropFiles(event.dataTransfer.files);
      return;
    }
    const text = event.dataTransfer.getData("text/plain").trim();
    if (text && onDropText) onDropText(text);
  }

  const notifyLocked = () => {
    const now = Date.now();
    if (now - lockedNoticeRef.current < 1800) return;
    lockedNoticeRef.current = now;
    session.notify(lang === "fr" ? "Espace verrouillé · Déverrouille-le pour modifier." : "Space is locked · Unlock to make changes.");
  };
  const lockPassive = Boolean(host.readOnly && !reviewing && !holdingBefore && !simulatingInPlace);
  return (
    <SurfaceErrorBoundary resetKey={session.renderKey} lang={lang}>
      {interrupted ? (
        <RunNotice key={activeId + ":" + interrupted.startedAt} owner={{ id:activeId, startedAt:interrupted.startedAt }}
          prompt={interrupted.prompt} lang={lang} failure={run?.error} failureType={run?.errorType} failed={run?.phase === "error"} stopped={stopped}
          onRelaunch={() => session.relaunchWorkspace(activeId)} onKeep={() => session.keepWorkspace(activeId)} canKeep={surfaceReady}
          preserved={run?.preserved === true || run?.kind === "refine"} onConnectKey={onOpenConnectLive}
          onBuildLocal={!surfaceReady && interrupted.prompt ? () => void session.runSurface({ prompt: interrupted.prompt, workspaceId: activeId, pushHistory: false, instantStarter: true, localOnly: !canShowRequest || saved?.localOnly, submittedHomePrompt: interrupted.prompt }) : undefined}
          onEdit={editable && session.mode === "live" ? text => session.relaunchWorkspace(activeId,{
            original:interrupted.prompt, startedAt:interrupted.startedAt, text,
          }) : undefined}/>
      ) : null}
      <div
        ref={stageRef}
        onClickCapture={onClickCapture}
        onPointerDownCapture={(e) => { if (lockPassive && isLockedControl(e.target)) notifyLocked(); }}
        onKeyDownCapture={(e) => { if (lockPassive && (e.key === "Enter" || e.key === " " || e.key.startsWith("Arrow")) && isLockedControl(e.target)) notifyLocked(); }}
        onDragStartCapture={() => { localDrag.current = true; }}
        onDragEndCapture={() => { localDrag.current = false; setDragOver(false); }}
        onDragOver={(e) => { if (acceptsSource(e)) { e.preventDefault(); setDragOver(true); } }}
        onDragLeave={(e) => { if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDragOver(false); }}
        onDrop={handleDrop}
        data-holding-before={showBefore ? "true" : "false"}
        data-building={(creating && surfaceReady) || undefined}
        data-refining={run?.phase === "streaming" && run.kind === "refine" ? "true" : undefined}
        data-mode={host.readOnly ? "locked" : isPlanBWorkspace(saved) ? "plan-b" : "live"}
        data-ink={workspaceInk({ id: activeId, scenarioId: saved?.scenarioId, code: saved?.code || session.code, ink: saved?.ink })}
        className={`relative min-w-0 ${dragOver ? "forma-focus-glow rounded-[18px] ring-2 ring-[var(--focus-ring-edge)] shadow-[var(--focus-ring-glow)]" : ""}`}
      >
        {surfaceReady ? <ToolThemeBackdrop title={saved?.title} code={effectiveCode || saved?.code || session.code} scenarioId={saved?.scenarioId} /> : null}
        {showBefore && <div className="fs-before relative z-[1]">
          <span>{lang === "fr" ? "Version précédente" : "Previous version"}</span>
          {reviewing && <button type="button" className="fs-return forma-press" data-testid="space-return-current" onClick={onEndReview}>
            <ArrowLeft size={14}/>{lang === "fr" ? "Revenir à maintenant" : "Back to current"}
          </button>}
        </div>}
        {showImpactCard && proposal && hostContext && !showBefore ? (
          <div className={`relative z-[1] ${hideDuplicatePlan ? "p-3 sm:p-5" : "border-b border-[var(--line)] p-3 sm:p-4"}`}>
            {proposal.kind === "plan" && !appliedManual ? (
              <ImpactPlanBar proposal={proposal} briefQuote={hostContext.briefQuote} targetDate={hostContext.targetDate}
                onPreview={hostContext.previewImpact} onApply={hostContext.applyImpact} onRevert={hostContext.revertImpact}
                onUndo={hostContext.undoAppliedImpact} onSavePlanB={hostContext.keepAsPlanB} onRecalculate={hostContext.recalculateImpact}
                onToggleParallel={hostContext.toggleParallel} onSetParallelOverlap={hostContext.setParallelOverlap}
                onInspectProvenance={hostContext.inspectProvenance} onInspectBrief={() => hostContext.openSource(hostContext.briefSourceId)} />
            ) : (
              <ImpactGenericCard proposal={proposal} onPreview={hostContext.previewImpact} onApply={hostContext.applyImpact}
                onRevert={hostContext.revertImpact} onUndo={hostContext.undoAppliedImpact} onSavePlanB={hostContext.keepAsPlanB}
                onRecalculate={hostContext.recalculateImpact} onInspectProvenance={hostContext.inspectProvenance}
                onResolveChoice={(c) => hostContext.resolveAmbiguity({ taskId: c.taskId, daysDelta: c.daysDelta, endDateIso: c.endDateIso })} />
            )}
          </div>
        ) : null}

        <div className="relative grid min-w-0">
          {!surfaceReady && interrupted ? null : (!surfaceReady || blueprintExiting) ? (
            <GenerationBlueprint key={activeId} exiting={surfaceReady} onContinueElsewhere={session.openNewHome} lang={lang} phase={session.streamPhase} isStreaming={session.isStreaming} prompt={canShowRequest ? session.activePrompt || saved?.prompt || "" : ""} partialCode={session.code} hasFirstChunk={session.metrics.linesReceived > 0} linesReceived={session.metrics.linesReceived} />
          ) : null}
          {surfaceReady ? (
            <>
              {showBefore && prevSnap ? (
                <fieldset disabled={staticSurface(beforeCode)} className="relative z-[1] min-w-0" data-testid="hold-before-surface">
                  <FormaHostContext.Provider value={beforeHost}>
                    <Renderer key={`${session.renderKey}:hold-before`} response={withoutRetiredPromotion(beforeCode)} library={formaLibrary}
                      isStreaming={false} initialState={prevSnap.state} publishObservability={false} onAction={() => undefined} onStateUpdate={() => undefined} />
                  </FormaHostContext.Provider>
                </fieldset>
              ) : null}
              <fieldset disabled={((simulatingInPlace && !inlineQuoteImpact) || host.readOnly) && staticSurface(effectiveCode)}
                className={hideDuplicatePlan || showBefore ? "hidden" : "relative z-[1] min-w-0"}>
                <PatchHighlightProvider patchedSymbols={session.patchedSymbols} pulseKey={session.patchPulseKey}>
                  <FormaHostContext.Provider value={simulatingInPlace ? readOnlyHost : host}>
                    <Renderer
                      key={effectiveRenderKey} response={withoutRetiredPromotion(effectiveCode)} library={formaLibrary}
                      isStreaming={Boolean(creating || session.isStreaming)} initialState={previewState} publishObservability={false}
                      onAction={simulatingInPlace || creating ? () => undefined : host.readOnly ? () => notifyLocked() : session.handleAction}
                      onStateUpdate={simulatingInPlace ? () => undefined : host.readOnly ? () => notifyLocked() : onStateUpdate}
                      onParseResult={session.handleParseResult} onError={session.handleErrors}
                    />
                  </FormaHostContext.Provider>
                </PatchHighlightProvider>
              </fieldset>
            </>
          ) : null}
          {surfaceReady ? <StreamTailGhost active={creating} prompt={canShowRequest ? session.activePrompt : ""} code={session.code} /> : null}
        </div>
      </div>
    </SurfaceErrorBoundary>
  );
}
