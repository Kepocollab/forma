import { Check, ChevronDown, Clock3, Ellipsis, Lock, Redo2, Search, Settings2, TriangleAlert, Undo2 } from "lucide-react";
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { formatShortcut } from "@/utils/platformShortcut";
import { FieldContext } from "./dock/useWritingField";
import { FormaMark } from "./FormaMark";
import { getChromeCopy } from "./chromeCopy";
import { hasTabDraft, watchTabDrafts } from "@/engine/tabDraft";
import { WorkspaceBar, type WorkspaceBarProps } from "./WorkspaceBar";
import { Popup } from "./studio/Popup";
import { WorkspaceMenu, type MenuPage } from "./studio/WorkspaceMenu";
import { localStatus, watchStorage } from "@/engine/storageStatus";
import type { ContextLang } from "@/context/types";
import type { StreamMode } from "@/engine/types";
import type { ExportKind } from "@/hooks/sessionHelpers";
import type { useFormaSession } from "@/hooks/useFormaSession";
import type { HostImpactBridge } from "@/openui/hostContext";

export type { ExportKind } from "@/hooks/sessionHelpers";
export interface TopBarProps {
  theme: "light" | "dark";
  onToggleTheme: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  isStreaming: boolean;
  onReset: () => void;
  canReset: boolean;
  summaryOnly?: boolean;
  mode: StreamMode;
  liveAvailable: boolean;
  canCompare?: boolean;
  onFork?: () => void;
  onOpenCompare?: () => void;
  onOpenConnectLive?: () => void;
  onExport?: (kind: ExportKind) => void;
  onImportOpenUi?: (rawText: string, filename: string) => void;
  showHome?: boolean;
  onLogoClick?: () => void;
  lang?: ContextLang;
  spaces?: WorkspaceBarProps;
  session?: ReturnType<typeof useFormaSession>;
  source?: HostImpactBridge;
  onShowBefore?: () => void;
  onChangeViews?: () => void;
  showFullPlan?: boolean;
  onSampleFollowUp?: () => void;
  onLanguage?: () => void;
  paletteOpen?: boolean;
  onOpenPalette?: () => void;
}

const noFields = () => () => undefined;

