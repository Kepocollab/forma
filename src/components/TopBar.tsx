import { Moon, RotateCcw, Sun } from "lucide-react";

export interface TopBarProps {
  theme: "light" | "dark";
  onToggleTheme: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  engineLabel: string;
  isStreaming: boolean;
  ttfcMs: number | null;
  onReset: () => void;
  canReset: boolean;
}

function formatMs(value: number): string {
  return `${Math.max(0, Math.round(value))} ms`;
}

function FormaMark() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 22 22"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-[var(--fg)]"
    >
      <rect
        x="1"
        y="1"
        width="20"
        height="20"
        rx="6.5"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <rect
        x="6.25"
        y="6.25"
        width="9.5"
        height="9.5"
        rx="2.75"
        stroke="var(--signal)"
        strokeWidth="1.4"
      />
    </svg>
  );
}

export function TopBar({
  theme,
  onToggleTheme,
  inspectorOpen,
  onToggleInspector,
  engineLabel,
  isStreaming,
  ttfcMs,
  onReset,
  canReset,
}: TopBarProps) {
  const statusDot = isStreaming
    ? "bg-[var(--signal)] forma-ember"
    : ttfcMs !== null
      ? "bg-[var(--positive)]"
      : "bg-[var(--fg-muted)]";

  return (
    <header className="sticky top-0 z-50 flex h-[52px] items-center justify-between gap-4 border-b border-[var(--line)] bg-[var(--bg-canvas)]/90 px-3 backdrop-blur-md sm:px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <FormaMark />
        <span className="text-[15.5px] font-semibold tracking-[-0.025em] text-[var(--fg)]">
          Forma
        </span>
        <span
          aria-hidden="true"
          className="h-3.5 w-px shrink-0 bg-[var(--line)]"
        />
        <div
          role="status"
          className="inline-flex h-7 min-w-0 max-w-[132px] items-center gap-1.5 rounded-full bg-[var(--surface-alt)] px-2.5 text-[11.5px] text-[var(--fg-muted)] sm:max-w-[172px]"
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot}`}
          />
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate">{engineLabel}</span>
            {ttfcMs !== null ? (
              <span className="shrink-0 tabular-nums">
                · {formatMs(ttfcMs)}
              </span>
            ) : null}
          </span>
        </div>
      </div>

      <div
        role="group"
        aria-label="Workspace controls"
        className="flex shrink-0 items-center gap-1"
      >
        {canReset ? (
          <>
            <button
              type="button"
              onClick={onReset}
              aria-label="Reset workspace"
              className="forma-press forma-ghost inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--fg-muted)]"
            >
              <RotateCcw size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <span
              aria-hidden="true"
              className="mx-0.5 h-3.5 w-px bg-[var(--line)]"
            />
          </>
        ) : null}

        <button
          type="button"
          onClick={onToggleInspector}
          aria-label={
            inspectorOpen
              ? "Close OpenUI Lang inspector"
              : "Open OpenUI Lang inspector"
          }
          aria-expanded={inspectorOpen}
          aria-controls="forma-inspector"
          className={`forma-press forma-ghost inline-flex h-8 w-8 items-center justify-center rounded-full ${
            inspectorOpen
              ? "bg-[var(--surface-alt)] text-[var(--fg)]"
              : "text-[var(--fg-muted)]"
          }`}
        >
          <span
            aria-hidden="true"
            className="forma-mono text-[11px] leading-none tracking-[-0.06em]"
          >
            {"</>"}
          </span>
        </button>
        <span
          aria-hidden="true"
          className="mx-0.5 h-3.5 w-px bg-[var(--line)]"
        />

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={
            theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
          }
          aria-pressed={theme === "dark"}
          className="forma-press forma-ghost inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--fg-muted)]"
        >
          {theme === "dark" ? (
            <Sun size={15} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Moon size={15} strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
}
