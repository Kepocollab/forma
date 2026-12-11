import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Renderer } from "@openuidev/react-lang";
import { CommandDock } from "@/components/CommandDock";
import { OpenUiInspector } from "@/components/OpenUiInspector";
import { SurfaceErrorBoundary } from "@/components/SurfaceErrorBoundary";
import { TopBar } from "@/components/TopBar";
import { SCENARIO_CATALOG } from "@/engine/scenarios";
import { useFormaSession } from "@/hooks/useFormaSession";
import { formaLibrary } from "@/openui/library";

type Theme = "light" | "dark";

function readInitialTheme(): Theme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function App() {
  const [theme, setTheme] = useState<Theme>(readInitialTheme);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const session = useFormaSession();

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
    void session.runSurface({ scenarioId: session.scenarioId, pushHistory: false });
  }, [session]);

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
      />

      <main className="forma-main-stage mx-auto w-full max-w-[920px] flex-1 px-3.5 pb-40 pt-4 sm:px-6 sm:pb-44 sm:pt-8">
        {parentEntry || session.patchCount > 0 ? (
          <div className="forma-reveal mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
            {parentEntry ? (
              <button
                type="button"
                onClick={session.goBack}
                className="forma-press forma-ghost inline-flex h-7 items-center gap-1.5 rounded-full pe-3 ps-2 text-[12px] font-medium text-[var(--fg-muted)]"
              >
                <ArrowLeft size={13} strokeWidth={1.9} aria-hidden="true" />
                <span>{parentEntry.title}</span>
              </button>
            ) : (
              <span />
            )}

            {session.patchCount > 0 ? (
              <span className="inline-flex h-6 items-center rounded-full bg-[var(--positive-soft)] px-2.5 text-[11px] font-medium tabular-nums text-[var(--positive)]">
                Patched live · {session.patchCount}
              </span>
            ) : null}
          </div>
        ) : null}

        <SurfaceErrorBoundary resetKey={session.renderKey} onRetry={handleReset}>
          <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
            {session.code ? (
              <Renderer
                key={session.renderKey}
                response={session.code}
                library={formaLibrary}
                isStreaming={session.isStreaming}
                publishObservability={false}
                onAction={session.handleAction}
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

      <OpenUiInspector
        open={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        code={session.code}
        isStreaming={session.isStreaming}
        metrics={session.metrics}
        parseErrors={session.parseErrors}
      />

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
      />

      {session.toast ? (
        <div
          key={session.toast.id}
          role="status"
          aria-live="polite"
          className="forma-reveal fixed left-1/2 top-[62px] z-50 -translate-x-1/2 whitespace-nowrap rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--fg)] shadow-[var(--shadow-card)]"
        >
          {session.toast.message}
        </div>
      ) : null}
    </div>
  );
}
export default App;
