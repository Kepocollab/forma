import { Columns2, KeyRound, Moon, RotateCcw, Sun } from "lucide-react";
import { ExportMenu, type ExportKind } from "@/components/ExportMenu";
import { FormaMark } from "@/components/FormaMark";
import type { StreamMode } from "@/engine/types";
import { useTravelLens } from "@/hooks/useTravelLens";

/** Export targets offered by the compact export menu (owned by ExportMenu). */
export type { ExportKind } from "@/components/ExportMenu";

export interface TopBarProps {
  theme: "light" | "dark";
  onToggleTheme: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  isStreaming: boolean;
  onReset: () => void;
  canReset: boolean;
  mode: StreamMode;
  onChangeMode: (mode: StreamMode) => void;
  liveAvailable: boolean;
  canCompare?: boolean;
  onOpenCompare?: () => void;
  onOpenConnectLive?: () => void;
  onExport?: (kind: ExportKind) => void;
  onImportOpenUi?: (rawText: string, filename: string) => void;
}

const MODE_OPTIONS: ReadonlyArray<{ id: StreamMode; label: string }> = [
  { id: "instant", label: "Instant" },
  { id: "live", label: "Live" },
];

function liveDotClass(isStreaming: boolean, liveAvailable: boolean): string {
  if (isStreaming) return "bg-[var(--signal)] forma-ember";
  return liveAvailable ? "bg-[var(--positive)]" : "bg-[var(--fg-muted)]/60";
}

interface ModeToggleProps {
  mode: StreamMode;
  onChangeMode: (mode: StreamMode) => void;
  onOpenConnectLive?: () => void;
  liveAvailable: boolean;
  isStreaming: boolean;
}

function ModeToggle({
  mode,
  onChangeMode,
  onOpenConnectLive,
  liveAvailable,
  isStreaming,
}: ModeToggleProps) {
  const lens = useTravelLens(mode, String(liveAvailable));
  return (
    <div
      ref={lens.containerRef}
      role="group"
      aria-label="Engine mode"
      className="forma-lens-group relative inline-flex h-7 shrink-0 items-center rounded-full bg-[var(--surface-alt)] p-0.5"
    >
      {lens.lensStyle ? <span aria-hidden="true" data-testid="forma-travel-lens" className="forma-travel-lens rounded-full" style={lens.lensStyle} /> : null}
      {MODE_OPTIONS.map((option) => {
        const active = mode === option.id;
        const needsKey = option.id === "live" && !liveAvailable && onOpenConnectLive;
        return (
          <button
            key={option.id}
            ref={lens.setItemRef(option.id)}
            type="button"
            onClick={() => (needsKey ? onOpenConnectLive?.() : onChangeMode(option.id))}
            aria-pressed={active}
            className={`forma-press relative z-10 inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-[12px] font-medium sm:px-2.5 ${
              active
                ? lens.lensStyle ? "text-[var(--fg)]" : "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]"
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

const GHOST =
  "forma-press forma-ghost inline-flex h-8 items-center justify-center rounded-full text-[var(--fg-muted)]";

export function TopBar({
  theme,
  onToggleTheme,
  inspectorOpen,
  onToggleInspector,
  isStreaming,
  onReset,
  canReset,
  mode,
  onChangeMode,
  liveAvailable,
  canCompare = false,
  onOpenCompare,
  onOpenConnectLive,
  onExport,
  onImportOpenUi,
}: TopBarProps) {
  const showConnectKey = mode === "live" && Boolean(onOpenConnectLive);
  return (
    <header className="sticky top-0 z-50 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-canvas)]/92 px-3 backdrop-blur-md sm:gap-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        <FormaMark isStreaming={isStreaming} />
        <span className="shrink-0 text-[15.5px] font-semibold tracking-[-0.025em] text-[var(--fg)]">
          Forma
        </span>
        <span aria-hidden="true" className="hidden h-3.5 w-px shrink-0 bg-[var(--line)] md:block" />
        <span className="hidden truncate text-[12px] font-normal tracking-[-0.005em] text-[var(--fg-muted)] md:inline">Decision Studio</span>
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        <ModeToggle
          mode={mode}
          onChangeMode={onChangeMode}
          onOpenConnectLive={onOpenConnectLive}
          liveAvailable={liveAvailable}
          isStreaming={isStreaming && mode === "live"}
        />
        {showConnectKey && onOpenConnectLive ? (
          <button
            type="button"
            onClick={onOpenConnectLive}
            aria-label={liveAvailable ? "Live model settings (free Gateway active)" : "Connect API key"}
            className="forma-press inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--line-strong)] px-2 text-[12px] font-medium text-[var(--fg)]"
          >
            <KeyRound size={12} strokeWidth={1.9} aria-hidden="true" />
            <span className="hidden sm:inline">{liveAvailable ? "Key" : "Connect key"}</span>
          </button>
        ) : null}

        <span aria-hidden="true" className="mx-0.5 hidden h-3.5 w-px bg-[var(--line)] sm:block" />

        {canCompare && onOpenCompare ? (
          <button type="button" onClick={onOpenCompare} aria-label="Compare saved workspaces" className={`${GHOST} gap-1.5 px-2 text-[12px] font-medium sm:px-2.5`}>
            <Columns2 size={14} strokeWidth={1.8} aria-hidden="true" />
            <span className="hidden sm:inline">Compare</span>
          </button>
        ) : null}
        {onExport || onImportOpenUi ? (
          <ExportMenu onExport={onExport} onImportOpenUi={onImportOpenUi} />
        ) : null}
        {canReset ? (
          <button type="button" onClick={onReset} aria-label="Reset workspace" className={`${GHOST} hidden w-8 sm:inline-flex`}>
            <RotateCcw size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
        <button type="button" onClick={onToggleInspector}
          aria-label={inspectorOpen ? "Close OpenUI Lang inspector" : "Open OpenUI Lang inspector"}
          aria-expanded={inspectorOpen} aria-controls="forma-inspector"
          className={`${GHOST} w-8 ${inspectorOpen ? "bg-[var(--surface-alt)] text-[var(--fg)]" : ""}`}>
          <span aria-hidden="true" className="forma-mono text-[12px] leading-none tracking-[-0.06em]">
            {"</>"}
          </span>
        </button>

        <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[var(--line)]" />

        <button type="button" onClick={onToggleTheme}
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          aria-pressed={theme === "dark"} className={`${GHOST} w-8`}>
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
