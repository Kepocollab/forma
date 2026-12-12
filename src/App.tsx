import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Renderer } from "@openuidev/react-lang";
import { CommandDock } from "@/components/CommandDock";
import { CompareModal } from "@/components/CompareModal";
import { DecisionNoteBar } from "@/components/DecisionNoteBar";
import { GenerationBlueprint } from "@/components/GenerationBlueprint";
import { HomeCanvas } from "@/components/HomeCanvas";
import { LiveBanner } from "@/components/LiveBanner";
import { LiveConnectModal } from "@/components/LiveConnectModal";
import { SurfaceErrorBoundary } from "@/components/SurfaceErrorBoundary";
import { TopBar } from "@/components/TopBar";
import { WorkspaceBar } from "@/components/WorkspaceBar";
import { hasRenderableSurface } from "@/engine/transport";
import { deriveWorkspaceVerdict } from "@/engine/workspaceVerdict";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { createWorkspaceItemsSelector, type WorkspaceItemsSelector } from "@/hooks/workspaceItems";
import { useFormaSession } from "@/hooks/useFormaSession";
import { formaLibrary } from "@/openui/library";
import { PatchHighlightProvider } from "@/openui/patchHighlight";

const OpenUiInspector = lazy(() =>
  import("@/components/OpenUiInspector").then((m) => ({ default: m.OpenUiInspector })),
);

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
  const [compareOpen, setCompareOpen] = useState(false);

  const session = useFormaSession();
  const [, setInspectorStateTick] = useState(0);
  const inspectorOpenRef = useRef(inspectorOpen);
  inspectorOpenRef.current = inspectorOpen;
  useEffect(() => {
    if (inspectorOpen) setInspectorMounted(true);
  }, [inspectorOpen]);
  useEffect(() => {
    if (inspectorMounted) return;
    const prewarm = () => setInspectorMounted(true);
    if (typeof window.requestIdleCallback === "function") {
      const idleHandle = window.requestIdleCallback(prewarm, { timeout: 1500 });
      return () => window.cancelIdleCallback(idleHandle);
    }
    const timeoutHandle = window.setTimeout(prewarm, 1500);
    return () => window.clearTimeout(timeoutHandle);
  }, [inspectorMounted]);

  const clearToast = session.clearToast;
  useEffect(() => {
    if (compareOpen || connectOpen) clearToast();
  }, [compareOpen, connectOpen, clearToast]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (compareOpen || connectOpen) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (!event.metaKey && !event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) { event.preventDefault(); session.undo(); }
      else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); session.redo(); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [compareOpen, connectOpen, session]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem("forma-theme", theme);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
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
      if (session.promptMode === "refine" && session.code.length > 0) {
        void session.refineSurface(prompt);
      } else {
        void session.runSurface({ prompt, pushHistory: false });
      }
    },
    [session],
  );

  const handleReset = useCallback(() => session.resetSurface(), [session]);
  const [selectWorkspaceItems] = useState<WorkspaceItemsSelector>(() => createWorkspaceItemsSelector((ws) => deriveWorkspaceVerdict(ws).pill));
  const workspaceItems = useMemo(
    () => selectWorkspaceItems(session.workspaces),
    [session.workspaces, selectWorkspaceItems],
  );
  const parentEntry = session.history[session.history.length - 1];
  const canCompare = session.workspaces.length >= 2;
  const surfaceReady = hasRenderableSurface(session.code);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--fg)]">
      <div className="forma-arrive-top shrink-0">
        <TopBar
          theme={theme}
          onToggleTheme={toggleTheme}
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((open) => !open)}
          isStreaming={session.isStreaming}
          onReset={handleReset}
          canReset={session.code.length > 0 && !session.showHome}
          mode={session.mode}
          liveAvailable={session.liveStatus.available}
          canCompare={canCompare}
          onFork={surfaceReady ? () => session.duplicateWorkspace(session.activeWorkspaceId) : undefined}
          onOpenCompare={() => {
            session.flushPendingSave();
            setCompareOpen(true);
          }}
          onOpenConnectLive={() => setConnectOpen(true)}
          onExport={session.exportActiveWorkspace}
          onImportOpenUi={session.importOpenUiSnapshot}
          showHome={session.showHome}
          onLogoClick={session.openNewHome}
        />
      </div>

      <div className="forma-arrive-stage min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <main className="forma-main-stage mx-auto w-full max-w-[1220px] px-3.5 py-2.5 sm:px-6 sm:py-3">
          <LiveBanner
            mode={session.mode}
            liveStatus={session.liveStatus}
            liveError={session.liveError}
            onDismissError={session.clearLiveError}
            onSwitchToInstant={() => session.setMode("instant")}
            onOpenConnectLive={() => setConnectOpen(true)}
          />

          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1 [&>div]:mb-0">
              <WorkspaceBar
                items={workspaceItems}
                activeId={session.activeWorkspaceId}
                onSelect={session.selectWorkspace}
                onRemove={session.removeWorkspace}
                onRename={session.renameWorkspace}
                onDuplicate={session.duplicateWorkspace}
                onToggleStatus={session.toggleWorkspaceStatus}
                parentEntry={parentEntry}
                onGoBack={session.goBack}
                patchCount={session.patchCount}
                onNew={session.showHome ? undefined : session.openNewHome}
                forceTray={session.showHome}
              />
            </div>
            {!session.showHome ? <DecisionNoteBar key={session.activeWorkspaceId} note={session.decisionNote} onSave={session.updateWorkspaceNote} disabled={session.isStreaming} /> : null}
          </div>

          {session.showHome ? (
            <HomeCanvas
              onSubmitPrompt={(prompt) => void session.runSurface({ prompt, pushHistory: false })}
              onSelectStarter={session.runScenarioStarter}
              isStreaming={session.isStreaming}
              recentWorkspaces={workspaceItems.slice(0, 3).map((w) => ({ id: w.id, title: w.title }))}
              onSelectRecent={session.selectWorkspace}
            />
          ) : null}

          {!session.showHome ? (
          <SurfaceErrorBoundary resetKey={session.renderKey} onRetry={handleReset}>
            <div className="relative min-h-[420px] rounded-[20px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
              {surfaceReady ? (
                <div className="relative">
                  <PatchHighlightProvider
                    patchedSymbols={session.patchedSymbols}
                    pulseKey={session.patchPulseKey}
                  >
                    <Renderer
                      key={session.renderKey}
                      response={session.code}
                      library={formaLibrary}
                      isStreaming={session.isStreaming}
                      initialState={session.hydratedState}
                      publishObservability={false}
                      onAction={session.handleAction}
                      onStateUpdate={handleStateUpdate}
                      onParseResult={session.handleParseResult}
                      onError={session.handleErrors}
                    />
                  </PatchHighlightProvider>
                </div>
              ) : (
                <GenerationBlueprint phase={session.streamPhase} isStreaming={session.isStreaming} prompt={session.activePrompt} hasFirstChunk={session.metrics.linesReceived > 0} linesReceived={session.metrics.linesReceived} />
              )}
            </div>
          </SurfaceErrorBoundary>
          ) : null}
        </main>
      </div>

      {inspectorMounted ? (
        <Suspense fallback={null}>
          <OpenUiInspector
            open={inspectorOpen}
            onClose={() => setInspectorOpen(false)}
            code={applyStateOverridesToCode(session.code, session.liveState)}
            isStreaming={session.isStreaming}
            metrics={session.metrics}
            parseErrors={session.parseErrors}
            highlightedLines={session.highlightedLines}
          />
        </Suspense>
      ) : null}

      {!session.showHome ? (
      <div className="forma-arrive-dock shrink-0">
        <CommandDock
          onSubmitPrompt={handleSubmitPrompt}
          isStreaming={session.isStreaming}
          onStop={session.stop}
          mode={session.mode}
          promptMode={session.promptMode}
          onChangePromptMode={session.setPromptMode}
          canRefine={session.code.length > 0}
          patchCount={session.patchCount}
          streamPhase={session.streamPhase}
          savedWorkspaces={workspaceItems.map((w) => ({ id: w.id, title: w.title, verdict: w.verdict }))}
          onSelectWorkspace={session.selectWorkspace}
        />
      </div>
      ) : null}

      <LiveConnectModal
        open={connectOpen}
        isLiveMode={session.mode === "live"}
        liveAvailable={session.liveStatus.available}
        onUseOfflineInstant={() => session.setMode("instant")}
        onSwitchToLive={() => session.setMode("live")}
        connected={session.liveStatus.available}
        onClose={closeConnect}
        onConnect={session.connectLiveKey}
        onDisconnect={() => void session.disconnectLiveKey()}
        defaultProvider={
          session.liveStatus.provider === "openai-compatible"
            ? "openai-compatible"
            : "openui-gateway"
        }
        defaultModel={session.liveStatus.model || undefined}
      />

      <CompareModal
        open={compareOpen}
        workspaces={session.workspaces}
        activeId={session.activeWorkspaceId}
        onClose={closeCompare}
        onSelect={(id) => {
          session.selectWorkspace(id);
          setCompareOpen(false);
        }}
      />

      {session.toast && !compareOpen && !connectOpen ? (
        <div className="forma-toast-anchor pointer-events-none fixed inset-x-0 bottom-[102px] z-40 flex justify-center px-4">
          <div
            key={session.toast.id}
            role="status"
            aria-live="polite"
            data-testid="forma-toast"
            className="forma-reveal forma-glass-popover pointer-events-auto flex max-w-full items-center gap-2 rounded-full border border-[var(--line-strong)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--fg)]"
          >
            <span className="truncate">{session.toast.message}</span>
            {session.toast.undoable ? (
              <button type="button" data-testid="forma-toast-undo" onClick={() => session.undo()} className="forma-press forma-ghost shrink-0 rounded-full px-1.5 text-[12px] font-semibold text-[var(--signal-ink)]">Undo</button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
