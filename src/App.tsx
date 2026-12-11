import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Renderer } from "@openuidev/react-lang";
import { CommandDock } from "@/components/CommandDock";
import { LiveBanner } from "@/components/LiveBanner";
import { SurfaceErrorBoundary } from "@/components/SurfaceErrorBoundary";
import { TopBar } from "@/components/TopBar";
import { WorkspaceBar, type WorkspaceBarItem } from "@/components/WorkspaceBar";
import { SCENARIO_CATALOG } from "@/engine/scenarios";
import { useFormaSession } from "@/hooks/useFormaSession";
import { formaLibrary } from "@/openui/library";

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

  const session = useFormaSession();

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

  const handleSelectScenario = useCallback(
    (id: string) => {
      void session.runSurface({ scenarioId: id, pushHistory: false });
    },
    [session],
  );

  const handleSubmitPrompt = useCallback(
    (prompt: string) => {
      void session.runSurface({ prompt, pushHistory: false });
    },
    [session],
  );

  const handleReset = useCallback(() => {
    session.resetSurface();
  }, [session]);

  const workspaceItems = useMemo<WorkspaceBarItem[]>(
    () =>
      session.workspaces.map((ws) => ({
        id: ws.id,
        scenarioId: ws.scenarioId,
        title: ws.title,
        patchCount: ws.patchCount,
        hasCustomState: Object.keys(ws.state).length > 0,
        updatedAt: ws.updatedAt,
      })),
    [session.workspaces],
  );

  const activeCatalogId = SCENARIO_CATALOG.some((s) => s.id === session.scenarioId)
    ? session.scenarioId
    : session.history[0]?.scenarioId ?? "";

  const parentEntry = session.history[session.history.length - 1];

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--fg)]">
      <TopBar
        theme={theme}
        onToggleTheme={toggleTheme}
        inspectorOpen={inspectorOpen}
        onToggleInspector={() => setInspectorOpen((open) => !open)}
        engineLabel={session.engineLabel}
        isStreaming={session.isStreaming}
        ttfcMs={session.metrics.ttfcMs}
        onReset={handleReset}
        canReset={session.code.length > 0}
        mode={session.mode}
        onChangeMode={session.setMode}
        liveAvailable={session.liveStatus.available}
      />

      <main className="forma-main-stage mx-auto w-full max-w-[920px] flex-1 px-3.5 pb-40 pt-4 sm:px-6 sm:pb-44 sm:pt-8">
        <LiveBanner
          mode={session.mode}
          liveStatus={session.liveStatus}
          liveError={session.liveError}
          onDismissError={session.clearLiveError}
          onSwitchToInstant={() => session.setMode("instant")}
        />

        <WorkspaceBar
          items={workspaceItems}
          activeId={session.activeWorkspaceId}
          onSelect={session.selectWorkspace}
          onRemove={session.removeWorkspace}
          parentEntry={parentEntry}
          onGoBack={session.goBack}
          patchCount={session.patchCount}
        />

        <SurfaceErrorBoundary resetKey={session.renderKey} onRetry={handleReset}>
          <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
            {session.code ? (
              <Renderer
                key={session.renderKey}
                response={session.code}
                library={formaLibrary}
                isStreaming={session.isStreaming}
                initialState={session.hydratedState}
                publishObservability={false}
                onAction={session.handleAction}
                onStateUpdate={session.handleStateUpdate}
                onParseResult={session.handleParseResult}
                onError={session.handleErrors}
              />
            ) : (
              <div
                role="status"
                aria-label="Streaming interface"
                className="flex min-h-[320px] flex-col gap-4 p-5"
              >
                <div className="h-7 w-56 rounded-[8px] bg-[var(--surface-alt)]" />
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="h-24 rounded-[14px] bg-[var(--surface-alt)]" />
                  <div className="h-24 rounded-[14px] bg-[var(--surface-alt)]" />
                  <div className="h-24 rounded-[14px] bg-[var(--surface-alt)]" />
                </div>
                <div className="h-36 rounded-[14px] bg-[var(--surface-alt)]" />
              </div>
            )}
          </div>
        </SurfaceErrorBoundary>
      </main>

      {inspectorMounted ? (
        <Suspense fallback={null}>
          <OpenUiInspector
            open={inspectorOpen}
            onClose={() => setInspectorOpen(false)}
            code={session.code}
            isStreaming={session.isStreaming}
            metrics={session.metrics}
            parseErrors={session.parseErrors}
          />
        </Suspense>
      ) : null}

      <CommandDock
        scenarios={SCENARIO_CATALOG.map((s) => ({
          id: s.id,
          shortLabel: s.shortLabel,
          tag: s.tag,
        }))}
        activeScenarioId={activeCatalogId}
        onSelectScenario={handleSelectScenario}
        onSubmitPrompt={handleSubmitPrompt}
        isStreaming={session.isStreaming}
        onStop={session.stop}
        mode={session.mode}
      />

      {session.toast ? (
        <div className="forma-toast-anchor pointer-events-none fixed inset-x-0 bottom-[126px] z-40 flex justify-center px-4 sm:bottom-[134px]">
          <div
            key={session.toast.id}
            role="status"
            aria-live="polite"
            data-testid="forma-toast"
            className="forma-reveal pointer-events-auto max-w-full truncate rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--fg)] shadow-[var(--shadow-card)]"
          >
            {session.toast.message}
          </div>
        </div>
      ) : null}
    </div>
  );
}
export default App;
