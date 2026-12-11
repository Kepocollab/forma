import { Columns2, Moon, RotateCcw, Sun } from "lucide-react";
import { ExportMenu, type ExportKind } from "@/components/ExportMenu";
import { FormaMark } from "@/components/FormaMark";
import type { StreamMode } from "@/engine/types";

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
  /** @deprecated Mode switching lives in the connect modal; kept for caller compatibility. */
  onChangeMode?: (mode: StreamMode) => void;
  liveAvailable: boolean;
  canCompare?: boolean;
  onOpenCompare?: () => void;
  onOpenConnectLive?: () => void;
  onExport?: (kind: ExportKind) => void;
  onImportOpenUi?: (rawText: string, filename: string) => void;
  /** Home purity (LOT 22A): when true, only logo, AI pill and theme toggle render. */
  showHome?: boolean;
  /** When provided, the Forma logo/name becomes a button back to home. */
  onLogoClick?: () => void;
}

/** One quiet status pill (LOT 21): live dot + `AI · Live` when connected, else `Demo · Connect AI`. */
function AiStatusPill({ mode, liveAvailable, isStreaming, onOpenConnectLive }: { mode: StreamMode; liveAvailable: boolean; isStreaming: boolean; onOpenConnectLive?: () => void }) {
  const isLive = mode === "live" && liveAvailable;
  return (
    <button
      type="button"
      onClick={onOpenConnectLive}
      disabled={!onOpenConnectLive}
      aria-label={isLive ? "AI Live — open live settings" : "Demo — connect AI"}
      className="forma-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface-alt)] px-2.5 text-[12px] font-medium text-[var(--fg)]"
    >
      {isLive ? (
        <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${isStreaming ? "bg-[var(--signal)] forma-ember" : "bg-[var(--positive)]"}`} />
      ) : null}
      {isLive ? "AI · Live" : "Demo · Connect AI"}
    </button>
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
  liveAvailable,
  canCompare = false,
  onOpenCompare,
  onOpenConnectLive,
  onExport,
  onImportOpenUi,
  showHome = false,
  onLogoClick,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-50 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-canvas)]/92 px-3 backdrop-blur-md sm:gap-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        {onLogoClick ? (
          <button
            type="button"
            onClick={onLogoClick}
            aria-label="Forma — home"
            className="forma-press inline-flex cursor-pointer items-center gap-2 rounded-full outline-none focus-visible:outline-2 focus-visible:outline-[var(--signal)] focus-visible:outline-offset-2 sm:gap-2.5"
          >
            <FormaMark isStreaming={isStreaming} />
            <span className="shrink-0 text-[15.5px] font-semibold tracking-[-0.025em] text-[var(--fg)]">
              Forma
            </span>
          </button>
        ) : (
          <>
            <FormaMark isStreaming={isStreaming} />
            <span className="shrink-0 text-[15.5px] font-semibold tracking-[-0.025em] text-[var(--fg)]">
              Forma
            </span>
          </>
        )}
        <span aria-hidden="true" className="hidden h-3.5 w-px shrink-0 bg-[var(--line)] md:block" />
        <span className="hidden truncate text-[12px] font-normal tracking-[-0.005em] text-[var(--fg-muted)] md:inline">Decision Studio</span>
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        <AiStatusPill mode={mode} liveAvailable={liveAvailable} isStreaming={isStreaming && mode === "live"} onOpenConnectLive={onOpenConnectLive} />

        {showHome ? null : (
          <span aria-hidden="true" className="mx-0.5 hidden h-3.5 w-px bg-[var(--line)] sm:block" />
        )}

        {!showHome && canCompare && onOpenCompare ? (
          <button type="button" onClick={onOpenCompare} aria-label="Compare saved workspaces" className={`${GHOST} gap-1.5 px-2 text-[12px] font-medium sm:px-2.5`}>
            <Columns2 size={14} strokeWidth={1.8} aria-hidden="true" />
            <span className="hidden sm:inline">Compare</span>
          </button>
        ) : null}
        {!showHome && (onExport || onImportOpenUi) ? (
          <ExportMenu onExport={onExport} onImportOpenUi={onImportOpenUi} />
        ) : null}
        {!showHome && canReset ? (
          <button type="button" onClick={onReset} aria-label="Reset workspace" className={`${GHOST} w-8 max-sm:hidden`}>
            <RotateCcw size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
        {!showHome ? (
          <button type="button" onClick={onToggleInspector}
            aria-label={inspectorOpen ? "Close OpenUI Lang inspector" : "Open OpenUI Lang inspector"}
            aria-expanded={inspectorOpen} aria-controls="forma-inspector"
            className={`${GHOST} w-8 max-sm:hidden ${inspectorOpen ? "bg-[var(--surface-alt)] text-[var(--fg)]" : ""}`}>
            <span aria-hidden="true" className="forma-mono text-[12px] leading-none tracking-[-0.06em]">
              {"</>"}
            </span>
          </button>
        ) : null}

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
