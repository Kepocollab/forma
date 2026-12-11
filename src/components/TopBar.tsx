import { Moon, RotateCcw, Sun } from "lucide-react";
import type { StreamMode } from "@/engine/types";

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
  mode: StreamMode;
  onChangeMode: (mode: StreamMode) => void;
  liveAvailable: boolean;
}

const MODE_OPTIONS: ReadonlyArray<{ id: StreamMode; label: string }> = [
  { id: "instant", label: "Instant" },
  { id: "live", label: "Live" },
];

function formatMs(value: number): string {
  return `${Math.max(0, Math.round(value))} ms`;
}

function liveDotClass(isStreaming: boolean, liveAvailable: boolean): string {
  if (isStreaming) return "bg-[var(--signal)] forma-ember";
  return liveAvailable ? "bg-[var(--positive)]" : "bg-[var(--fg-muted)]/60";
}

interface ModeToggleProps {
  mode: StreamMode;
  onChangeMode: (mode: StreamMode) => void;
  liveAvailable: boolean;
  isStreaming: boolean;
}

function ModeToggle({ mode, onChangeMode, liveAvailable, isStreaming }: ModeToggleProps) {
  return (
    <div
      role="group"
      aria-label="Engine mode"
      className="inline-flex h-7 shrink-0 items-center rounded-full bg-[var(--surface-alt)] p-0.5"
    >
      {MODE_OPTIONS.map((option) => {
        const active = mode === option.id;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => onChangeMode(option.id)}
            aria-pressed={active}
            className={`forma-press inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium ${
              active
                ? "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]"
                : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
            }`}
          >
            {option.id === "live" ? (
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${liveDotClass(
                  isStreaming,
                  liveAvailable,
                )}`}
              />
            ) : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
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
      <rect x="1" y="1" width="20" height="20" rx="6.5" stroke="currentColor" strokeWidth="1.4" />
      <rect x="6.25" y="6.25" width="9.5" height="9.5" rx="2.75" stroke="var(--signal)" strokeWidth="1.4" />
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
  mode,
  onChangeMode,
  liveAvailable,
}: TopBarProps) {
  const statusDot = isStreaming
    ? "bg-[var(--signal)] forma-ember"
    : ttfcMs !== null
      ? "bg-[var(--positive)]"
      : "bg-[var(--fg-muted)]";

  return (
    <header className="sticky top-0 z-50 flex h-[52px] items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-canvas)]/90 px-3 backdrop-blur-md sm:gap-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        <FormaMark />
        <span className="shrink-0 text-[15.5px] font-semibold tracking-[-0.025em] text-[var(--fg)]">
          Forma
        </span>
        <span aria-hidden="true" className="hidden h-3.5 w-px shrink-0 bg-[var(--line)] sm:block" />
        <div
          role="status"
          className="hidden h-7 min-w-0 max-w-[172px] items-center gap-1.5 rounded-full bg-[var(--surface-alt)] px-2.5 text-[11.5px] text-[var(--fg-muted)] sm:inline-flex"
        >
          <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot}`} />
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate">{engineLabel}</span>
            {ttfcMs !== null ? (
              <span className="shrink-0 tabular-nums">· {formatMs(ttfcMs)}</span>
            ) : null}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        <ModeToggle
          mode={mode}
          onChangeMode={onChangeMode}
          liveAvailable={liveAvailable}
          isStreaming={isStreaming && mode === "live"}
        />
        <span aria-hidden="true" className="mx-0.5 hidden h-3.5 w-px bg-[var(--line)] sm:block" />

        <div role="group" aria-label="Workspace controls" className="flex items-center gap-1">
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
              <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[var(--line)]" />
            </>
          ) : null}

          <button
            type="button"
            onClick={onToggleInspector}
            aria-label={inspectorOpen ? "Close OpenUI Lang inspector" : "Open OpenUI Lang inspector"}
            aria-expanded={inspectorOpen}
            aria-controls="forma-inspector"
            className={`forma-press forma-ghost inline-flex h-8 w-8 items-center justify-center rounded-full ${
              inspectorOpen ? "bg-[var(--surface-alt)] text-[var(--fg)]" : "text-[var(--fg-muted)]"
            }`}
          >
            <span aria-hidden="true" className="forma-mono text-[11px] leading-none tracking-[-0.06em]">
              {"</>"}
            </span>
          </button>
          <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[var(--line)]" />

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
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
      </div>
    </header>
  );
}
