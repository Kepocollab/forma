import { runThemeWave } from "@/components/studio/themeWave";
import { useStudioTravel } from "@/components/studio/creationMotion";
import { useHomeToday } from "@/hooks/useHomeToday";
import { useStudioHome } from "@/hooks/useStudioHome";
import { useAppShortcuts, useCommandPaletteActions, useDockHeight, useIdlePrefetch } from "@/hooks/useCommandPaletteActions";
import { FormaToast, type FormaToastData } from "@/components/studio/FormaToast";
import { isPrivateWorkspace } from "@/engine/workspaceStore";
import { DEFAULT_GATEWAY_MODELS } from "@/engine/liveShared";
import { isManualProject } from "@/plan/manualProject";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dockIntent } from "@/components/dock/dockIntent";
import { composerDrafts, stripPastedOffer, watchCorrection } from "@/engine/composerDrafts";
import { FieldScope, FieldQuery } from "@/components/dock/FieldQuery";
import { CommandDock } from "@/components/CommandDock";
import { ContextOverlays, buildComposerProps, handleContextPaste } from "@/components/ContextOverlays";
import { SourceAttachButton, SourceComposerBar } from "@/components/context";
import { HomeCanvas, type HomeSourceProps } from "@/components/HomeCanvas";
import { LiveBanner } from "@/components/LiveBanner";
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
import "@/components/studio/instrumentPin.css";
import { triggerPhenix } from "@/components/companion/phenix/phenixTrigger";
import { SavedCreationsHost } from "@/components/creations/SavedFolderModal";
import type { SavedCreation } from "@/storage/savedCreations";

const loadSurfaceStage = () => import("@/components/SurfaceStage");
const SurfaceStage = lazy(() => loadSurfaceStage().then((m) => ({ default: m.SurfaceStage })));
const OpenUiInspector = lazy(() => import("@/components/OpenUiInspector").then((m) => ({ default: m.OpenUiInspector })));
const CompareModal = lazy(() => import("@/components/CompareModal").then((m) => ({ default: m.CompareModal })));
const LiveConnectModal = lazy(() => import("@/components/LiveConnectModal").then((m) => ({ default: m.LiveConnectModal })));
const CommandPalette = lazy(() => import("@/components/studio/CommandPalette").then((m) => ({ default: m.CommandPalette })));
const WindowsDesktopStage = lazy(() => import("@/desktop/WindowsDesktopStage").then((m) => ({ default: m.WindowsDesktopStage })));
const OutilsShowcaseStage = lazy(() => import("@/components/studio/OutilsShowcaseStage").then((m) => ({ default: m.OutilsShowcaseStage })));
const MonidMockupsStage = lazy(() => import("@/components/studio/MonidMockupsStage").then((m) => ({ default: m.MonidMockupsStage })));