export function TopBar(props: TopBarProps) {
  const { spaces, showHome, lang = "en", onLogoClick } = props;
  const [open, setOpen] = useState<"spaces" | MenuPage | null>(null);
  const titleRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const current = spaces?.items.find((w) => w.id === spaces.activeId);
  const status = useSyncExternalStore(watchStorage, () => localStatus(current?.id ?? ""), () => "saved" as const);
  const desk = useContext(FieldContext);
  const unsaved = useSyncExternalStore(desk?.subscribe ?? noFields, () => !!current && !!desk?.unsaved(current.id), () => false);
  const inTab = useSyncExternalStore(watchTabDrafts, () => hasTabDraft(current?.id ?? ""), () => false);
  const draft = unsaved || inTab;
  const fr = lang === "fr";
  const warning = fr
    ? "Brouillon non enregistré. Il sera perdu si tu fermes ou recharges cet onglet."
    : "Unsaved draft. Closing or reloading this tab will discard it.";
  const copy = getChromeCopy(lang);
  const label = showHome ? (fr ? "Réglages" : "Settings") : copy.workspaceActions;
  const titleLabel = fr ? "Changer ou renommer l’espace" : "Switch or rename space";
  const more = open !== null && open !== "spaces";
  const editable = !showHome && current && current.status !== "locked" && !props.isStreaming ? props.session : undefined;
  const previousMenu = useRef<MenuPage>("main");
  const menuPage: MenuPage = more ? open : previousMenu.current;
  if (more) previousMenu.current = open;
  useEffect(() => {
    if (more) return;
    const timer = window.setTimeout(() => { previousMenu.current = "main"; }, 220);
    return () => window.clearTimeout(timer);
  }, [more]);
  useEffect(() => { previousMenu.current = "main"; setOpen(null); }, [showHome, spaces?.activeId]);
  const close = () => setOpen(null);
  const paletteHint = formatShortcut({ mod: true, shift: true, key: "K" });
  const undoHint = formatShortcut({ mod: true, key: "Z" });
  const redoHint = formatShortcut({ mod: true, shift: true, key: "Z" });
  const paletteLabel = fr ? `Palette de commandes (/ ou ${paletteHint})` : `Command palette (/ or ${paletteHint})`;

  return (
    <header className="fs-header" data-testid="space-header">
      <button className="fs-logo forma-press forma-focus-glow" data-testid="space-home" type="button" onClick={() => { close(); onLogoClick?.(); }} aria-label={copy.homeAria}>
        <FormaMark size={21} isStreaming={props.isStreaming} />
        <span>Forma</span>
      </button>
      {!showHome && spaces && current && <>
        <span className="fs-sep" aria-hidden>/</span>
        <button ref={titleRef} type="button" className="fs-space-name forma-press forma-focus-glow" data-testid="space-title" aria-expanded={open === "spaces"}
          aria-haspopup="dialog" title={titleLabel} aria-label={`${current.title} · ${titleLabel}`}
          onClick={() => setOpen(open === "spaces" ? null : "spaces")}>
          {current.status === "locked" && <Lock size={14} aria-hidden="true" />}
          <span>{current.title}</span><ChevronDown size={15} aria-hidden="true" />
        </button>
        <Popup anchor={titleRef} align="start" label={titleLabel} close={close} open={open === "spaces"} wide>
          <WorkspaceBar {...spaces} lang={lang}
            onSelect={(id) => { close(); spaces.onSelect(id); }}
            onRename={(id, text) => { spaces.onRename?.(id, text); close(); }}
            onNew={() => { close(); onLogoClick?.(); }} onRetry={(id) => { close(); spaces.onRetry?.(id); }} />
        </Popup>
      </>}
      <div className="fs-actions">
        {!showHome && current && (!props.session || props.session.code) && (status === "failed"
          ? <button className="fs-unsaved forma-focus-glow text-[12px] tabular-nums" type="button" aria-label={fr ? "Non enregistré · Sauvegarder une copie" : "Not saved · Back up a copy"} onClick={() => setOpen("export")}>
              <TriangleAlert size={14} aria-hidden="true" /><span role="alert" className="max-[380px]:sr-only">{fr ? "Non enregistré" : "Not saved"}</span>
            </button>
          : <span className="fs-saved text-[12px] tabular-nums" data-testid="space-save-status" data-status={draft && status === "saved" ? "draft" : status}
                role="status" aria-label={unsaved ? warning : undefined}
                title={unsaved ? warning : status === "saved" && !draft ? (fr ? "Enregistré dans ce navigateur" : "Saved in this browser") : undefined}>
              {status === "pending" || draft ? <Clock3 size={13} aria-hidden /> : <Check size={13} aria-hidden />}
              <span>{unsaved ? (fr ? "Brouillon non enregistré" : "Unsaved draft")
                : status === "pending" ? (fr ? "Enregistrement…" : "Saving…")
                : draft ? (fr ? "Brouillon dans l’onglet" : "Draft in this tab") : (fr ? "Enregistré ici" : "Saved here")}</span>
            </span>)}
        {props.onOpenPalette && (
          <button type="button" data-testid="space-command-palette"
            onClick={() => { close(); props.onOpenPalette?.(); }}
            aria-haspopup="dialog" aria-expanded={props.paletteOpen} aria-keyshortcuts="/ Control+Shift+K Meta+Shift+K"
            aria-label={paletteLabel} title={paletteLabel}
            className="forma-press forma-focus-glow inline-flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-full border border-transparent text-[var(--fg-muted)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] sm:w-auto sm:px-3">
            <Search size={16} strokeWidth={1.8} aria-hidden="true" />
            <kbd className="hidden h-5 items-center rounded-[5px] border border-[var(--line-strong)] bg-[var(--surface-alt)] px-1.5 font-sans text-[12px] font-medium leading-none text-[var(--fg-muted)] sm:inline-flex">/</kbd>
          </button>
        )}
        {editable?.canUndo && (
          <button type="button" className="fs-icon forma-press forma-focus-glow fm-history-step" data-testid="space-undo"
            aria-keyshortcuts="Meta+Z Control+Z" aria-label={copy.undo} title={`${copy.undo} (${undoHint})`} onClick={editable.undo}>
            <Undo2 size={17} aria-hidden />
          </button>
        )}
        {editable?.canRedo && (
          <button type="button" className="fs-icon forma-press forma-focus-glow fm-history-step" data-testid="space-redo"
            aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z" aria-label={fr ? "Rétablir" : "Redo"} title={`${fr ? "Rétablir" : "Redo"} (${redoHint})`} onClick={editable.redo}>
            <Redo2 size={17} aria-hidden />
          </button>
        )}
        <button ref={moreRef} type="button" className="fs-icon forma-press forma-focus-glow" data-testid="space-more"
          aria-haspopup="dialog" aria-expanded={more} aria-label={label}
          onClick={() => { if (more) { setOpen(null); return; } previousMenu.current = "main"; setOpen("main"); }}>
          {showHome ? <Settings2 size={18} aria-hidden="true" /> : <Ellipsis size={21} aria-hidden="true" />}
        </button>
        <Popup anchor={moreRef} close={close} label={label} open={more} page={menuPage}>
          <WorkspaceMenu header={props} page={menuPage} go={setOpen} close={close} status={status} />
        </Popup>
      </div>
    </header>
  );
}
