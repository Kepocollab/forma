import { runThemeWave } from "@/components/studio/themeWave";
import { SpacePulseBar } from "@/components/studio/SpacePulseBar";
import { useStudioTravel } from "@/components/studio/creationMotion";
import { useStudioHome } from "@/hooks/useStudioHome";
import { isPrivateWorkspace } from "@/engine/workspaceStore";
import { isManualProject } from "@/plan/manualProject";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dockIntent } from "@/components/dock/dockIntent";
import { composerDrafts, stripPastedOffer, watchCorrection } from "@/engine/composerDrafts";
import { FieldScope, FieldQuery } from "@/components/dock/FieldQuery";
import { CommandDock } from "@/components/CommandDock";
import { ContextOverlays, buildComposerProps, handleContextPaste } from "@/components/ContextOverlays";
import { SourceAttachButton, SourceComposerBar } from "@/components/context";
import { HomeCanvas } from "@/components/HomeCanvas";
import { LiveBanner } from "@/components/LiveBanner";
import { SurfaceStage } from "@/components/SurfaceStage";
import { TopBar } from "@/components/TopBar";
import { hasRenderableSurface } from "@/engine/transport";
import { deriveWorkspaceVerdict } from "@/engine/workspaceVerdict";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { useContextWorkspace } from "@/hooks/useContextWorkspace";
import { useSmartSelection } from "@/hooks/useSmartSelection";
import { createWorkspaceItemsSelector, type WorkspaceItemsSelector } from "@/hooks/workspaceItems";
import { useFormaSession } from "@/hooks/useFormaSession";
import { withRunState } from "@/hooks/workspaceRunItems";
import "@/openui/encres.css";
import "@/openui/components/geography/geography.css";
import "@/components/studio/instrumentPin.css";

const OpenUiInspector = lazy(() => import("@/components/OpenUiInspector").then((m) => ({ default: m.OpenUiInspector })));
const CompareModal = lazy(() => import("@/components/CompareModal").then((m) => ({ default: m.CompareModal })));
const LiveConnectModal = lazy(() => import("@/components/LiveConnectModal").then((m) => ({ default: m.LiveConnectModal })));
const CommandPalette = lazy(() => import("@/components/studio/CommandPalette").then((m) => ({ default: m.CommandPalette })));

type Theme = "light" | "dark";

