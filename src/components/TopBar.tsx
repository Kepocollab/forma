import { Check, ChevronDown, Ellipsis, Lock, Settings2, TriangleAlert } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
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
}

export function TopBar(props: TopBarProps) {
  const { spaces, showHome, lang = "en", onLogoClick } = props;
  const [open, setOpen] = useState<"spaces" | MenuPage | null>(null);
  const titleRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const current = spaces?.items.find(w => w.id === spaces.activeId);
  const status = useSyncExternalStore(watchStorage, () => localStatus(current?.id ?? ""), () => "saved" as const);
  const draft = useSyncExternalStore(watchTabDrafts, () => hasTabDraft(current?.id ?? ""), () => false);
  const fr = lang === "fr";
  const copy = getChromeCopy(lang);
  const label = showHome ? fr ? "Réglages" : "Settings" : copy.workspaceActions;
  const titleLabel = fr ? "Changer ou renommer l’espace" : "Switch or rename space";
  const more = open !== null && open !== "spaces";
  const previousMenu = useRef<MenuPage>("main");
  if (more) previousMenu.current = open;
  const close = () => setOpen(null);
  return (
    <header className="fs-header" data-testid="space-header">
      <button className="fs-logo forma-press" data-testid="space-home" type="button" onClick={() => { close(); onLogoClick?.(); }} aria-label={copy.homeAria}>
        <FormaMark />
        <span>Forma</span>
      </button>
      {!showHome && spaces && current && <>
        <span className="fs-sep" aria-hidden>/</span>
        <button ref={titleRef} type="button" className="fs-title forma-press" data-testid="space-title" aria-expanded={open === "spaces"}
          aria-haspopup="dialog" title={titleLabel} aria-label={`${current.title} · ${titleLabel}`}
          onClick={() => setOpen(open === "spaces" ? null : "spaces")}>
          {current.status === "locked" && <Lock size={14}/>}
          <span>{current.title}</span><ChevronDown size={15}/>
        </button>
        <Popup anchor={titleRef} align="start" label={titleLabel} close={close} open={open === "spaces"} wide>
          <WorkspaceBar {...spaces} lang={lang}
            onSelect={(id) => { close(); spaces.onSelect(id); }}
            onRename={(id, text) => { spaces.onRename?.(id, text); close(); }}
            onNew={() => { close(); onLogoClick?.(); }} onRetry={(id) => { close(); spaces.onRetry?.(id); }}/>
        </Popup>
      </>}
      <div className="fs-actions">
        {!showHome && current && (!props.session || props.session.code) && (status === "failed"
          ? <button className="fs-unsaved" role="alert" type="button" onClick={() => setOpen("export")}>
              <TriangleAlert size={14}/>{fr ? "Non enregistré" : "Not saved"}
            </button>
          : <span className="fs-saved" data-testid="space-save-status" data-status={status}
                title={status === "saved" && !draft ? fr ? "Enregistré dans ce navigateur" : "Saved in this browser" : undefined}>
              {status === "saved" && !draft && <Check size={13}/>}
              {status === "pending" ? fr ? "Enregistrement…" : "Saving…"
                : draft ? fr ? "Brouillon dans l’onglet" : "Draft in this tab" : fr ? "Enregistré" : "Saved"}
            </span>)}
        <button ref={moreRef} type="button" className="fs-icon forma-press" data-testid="space-more"
          aria-haspopup="dialog" aria-expanded={more} aria-label={label} onClick={() => setOpen(more ? null : "main")}>
          {showHome ? <Settings2 size={18}/> : <Ellipsis size={21}/>}
        </button>
        <Popup anchor={moreRef} close={close} label={label} open={more} page={previousMenu.current}>
          <WorkspaceMenu header={props} page={previousMenu.current} go={setOpen} close={close} status={status}/>
        </Popup>
      </div>
    </header>
  );
}
