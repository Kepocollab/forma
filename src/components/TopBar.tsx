import { useEffect, useRef, useState } from "react";
import {
  Braces, Columns2, Copy, Download, FileDown, KeyRound, Moon, RotateCcw, Sun, Upload,
} from "lucide-react";
import type { StreamMode } from "@/engine/types";
import { emitOpticalWave } from "@/hooks/useOpticalWave";
import { useTravelLens } from "@/hooks/useTravelLens";

/** Export targets offered by the compact TopBar menu. */
export type ExportKind = "copy" | "download-markdown" | "download-openui";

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
      className="relative inline-flex h-7 shrink-0 items-center rounded-full bg-[var(--surface-alt)] p-0.5"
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

function FormaMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="1.5" y="1.5" width="21" height="21" rx="6.5" stroke="var(--line-strong)" strokeWidth="1.25" fill="var(--surface)" />
      <path d="M5 5.5C8 8.5 10 11 12 12C14 13 17 15.5 19 18.5" stroke="var(--fg-muted)" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.6" />
      <path d="M5 18.5C8 15.5 10 13 12 12C14 11 17 8.5 19 5.5" stroke="var(--fg)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="12" r="4.2" fill="var(--fg)" fillOpacity="0.18" />
      <circle cx="12" cy="12" r="2.1" fill="var(--fg)" stroke="var(--surface)" strokeWidth="1" />
    </svg>
  );
}

const EXPORT_ITEMS: ReadonlyArray<{ kind: ExportKind; label: string; Icon: typeof Copy }> = [
  { kind: "copy", label: "Copy Markdown", Icon: Copy },
  { kind: "download-markdown", label: "Download .md", Icon: FileDown },
  { kind: "download-openui", label: "Download .openui", Icon: Braces },
];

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
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement | null>(null);
  const exportBtnRef = useRef<HTMLButtonElement | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  async function handleImportFile(file: File): Promise<void> {
    try {
      if (file.size > 180_000) { onImportOpenUi?.("", file.name); return; }
      onImportOpenUi?.(await file.text(), file.name);
    }
    catch { /* Unreadable file: leave the current workspace untouched. */ }
    finally { if (importRef.current) importRef.current.value = ""; }
  }

  useEffect(() => {
    if (!exportOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!exportRef.current?.contains(event.target as Node)) setExportOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExportOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [exportOpen]);

  const showConnectKey = mode === "live" && Boolean(onOpenConnectLive);
  return (
    <header className="sticky top-0 z-50 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-canvas)]/92 px-3 backdrop-blur-md sm:gap-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        <FormaMark />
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
            aria-label={liveAvailable ? "Manage Live API key" : "Connect API key"}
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
          <div ref={exportRef} className="relative">
            <button ref={exportBtnRef} type="button" onClick={() => setExportOpen((open) => !open)} aria-label="Export workspace" aria-haspopup="menu" aria-expanded={exportOpen} className={`${GHOST} relative overflow-hidden gap-1.5 px-2.5 text-[12px] font-medium ${exportOpen ? "bg-[var(--surface-alt)] text-[var(--fg)]" : ""}`}>
              <Download size={14} strokeWidth={1.8} aria-hidden="true" />
              <span className="hidden md:inline">Export</span>
            </button>

            {exportOpen ? (
              <div role="menu" aria-label="Export workspace" className="forma-reveal forma-glass-popover absolute right-0 top-[calc(100%+6px)] z-50 w-52 rounded-[14px] border border-[var(--line)] p-1">
                {EXPORT_ITEMS.map(({ kind, label, Icon }) => (
                  <button key={kind} type="button" role="menuitem" onClick={() => { if (kind === "copy") emitOpticalWave(exportBtnRef.current, { tone: "positive" }); setExportOpen(false); onExport?.(kind); }} className="forma-press flex h-8 w-full items-center gap-2 rounded-[9px] px-2.5 text-left text-[12px] text-[var(--fg)] hover:bg-[var(--surface-alt)]">
                    <Icon size={13} strokeWidth={1.8} aria-hidden="true" />
                    {label}
                  </button>
                ))}
                {onImportOpenUi ? (
                  <>
                    <div aria-hidden="true" className="h-px bg-[var(--line)] my-1" />
                    <button type="button" role="menuitem" onClick={() => importRef.current?.click()} className="forma-press flex h-8 w-full items-center gap-2 rounded-[9px] px-2.5 text-left text-[12px] text-[var(--fg)] hover:bg-[var(--surface-alt)]">
                      <Upload size={13} strokeWidth={1.8} aria-hidden="true" />
                      Import .openui…
                    </button>
                    <input ref={importRef} type="file" accept=".openui,.txt" className="hidden" tabIndex={-1} aria-hidden="true" onChange={(event) => { const file = event.currentTarget.files?.[0]; setExportOpen(false); if (file) void handleImportFile(file); }} />
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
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