function readInitialTheme(): Theme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function App() {
  const [theme, setTheme] = useState<Theme>(readInitialTheme);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorMounted, setInspectorMounted] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [connectMounted, setConnectMounted] = useState(false);
  const [connectDirectKey, setConnectDirectKey] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareMounted, setCompareMounted] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMounted, setPaletteMounted] = useState(false);

  const session = useFormaSession();
  const ctx = useContextWorkspace(session);
  useEffect(() => {
    document.documentElement.lang = ctx.lang;
    document.title = ctx.lang === "fr" ? "Forma — Mes espaces" : "Forma — Build Live Tools";
  }, [ctx.lang]);
  const selection = useSmartSelection(session.activeWorkspaceId);
  const [, setInspectorStateTick] = useState(0);
  const inspectorOpenRef = useRef(inspectorOpen);
  inspectorOpenRef.current = inspectorOpen;
  const clearToast = session.clearToast;
  useEffect(() => {
    if (inspectorOpen) setInspectorMounted(true);
    if (connectOpen) setConnectMounted(true);
    if (compareOpen) setCompareMounted(true);
    if (paletteOpen) setPaletteMounted(true);
    if (compareOpen || connectOpen || paletteOpen) clearToast();
  }, [inspectorOpen, connectOpen, compareOpen, paletteOpen, clearToast]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const target = event.target instanceof HTMLElement ? event.target : null;
      const editing = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable));
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && !event.isComposing && key === "k") {
        if (event.defaultPrevented) return;
        if (!paletteOpen && (compareOpen || connectOpen || document.querySelector('[aria-modal="true"]'))) return;
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (!event.metaKey && !event.ctrlKey && !event.altKey && !event.isComposing && event.key === "/" && !editing) {
        if (event.defaultPrevented || paletteOpen || compareOpen || connectOpen || document.querySelector('[aria-modal="true"]')) return;
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (compareOpen || connectOpen || paletteOpen || event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      if (editing && target?.tagName !== "SELECT") return;
      if (event.altKey && !event.metaKey && !event.ctrlKey && (key === "[" || key === "]")) {
        const list = session.workspaces;
        if (list.length < 2) return;
        event.preventDefault();
        const idx = list.findIndex((w) => w.id === session.activeWorkspaceId);
        const next = list[((idx < 0 ? 0 : idx) + (key === "]" ? 1 : -1) + list.length) % list.length];
        if (next) session.selectWorkspace(next.id);
        return;
      }
      if (session.showHome || (!event.metaKey && !event.ctrlKey)) return;
      if (key === "z" && !event.shiftKey) { event.preventDefault(); session.undo(); }
      else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); session.redo(); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [compareOpen, connectOpen, paletteOpen, session]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
    try { localStorage.setItem("forma-theme", theme); } catch { /* ignore */ }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    const next: Theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    runThemeWave(next, () => setTheme(next));
  }, []);
  // Sync only the inspector code prop with live $state (never Renderer hydratedState/initialState).
  const handleStateUpdate = useCallback((snapshot: Record<string, unknown>) => {
    session.handleStateUpdate(snapshot);
    if (inspectorOpenRef.current) setInspectorStateTick((n) => n + 1);
  }, [session]);
  const closeConnect = useCallback(() => setConnectOpen(false), []);
  const closeCompare = useCallback(() => setCompareOpen(false), []);
  const handleSubmitPrompt = useCallback(
    (prompt: string) => {
      const refine = session.code.length > 0;
      const owner = session.activeWorkspaceId;
      const draft = composerDrafts.correction(owner);
      const previous = session.registry.get(owner)?.requestId;
      if (refine && selection.items.length && session.mode==="live") { session.change.propose(selection.decoratePrompt(prompt),"edit"); return "preserve" as const; }
      const result = ctx.submitPromptWithSources(refine ? selection.decoratePrompt(prompt) : prompt, refine);
      if (result === "local") composerDrafts.completeCorrection(owner, draft);
      const run = session.registry.get(owner);
      if (result === "stream" && run && run.requestId !== previous) watchCorrection(session.registry, composerDrafts, owner, draft, run);
      if (result !== "preserve" && selection.items.length > 0) selection.clear();
      return result;
    },
    [ctx, selection, session.activeWorkspaceId, session.code.length, session.registry,session.change,session.mode],
  );

  const sharedComposer = useMemo(() => buildComposerProps(ctx), [ctx]);

  const handleReset = useCallback(() => session.resetSurface(), [session]);
  const [selectWorkspaceItems] = useState<WorkspaceItemsSelector>(() => createWorkspaceItemsSelector((ws) => deriveWorkspaceVerdict(ws).pill));
  const workspaceItems = useMemo(
    () => withRunState(selectWorkspaceItems(session.workspaces), session.workspaces, session.registry),
    // runVersion re-derives tab run states when any workspace's run changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session.workspaces, selectWorkspaceItems, session.runVersion],
  );
  const [review, setReview] = useState<"before" | "plan" | null>(null);
  useEffect(() => setReview(null), [session.activeWorkspaceId, session.showHome, ctx.activeProposal?.id]);
  const home = useStudioHome(session, workspaceItems, ctx.lang);
  const travel = useStudioTravel(session.showHome ? "" : session.activeWorkspaceId);
  const canCompare = session.workspaces.length >= 2; const active = session.workspaces.find((w) => w.id === session.activeWorkspaceId);
  const local = Boolean(active && isPrivateWorkspace(active));
  const surfaceReady = hasRenderableSurface(session.code);

  return (
    <FieldScope session={session} lang={ctx.lang} allowReference={ctx.activeRecord?.hasPrivateSources===false}>
    <div className="flex h-dvh flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--fg)]">
      <div className="forma-arrive-top shrink-0">
        <TopBar
          session={session} source={ctx.hostContext} spaces={{ items: workspaceItems, activeId: session.activeWorkspaceId,
            onSelect: session.selectWorkspace, onRename: session.renameWorkspace, onRetry: session.relaunchWorkspace }}
          onLanguage={ctx.toggleLanguage} onShowBefore={!ctx.activeProposal || ctx.activeProposal.status === "applied" ? () => setReview("before") : undefined}
          onChangeViews={ctx.activeProposal?.kind === "plan" && !(ctx.activeProposal.status === "applied" && isManualProject(session.code))
            ? () => setReview(review === "plan" ? null : "plan") : undefined}
          showFullPlan={review === "plan"} theme={theme} onToggleTheme={toggleTheme}
          inspectorOpen={inspectorOpen} onToggleInspector={() => setInspectorOpen((open) => !open)}
          isStreaming={session.isStreaming} onReset={handleReset}
          canReset={session.code.length > 0 && !session.showHome && !local && active?.status !== "locked"}
          summaryOnly={local} mode={session.mode} liveAvailable={session.liveStatus.available} canCompare={canCompare}
          onFork={surfaceReady ? () => session.duplicateWorkspace(session.activeWorkspaceId) : undefined}
          onOpenCompare={() => { session.flushPendingSave(); setCompareOpen(true); }}
          onOpenConnectLive={() => { setConnectDirectKey(false); setConnectOpen(true); }}
          onExport={session.exportActiveWorkspace} onImportOpenUi={session.importOpenUiSnapshot}
          showHome={session.showHome} onLogoClick={()=>{ travel.back(); session.openNewHome(); }} lang={ctx.lang}
          paletteOpen={paletteOpen} onOpenPalette={() => setPaletteOpen(true)}
        />
      </div>

      <div ref={travel.stage} className="forma-arrive-stage min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <main className="forma-main-stage mx-auto w-full max-w-[1220px] px-3.5 py-2.5 sm:px-6 sm:py-3">
          <LiveBanner lang={ctx.lang} mode={session.mode} liveStatus={session.liveStatus}
            liveError={session.registry.get(session.activeWorkspaceId)?.phase === "error" ? null : session.liveError}
            onDismissError={session.clearLiveError} onOpenConnectLive={() => { setConnectDirectKey(true); setConnectOpen(true); }}
            onSwitchToInstant={() => { session.setMode("instant"); if (!surfaceReady) session.openNewHome(); }} />

          {session.showHome ? (
            <HomeCanvas
              onSubmitPrompt={(prompt) => { travel.open(); ctx.submitPromptWithSources(prompt, false); }}
              isStreaming={false} lang={ctx.lang} recentWorkspaces={home.previews}
              offline={session.mode === "instant"} onUseAI={() => session.setMode("live")}
              onSelectRecent={id=>{ travel.open(id); session.selectWorkspace(id); }}
              onRemoveRecent={session.removeWorkspace}
              onCreate={home.create} onCompareManual={ctx.compareManual}
              sourceSlot={{ issue: ctx.sourceIssue, clearIssue: ctx.clearIssue, composer: sharedComposer,
                onWorkingCopy: preserve => { travel.open(); ctx.openWorkingCopy(preserve); }, onPasteImageBytes: ctx.onPasteImageBytes, onOfferPlainText: ctx.setPastedOffer, onOpenMention: () => ctx.setMentionOpen(true) }}
            />
          ) : null}

          {!session.showHome && surfaceReady && !session.isStreaming && active ? (
            <SpacePulseBar workspace={active} workspaces={session.workspaces} note={session.decisionNote} lang={ctx.lang}
              onSaveNote={session.updateWorkspaceNote} onFork={() => session.duplicateWorkspace(active.id)}
              onCompare={() => { session.flushPendingSave(); setCompareOpen(true); }} onToggleLock={() => session.toggleWorkspaceStatus(active.id)} />
          ) : null}
          {!session.showHome ? (
            <SurfaceStage session={session} onStateUpdate={handleStateUpdate} hostContext={ctx.hostContext} lang={ctx.lang}
              onDropFiles={ctx.onAddFiles} onDropText={(text) => ctx.onPasteTextAsSource(text)} showFullPlanViews={review === "plan"}
              reviewing={review === "before"} onEndReview={() => setReview(null)} onClickCapture={selection.handleSurfaceClickCapture}
              onOpenConnectLive={() => { setConnectDirectKey(true); setConnectOpen(true); }} />
          ) : null}
        </main>
      </div>

      {inspectorMounted ? <Suspense fallback={null}>
        <OpenUiInspector lang={ctx.lang} summaryOnly={local} open={inspectorOpen} onClose={() => setInspectorOpen(false)}
          code={inspectorOpen ? applyStateOverridesToCode(session.code, session.liveState) : session.code}
          isStreaming={session.isStreaming} metrics={session.metrics} parseErrors={session.parseErrors} highlightedLines={session.highlightedLines} />
      </Suspense> : null}

      {!session.showHome && (session.isStreaming || surfaceReady) ? (
      <div className="forma-arrive-dock shrink-0">
        <FieldQuery session={session} lang={ctx.lang}>
        <CommandDock key={session.activeWorkspaceId} workspaceId={session.activeWorkspaceId} intent={dockIntent(session.code, ctx.lang, session.mode)}
          onSubmitPrompt={handleSubmitPrompt} isStreaming={session.isStreaming} onStop={session.stop} mode={session.mode} canRefine={surfaceReady}
          partial={surfaceReady && session.isStreaming && session.registry.get(session.activeWorkspaceId)?.kind === "create"}
          patchCount={session.patchCount} streamPhase={session.streamPhase} onDropFiles={ctx.onAddFiles}
          onAtTrigger={() => ctx.setMentionOpen(true)} onPasteInput={(e) => handleContextPaste(ctx, e)}
          sourceAttachButton={<SourceAttachButton lang={ctx.lang} isHome={false} onAddFiles={ctx.onAddFiles} onOpenPasteModal={() => ctx.setPasteModalOpen(true)} onOpenWorkspaceMention={() => ctx.setMentionOpen(true)} />}
          sourceTray={<SourceComposerBar {...sharedComposer} sources={[]} excerpts={[]} suggestedAction={null} isHome={false} onConvertPastedToSource={() => {
            const owner = session.activeWorkspaceId;
            const next = stripPastedOffer(composerDrafts.correction(owner).text, ctx.pastedOffer);
            if (next === null) { session.notify(ctx.lang === "fr" ? "Le texte a changé. Recolle le passage à joindre." : "The text changed. Paste the passage again to attach it."); return; }
            if (ctx.convertPastedOffer()) composerDrafts.setCorrection(owner, next);
          }}/>}
          lang={ctx.lang} selectedCount={selection.items.length} onClearSelection={selection.clear} />
        </FieldQuery>
      </div>
      ) : null}

      {connectMounted ? <Suspense fallback={null}>
        <LiveConnectModal lang={ctx.lang} open={connectOpen} isLiveMode={session.mode === "live"} liveAvailable={session.liveStatus.available}
          startWithKeyForm={connectDirectKey} onUseOfflineInstant={() => session.setMode("instant")} onSwitchToLive={() => session.setMode("live")}
          connected={session.liveStatus.source === "browser" || session.liveStatus.source === "session"} onClose={closeConnect}
          onConnect={(config) => session.connectLiveKey(config, ctx.lang)} onDisconnect={() => void session.disconnectLiveKey(ctx.lang)}
          defaultProvider={session.liveStatus.provider === "openai-compatible" ? "openai-compatible" : "openui-gateway"}
          defaultModel={session.liveStatus.available ? session.liveStatus.model : undefined} />
      </Suspense> : null}

      {compareMounted ? <Suspense fallback={null}>
        <CompareModal
          open={compareOpen} workspaces={session.workspaces} activeId={session.activeWorkspaceId} lang={ctx.lang} onClose={closeCompare}
          onSelect={(id) => { session.selectWorkspace(id); setCompareOpen(false); }} onCreateVariant={session.duplicateWorkspace}
        />
      </Suspense> : null}

      {paletteMounted ? <Suspense fallback={null}>
        <CommandPalette
          open={paletteOpen} lang={ctx.lang} theme={theme} showHome={session.showHome} isStreaming={session.isStreaming}
          inspectorOpen={inspectorOpen} workspaces={session.workspaces} activeWorkspaceId={session.activeWorkspaceId}
          onClose={() => setPaletteOpen(false)}
          onOpenSpace={(id) => { travel.open(id); session.selectWorkspace(id); }}
          onCreateStarter={(id) => home.create(id)}
          onBuildPrompt={(prompt) => { if (session.showHome) { travel.open(); ctx.submitPromptWithSources(prompt, false); } else void session.runSurface({ prompt, pushHistory: false }); }}
          onFork={surfaceReady ? () => session.duplicateWorkspace(session.activeWorkspaceId) : undefined}
          onCompare={canCompare ? () => { session.flushPendingSave(); setCompareOpen(true); } : undefined}
          onToggleLock={active && !session.showHome ? () => session.toggleWorkspaceStatus(active.id) : undefined}
          onToggleTheme={toggleTheme} onToggleLanguage={ctx.toggleLanguage}
          onToggleInspector={!session.showHome ? () => setInspectorOpen((open) => !open) : undefined}
        />
      </Suspense> : null}

      <ContextOverlays ctx={ctx} onSelectWorkspace={session.selectWorkspace} />

      {session.toast && !compareOpen && !connectOpen && !paletteOpen ? (
        <div className="forma-toast-anchor pointer-events-none fixed inset-x-0 bottom-[76px] z-40 flex justify-center px-4">
          <div key={session.toast.id} role="status" aria-live="polite" data-testid="forma-toast"
            className="forma-reveal forma-glass-popover pointer-events-auto flex max-w-full items-center gap-2 rounded-full border border-[var(--line-strong)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--fg)]">
            <span className="truncate">{session.toast.message}</span>
            {session.toast.undoable ? <button type="button" data-testid="forma-toast-undo" onClick={() => session.undo()} className="forma-press forma-ghost shrink-0 rounded-full px-1.5 text-[12px] font-semibold text-[var(--signal-ink)]">{ctx.lang === "fr" ? "Annuler" : "Undo"}</button> : null}
          </div>
        </div>
      ) : null}
    </div>
    </FieldScope>
  );
}
