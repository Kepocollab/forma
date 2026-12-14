import { ChevronDown, Clock3, Ellipsis, Lock, Redo2, Settings2, TriangleAlert, Undo2 } from "lucide-react";
import { useContext, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { formatShortcut } from "@/utils/platformShortcut";
import { FieldContext } from "./dock/useWritingField";
import { FormaMark } from "./FormaMark";
import { getChromeCopy } from "./chromeCopy";
import { WorkspaceBar, type WorkspaceBarProps } from "./WorkspaceBar";
import { KbdHint } from "./studio/KbdHint";
import { Popup } from "./studio/Popup";
import { GitToolsMenu } from "./studio/GitToolsMenu";
import { GoogleWorkspaceMenu } from "./studio/GoogleWorkspaceMenu";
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
  onAddFiles?: (files: FileList) => void;
  onPasteTextAsSource?: (text: string, meta?: { title?: string; author?: string }) => void | boolean;
  onOpenPasteModal?: () => void;
  onOpenCalendar?: () => void;
}

const noFields = () => () => undefined;

export function TopBar(props: TopBarProps) {
  const { spaces, showHome, lang = "en", onLogoClick } = props;
  const [open, setOpen] = useState<"spaces" | MenuPage | null>(null);
  const titleRef = useRef<HTMLButtonElement>(null);
  const homeSpacesRef = useRef<HTMLButtonElement>(null);
  const homeSpacesId = useId();
  const moreRef = useRef<HTMLButtonElement>(null);
  const current = spaces?.items.find((w) => w.id === spaces.activeId);
  const status = useSyncExternalStore(watchStorage, () => localStatus(current?.id ?? ""), () => "saved" as const);
  const desk = useContext(FieldContext);
  const unsaved = useSyncExternalStore(desk?.subscribe ?? noFields, () => !!current && !!desk?.unsaved(current.id), () => false);
  const fr = lang === "fr";
  const warning = fr
    ? "Brouillon non enregistré. Il sera perdu si tu fermes ou recharges cet onglet."
    : "Unsaved draft. Closing or reloading this tab will discard it.";
  const copy = getChromeCopy(lang);
  const label = showHome ? (fr ? "Réglages" : "Settings") : copy.workspaceActions;
  const spacesLabel = fr ? "Mes espaces" : "Spaces";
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
  const undoHint = formatShortcut({ mod: true, key: "Z" });
  const redoHint = formatShortcut({ mod: true, shift: true, key: "Z" });

  return (
    <header className="fs-header" data-testid="space-header">
      <button className="fs-logo forma-press forma-focus-glow" data-testid="space-home" type="button" onClick={() => { close(); onLogoClick?.(); }} aria-label={copy.homeAria}>
        <FormaMark size={21} isStreaming={props.isStreaming} />
        <span>Forma</span>
      </button>
      {showHome && spaces && spaces.items.length > 0 && <>
        <button ref={homeSpacesRef} type="button" className="fs-spaces-trigger forma-press forma-focus-glow" data-testid="home-spaces"
          aria-haspopup="menu" aria-controls={open === "spaces" ? homeSpacesId : undefined} aria-expanded={open === "spaces"}
          title={fr ? "Ouvrir mes espaces" : "Open saved spaces"} onClick={() => setOpen(open === "spaces" ? null : "spaces")}>
          <span>{spacesLabel}</span><ChevronDown size={14} aria-hidden="true" />
        </button>
        <Popup id={homeSpacesId} anchor={homeSpacesRef} align="start" kind="menu" label={spacesLabel} close={close} open={open === "spaces"} wide>
          <WorkspaceBar {...spaces} lang={lang} onRename={undefined}
            onSelect={(id) => { close(); spaces.onSelect(id); }}
            onNew={() => { close(); onLogoClick?.(); }} onRetry={(id) => { close(); spaces.onRetry?.(id); }} />
        </Popup>
      </>}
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
        {!showHome && current && (!props.session || props.session.code) && status === "failed" && (
          <button className="fs-unsaved forma-focus-glow text-[12px] tabular-nums" type="button" aria-label={fr ? "Non enregistré · Sauvegarder une copie" : "Not saved · Back up a copy"} onClick={() => setOpen("export")}>
            <TriangleAlert size={14} aria-hidden="true" /><span role="alert" className="max-[380px]:sr-only">{fr ? "Non enregistré" : "Not saved"}</span>
          </button>
        )}
        {!showHome && current && unsaved && status !== "failed" && (
          <span className="fs-saved text-[12px] tabular-nums" data-testid="space-save-status" data-status="draft" role="status" aria-label={warning} title={warning}>
            <Clock3 size={13} aria-hidden /><span>{fr ? "Brouillon non enregistré" : "Unsaved draft"}</span>
          </span>
        )}
        {editable?.canUndo && (
          <button type="button" className="fs-icon forma-press forma-focus-glow fm-history-step sm:w-auto! sm:gap-1.5 sm:px-2.5" data-testid="space-undo"
            aria-keyshortcuts="Meta+Z Control+Z" aria-label={copy.undo} title={`${copy.undo} (${undoHint})`} onClick={editable.undo}>
            <Undo2 size={17} aria-hidden />
            <KbdHint shortcut={{ mod: true, key: "Z" }} />
          </button>
        )}
        {editable?.canRedo && (
          <button type="button" className="fs-icon forma-press forma-focus-glow fm-history-step" data-testid="space-redo"
            aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z" aria-label={fr ? "Rétablir" : "Redo"} title={`${fr ? "Rétablir" : "Redo"} (${redoHint})`} onClick={editable.redo}>
            <Redo2 size={17} aria-hidden />
          </button>
        )}
        <GitToolsMenu onBeforeOpen={close} />
        <GoogleWorkspaceMenu
          lang={lang}
          onAddFiles={props.onAddFiles}
          onPasteTextAsSource={props.onPasteTextAsSource}
          onOpenPasteModal={props.onOpenPasteModal}
          onOpenCalendar={props.onOpenCalendar}
          onBeforeOpen={close}
        />
        <button ref={moreRef} type="button" className="fs-icon gw-settings-btn forma-press forma-focus-glow" data-testid="space-more"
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