type Theme = "light" | "dark";
const readInitialTheme = (): Theme => (typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light");

export function App() {
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  if (params?.get("qa-monid") === "1") return <Suspense fallback={null}><MonidMockupsStage /></Suspense>;
  return params?.get("qa-outils") === "1" ? <Suspense fallback={null}><OutilsShowcaseStage /></Suspense> : <MainApp />;
}
function MainApp() {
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
  const [desktopMode, setDesktopMode] = useState(false); const [desktopSkipBurn, setDesktopSkipBurn] = useState(false); const [desktopAvatarMounted, setDesktopAvatarMounted] = useState(false);
  const [desktopPrompt, setDesktopPrompt] = useState<{ id: number; prompt: string; origin: { x: number; y: number } } | null>(null);
  const [desktopCreation, setDesktopCreation] = useState<SavedCreation | null>(null); const [quotesTrigger, setQuotesTrigger] = useState(0);
  const [toastNotice, setToastNotice] = useState<FormaToastData | null>(null);
  const toastSeqRef = useRef(0);

  const session = useFormaSession();
  const ctx = useContextWorkspace(session);
  useEffect(() => { document.documentElement.lang = ctx.lang; document.title = "Forma"; }, [ctx.lang]);
  const selection = useSmartSelection(session.activeWorkspaceId);
  const [, setInspectorStateTick] = useState(0);
  const inspectorOpenRef = useRef(inspectorOpen);
  inspectorOpenRef.current = inspectorOpen;
  const dockWrapRef = useRef<HTMLDivElement | null>(null);
  const clearToast = session.clearToast;
  const clearToastRef = useRef(clearToast);
  clearToastRef.current = clearToast;
  const sessionUndoRef = useRef(session.undo);
  sessionUndoRef.current = session.undo;
  const dismissToast = useCallback(() => { setToastNotice(null); clearToastRef.current(); }, []);
  const pushToast = useCallback((message: string, undoable?: boolean, onUndo?: () => void, durationMs?: number, modelId?: string) => {
    setToastNotice({ id: ++toastSeqRef.current, message, modelId, undoable: Boolean(undoable && onUndo), durationMs: durationMs ?? (undoable ? 5000 : 2800), onUndo: onUndo ? () => { setToastNotice(null); onUndo(); } : undefined });
  }, []);
  useEffect(() => { setToastNotice(null); }, [session.activeWorkspaceId, session.showHome]);
  useEffect(() => { if (session.toast) pushToast(session.toast.message, session.toast.undoable, session.toast.undoable ? () => sessionUndoRef.current() : undefined); }, [session.toast, pushToast]);
  useEffect(() => {
    const onNotify = (event: Event) => {
      const d = (event as CustomEvent<{ message?: string; undoable?: boolean; durationMs?: number; onUndo?: () => void; modelId?: string }>).detail;
      if (d?.message) pushToast(d.message, d.undoable, d.onUndo, d.durationMs, d.modelId);
    };
    window.addEventListener("forma:notify", onNotify);
    return () => window.removeEventListener("forma:notify", onNotify);
  }, [pushToast]);
  useEffect(() => {
    if (inspectorOpen) setInspectorMounted(true);
    if (connectOpen) setConnectMounted(true);
    if (compareOpen) setCompareMounted(true);
    if (paletteOpen) setPaletteMounted(true);
    if (compareOpen || connectOpen || paletteOpen) { setToastNotice(null); clearToast(); }
  }, [inspectorOpen, connectOpen, compareOpen, paletteOpen, clearToast]);

  useIdlePrefetch(!session.showHome, loadSurfaceStage);

  const togglePalette = useCallback(() => setPaletteOpen((open) => !open), []);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  useAppShortcuts({ session, compareOpen, connectOpen, paletteOpen, onTogglePalette: togglePalette, onOpenPalette: openPalette });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
    try { localStorage.setItem("forma-theme", theme); } catch { /* ignore */ }
  }, [theme]);

  const toggleTheme = useCallback(() => { const next: Theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; runThemeWave(next, () => setTheme(next)); }, []);
  const handleStateUpdate = useCallback((snapshot: Record<string, unknown>) => {
    session.handleStateUpdate(snapshot);
    if (inspectorOpenRef.current) setInspectorStateTick((n) => n + 1);
  }, [session]);
  const closeConnect = useCallback(() => setConnectOpen(false), []); const closeCompare = useCallback(() => setCompareOpen(false), []); const closePalette = useCallback(() => setPaletteOpen(false), []);
  const toggleInspector = useCallback(() => setInspectorOpen((open) => !open), []); const requestQuotes = useCallback(() => setQuotesTrigger((k) => k + 1), []);
  const openCompare = useCallback(() => { session.flushPendingSave(); setCompareOpen(true); }, [session]); const openConnect = useCallback(() => { setConnectDirectKey(false); setConnectOpen(true); }, []);
  const clearDesktopPrompt = useCallback(() => setDesktopPrompt(null), []); const clearDesktopCreation = useCallback(() => setDesktopCreation(null), []);
  const launchDesktopPrompt = useCallback((prompt: string, origin: { x: number; y: number }) => {
    void import("@/desktop/fx/burnDirector").then((fx) => fx.igniteBurn("reveal", origin.x, origin.y));
    setDesktopSkipBurn(false); setDesktopPrompt({ id: Date.now(), prompt, origin }); setDesktopMode(true);
  }, []);
  const launchDesktopCreation = useCallback((creation: SavedCreation) => {
    setDesktopSkipBurn(true); setDesktopCreation(creation); setDesktopMode(true);
  }, []);

  const handleSubmitPrompt = useCallback((prompt: string) => {
    const refine = session.code.length > 0;
    const owner = session.activeWorkspaceId;
    const draft = composerDrafts.correction(owner);
    const dayCommand: { prompt: string; handled?: boolean } = { prompt };
    window.dispatchEvent(new CustomEvent("forma:day-command", { detail: dayCommand }));
    if (dayCommand.handled) {
      composerDrafts.completeCorrection(owner, draft);
      if (selection.items.length > 0) selection.clear();
      return "local" as const;
    }
    const previous = session.registry.get(owner)?.requestId;
    if (refine && selection.items.length && session.mode === "live") { session.change.propose(selection.decoratePrompt(prompt), "edit"); return "preserve" as const; }
    const result = ctx.submitPromptWithSources(refine ? selection.decoratePrompt(prompt) : prompt, refine);
    if (result === "local") composerDrafts.completeCorrection(owner, draft);
    const run = session.registry.get(owner);
    if (result === "stream" && run && run.requestId !== previous) watchCorrection(session.registry, composerDrafts, owner, draft, run);
    if (result !== "preserve" && selection.items.length > 0) selection.clear();
    return result;
  }, [ctx, selection, session.activeWorkspaceId, session.code.length, session.registry, session.change, session.mode]);

  const sharedComposer = useMemo(() => buildComposerProps(ctx), [ctx]);
  const handleReset = useCallback(() => session.resetSurface(), [session]);
  const [selectWorkspaceItems] = useState<WorkspaceItemsSelector>(() => createWorkspaceItemsSelector((ws) => deriveWorkspaceVerdict(ws).pill));
  const workspaceItems = useMemo(
    () => withRunState(selectWorkspaceItems(session.workspaces), session.workspaces, session.registry),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session.workspaces, selectWorkspaceItems, session.runVersion],
  );
  const [review, setReview] = useState<"before" | "plan" | null>(null);
  useEffect(() => setReview(null), [session.activeWorkspaceId, session.showHome, ctx.activeProposal?.id]);
  const home = useStudioHome(session, ctx.lang);
  // Seeding still runs on first visit: the three sample morning spaces become the real background previews.
  useHomeToday(session, ctx.lang);
  const travel = useStudioTravel(session.showHome ? "" : session.activeWorkspaceId);
  const homeSources: HomeSourceProps = { issue: ctx.sourceIssue, clearIssue: ctx.clearIssue, composer: sharedComposer,
    onWorkingCopy: (preserve: boolean) => { travel.open(); ctx.openWorkingCopy(preserve); }, onPasteImageBytes: ctx.onPasteImageBytes, onOfferPlainText: ctx.setPastedOffer, onOpenMention: () => ctx.setMentionOpen(true) };
  const canCompare = session.workspaces.length >= 2;
  const active = session.workspaces.find((w) => w.id === session.activeWorkspaceId);
  const local = Boolean(active && isPrivateWorkspace(active));
  const surfaceReady = hasRenderableSurface(session.code);
  const canReset = session.code.length > 0 && !session.showHome && !local && active?.status !== "locked";
  const showDock = !session.showHome && (session.isStreaming || surfaceReady);
  useDockHeight(dockWrapRef, showDock, session.activeWorkspaceId);

  const paletteProps = useCommandPaletteActions({
    session, ctx, home, travel, theme, paletteOpen, inspectorOpen, surfaceReady, canCompare, canReset, active,
    onClosePalette: closePalette, onOpenCompare: openCompare, onOpenConnect: openConnect,
    onToggleTheme: toggleTheme, onToggleInspector: toggleInspector, onRequestQuotes: requestQuotes,
  });
  const liveModels = session.liveStatus.models.length ? session.liveStatus.models : DEFAULT_GATEWAY_MODELS;

  return (
    <FieldScope session={session} lang={ctx.lang} allowReference={ctx.activeRecord?.hasPrivateSources === false}>
    <div className="flex h-dvh flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--fg)]">
      <div className="forma-arrive-top shrink-0">
        <TopBar
          session={session} source={ctx.hostContext} spaces={{ items: workspaceItems, activeId: session.activeWorkspaceId,
            onSelect: session.selectWorkspace, onRename: session.renameWorkspace, onRetry: session.relaunchWorkspace }}
          onLanguage={ctx.toggleLanguage} onShowBefore={!ctx.activeProposal || ctx.activeProposal.status === "applied" ? () => setReview("before") : undefined}
          onChangeViews={ctx.activeProposal?.kind === "plan" && !(ctx.activeProposal.status === "applied" && isManualProject(session.code))
            ? () => setReview(review === "plan" ? null : "plan") : undefined}
          showFullPlan={review === "plan"} theme={theme} onToggleTheme={toggleTheme}
          inspectorOpen={inspectorOpen} onToggleInspector={toggleInspector}
          isStreaming={session.isStreaming} onReset={handleReset} canReset={canReset}
          summaryOnly={local} mode={session.mode} liveAvailable={session.liveStatus.available} canCompare={canCompare}
          onFork={surfaceReady ? () => session.duplicateWorkspace(session.activeWorkspaceId) : undefined}
          onOpenCompare={openCompare} onOpenConnectLive={openConnect}
          onExport={session.exportActiveWorkspace} onImportOpenUi={session.importOpenUiSnapshot}
          showHome={session.showHome} onLogoClick={() => { if (session.showHome && triggerPhenix()) return; travel.back(); session.openNewHome(); }} lang={ctx.lang}
          paletteOpen={paletteOpen} onOpenPalette={openPalette}
          onAddFiles={ctx.onAddFiles} onPasteTextAsSource={ctx.onPasteTextAsSource}
          onOpenPasteModal={() => ctx.setPasteModalOpen(true)}
          desktopMode={desktopMode} onToggleDesktopMode={() => { setDesktopSkipBurn(false); setDesktopMode((open) => !open); }}
        />
      </div>

      <div ref={travel.stage} className="forma-arrive-stage min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <main className="forma-main-stage mx-auto w-full max-w-[1220px] px-3.5 pt-2.5 pb-7 sm:px-6 sm:pt-3 sm:pb-5">
          <LiveBanner lang={ctx.lang} mode={session.mode} liveStatus={session.liveStatus}
            liveError={session.registry.get(session.activeWorkspaceId)?.phase === "error" ? null : session.liveError}
            onDismissError={session.clearLiveError} onOpenConnectLive={() => { setConnectDirectKey(true); setConnectOpen(true); }}
            onSwitchToInstant={() => { session.setMode("instant"); if (!surfaceReady) session.openNewHome(); }} />

          {session.showHome ? (
            <HomeCanvas
              onLaunchDesktopPrompt={launchDesktopPrompt} desktopActive={desktopMode && desktopAvatarMounted}
              isStreaming={false} lang={ctx.lang}
              offline={session.mode === "instant"}
              onCompareManual={ctx.compareManual} openQuotesKey={quotesTrigger}
              workspaces={session.workspaces} liveAvailable={session.liveStatus.available} onOpenConnect={openConnect}
              onQuickConnectKey={(apiKey) => session.connectLiveKey({ provider: "openui-gateway", baseUrl: "https://api.thesys.dev/v1/embed", model: DEFAULT_GATEWAY_MODELS[0] ?? "google/gemini-4-hydrogen-free", apiKey }, ctx.lang)} sourceSlot={homeSources}
            />
          ) : null}

          {!session.showHome ? (
            <Suspense fallback={null}>
              <SurfaceStage session={session} onStateUpdate={handleStateUpdate} hostContext={ctx.hostContext} lang={ctx.lang}
                onDropFiles={ctx.onAddFiles} onDropText={(text) => ctx.onPasteTextAsSource(text)} showFullPlanViews={review === "plan"}
                reviewing={review === "before"} onEndReview={() => setReview(null)} onClickCapture={selection.handleSurfaceClickCapture}
                onOpenConnectLive={() => { setConnectDirectKey(true); setConnectOpen(true); }} />
            </Suspense>
          ) : null}
        </main>
      </div>

      {inspectorMounted ? <Suspense fallback={null}>
        <OpenUiInspector lang={ctx.lang} summaryOnly={local} open={inspectorOpen} onClose={() => setInspectorOpen(false)}
          code={inspectorOpen ? applyStateOverridesToCode(session.code, session.liveState) : session.code}
          isStreaming={session.isStreaming} metrics={session.metrics} parseErrors={session.parseErrors} highlightedLines={session.highlightedLines} />
      </Suspense> : null}

      {showDock ? (
      <div ref={dockWrapRef} className="forma-arrive-dock shrink-0 overflow-x-clip">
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
          defaultModel={session.liveStatus.available ? session.liveStatus.model : undefined}
          models={liveModels} onSelectModel={session.selectLiveModel} />
      </Suspense> : null}

      {compareMounted ? <Suspense fallback={null}>
        <CompareModal open={compareOpen} workspaces={session.workspaces} activeId={session.activeWorkspaceId} lang={ctx.lang} onClose={closeCompare}
          onSelect={(id) => { session.selectWorkspace(id); setCompareOpen(false); }} onCreateVariant={session.duplicateWorkspace} />
      </Suspense> : null}

      {paletteMounted ? <Suspense fallback={null}>
        <CommandPalette {...paletteProps} />
      </Suspense> : null}

      <ContextOverlays ctx={ctx} onSelectWorkspace={session.selectWorkspace} />

      {desktopMode ? <Suspense fallback={null}>
        <WindowsDesktopStage lang={ctx.lang} theme={theme} onToggleTheme={toggleTheme} skipBurn={desktopSkipBurn} initialPrompt={desktopPrompt} onClearInitialPrompt={clearDesktopPrompt} initialCreation={desktopCreation} onClearInitialCreation={clearDesktopCreation} sourceSlot={homeSources}
          onAvatarMountedChange={setDesktopAvatarMounted}
          onExit={() => { setDesktopMode(false); setDesktopSkipBurn(false); setDesktopPrompt(null); setDesktopCreation(null); }} />
      </Suspense> : null}

      <SavedCreationsHost lang={ctx.lang} onLaunchCreation={desktopMode ? undefined : launchDesktopCreation} />
      <FormaToast toast={compareOpen || connectOpen || paletteOpen || desktopMode ? null : toastNotice} lang={ctx.lang} onDismiss={dismissToast} />
    </div>
    </FieldScope>
  );
}
