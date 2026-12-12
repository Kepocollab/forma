import {
  ArrowLeft, ArrowRight, Check, ChevronRight, Code2, Columns2, Download, FileText, GitFork, History, Languages,
  LayoutGrid, Lock, MessageSquarePlus, MonitorOff, Moon, RotateCcw, Settings2, SlidersHorizontal, StickyNote, Sun, Trash2, Unlock,
  Upload, type LucideIcon,
} from "lucide-react";
import { useRef, type ReactNode } from "react";
import { getChromeCopy } from "../chromeCopy";
import { DecisionNoteBar } from "../DecisionNoteBar";
import { ExportMenu } from "../ExportMenu";
import type { TopBarProps } from "../TopBar";
import { downloadTextFile } from "@/engine/exportSurface";
import { MAX_BACKUP_BYTES, readBackup, writeBackup } from "@/engine/localBackup";
import { slugifyFilename } from "@/hooks/sessionHelpers";
import { localStatus } from "@/engine/storageStatus";
import { setTabDraft, tabDrafts } from "@/engine/tabDraft";

export type MenuPage = "main" | "export" | "note" | "settings" | "delete" | "reset" | "history";
type Props = {
  header: TopBarProps; page: MenuPage; go: (next: MenuPage) => void; close: () => void;
  status: "saved" | "pending" | "failed";
};

function Item({ icon: Icon, children, onClick, arrow, test, label, disabled, live }: {
  icon: LucideIcon; children: ReactNode; onClick: () => void; arrow?: boolean; test?: string;
  label?: string; disabled?: boolean; live?: "live" | "offline";
}) {
  return <button type="button" className="fs-item forma-press" onClick={onClick} data-testid={test} role="menuitem"
    aria-label={label} disabled={disabled} data-live-status={live}>
    <Icon size={16} aria-hidden/><span>{children}</span>{arrow && <ChevronRight className="fs-next" size={14}/>}
  </button>;
}

export function WorkspaceMenu({ header: h, page, go, close, status }: Props) {
  const { session: s, source, showHome, lang = "en" } = h;
  const fr = lang === "fr";
  const c = getChromeCopy(lang);
  const input = useRef<HTMLInputElement>(null);
  const item = s?.workspaces.find(w => w.id === s.activeWorkspaceId);
  const locked = item?.status === "locked";
  const act = (fn?: () => void) => () => { close(); fn?.(); };
  const names = {
    main: c.workspaceActions, history: fr ? "Historique" : "History",
    export: c.exportLabel, note: c.noteLabel, settings: fr ? "Réglages" : "Settings",
    delete: fr ? "Supprimer l’espace" : "Delete space", reset: c.resetAria,
  };
  const choose = async (file?: File) => {
    if (!file || !s) return;
    if (input.current) input.current.value = "";
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error();
      const text = await file.text();
      if (file.name.toLowerCase().endsWith(".openui")) {
        h.onImportOpenUi?.(text, file.name);
      } else {
        const restored = readBackup(text);
        if (!restored) throw new Error();
        const { forms, ...copy } = restored;
        for (const [field, draft] of Object.entries(forms ?? {})) setTabDraft(copy.id, field, draft);
        s.restoreCopy(copy);
        s.notify(localStatus(restored.id) === "failed"
          ? fr ? "Copie ouverte en mémoire uniquement" : "Opened a temporary copy in memory"
          : fr ? "Copie restaurée sur cet appareil" : "Restored a copy on this device");
      }
      close();
    } catch {
      close();
      s.notify(fr ? "Fichier invalide ou trop volumineux" : "Invalid or oversized file");
    }
  };
  const backup = () => {
    if (!item || !s) return;
    s.flushPendingSave();
    const text = writeBackup({ ...item, state: s.liveState, code: s.code }, tabDrafts(item.id));
    if (!readBackup(text) || new Blob([text]).size > MAX_BACKUP_BYTES) {
      s.notify(fr ? "Espace incomplet ou trop volumineux" : "Space incomplete or too large");
      return;
    }
    downloadTextFile(`${slugifyFilename(item.title)}.forma`, text, "application/json");
  };
  const homeSettings = page === "main" && showHome;
  return <div data-testid="space-menu" className="fs-menu" role="menu" aria-label={names[page]}>
    {page !== "main" && <button type="button" className="fs-item fs-back" onClick={() => go("main")}>
      <ArrowLeft size={16}/>{names[page]}
    </button>}
    {page === "main" && !showHome && <>
      {!!source?.sourcesCount && <Item icon={FileText} test="surface-sources-trigger" onClick={act(() => source.openSource(source.briefSourceId))}>
        {c.sourcesLabel(source.sourcesCount)}
      </Item>}
      {h.onChangeViews && <Item icon={LayoutGrid} test="surface-toggle-plan-views" onClick={act(h.onChangeViews)}>
        {h.showFullPlan ? c.impactView : c.diagramViews}
      </Item>}
      {h.onSampleFollowUp && <Item icon={MessageSquarePlus} test="surface-sample-followup" onClick={act(h.onSampleFollowUp)}>{c.simulateMessage}</Item>}
      {s?.history.length ? <Item icon={ArrowLeft} onClick={act(s.goBack)}>{fr ? "Espace précédent" : "Previous space"}</Item> : null}
      {h.onFork && !h.isStreaming && <Item icon={GitFork} onClick={act(h.onFork)} test="space-fork">{c.createPlanB}</Item>}
      {h.canCompare && <Item icon={Columns2} test="space-compare" label={c.compareAria} onClick={act(h.onOpenCompare)}>{c.compare}</Item>}
      {s && <Item icon={StickyNote} test="forma-note-toggle" arrow onClick={() => go("note")}>{s.decisionNote || (fr ? "Ajouter une note" : "Add a note")}</Item>}
      {s && (s.canUndo || s.canRedo) && !locked && !h.isStreaming &&
        <Item icon={History} test="space-history" arrow onClick={() => go("history")}>{names.history}</Item>}
      {h.onExport && !h.isStreaming && <Item icon={Download} label={c.exportAria} test="space-export" arrow onClick={() => go("export")}>
        {fr ? "Exporter ou sauvegarder" : "Export or back up"}
      </Item>}
      <hr/>
      {!h.isStreaming && s && item && <Item icon={locked ? Unlock : Lock} test="space-lock" onClick={act(() => s.toggleWorkspaceStatus(item.id))}>
        {locked ? c.unlockDecision : c.lockDecision}
      </Item>}
      <Item icon={Code2} label={h.inspectorOpen ? c.closeInspectorAria : c.openInspectorAria} test="space-inspector"
        onClick={act(h.onToggleInspector)}>{fr ? "Inspecter OpenUI" : "Inspect OpenUI"}</Item>
      <Item icon={Settings2} test="space-settings" onClick={() => go("settings")} arrow>{names.settings}</Item>
      {status === "failed" && <p className="fs-caption" role="alert">{fr ? "Stockage indisponible. Télécharge une sauvegarde avant de fermer." :
        "Storage unavailable. Back up this space before closing."}</p>}
    </>}
    {page === "history" && s && <>
      {s.canUndo && <Item icon={ArrowLeft} test="history-undo" onClick={act(s.undo)}>{c.undo}</Item>}
      {s.canRedo && <Item icon={ArrowRight} test="history-redo" onClick={act(s.redo)}>{fr ? "Rétablir" : "Redo"}</Item>}
      {s.previousSnapshot && h.onShowBefore && <Item icon={History} test="hold-to-compare" onClick={act(h.onShowBefore)}>
        {fr ? "Voir la version précédente" : "View previous version"}
      </Item>}
    </>}
    {page === "export" && <ExportMenu lang={lang} summaryOnly={h.summaryOnly} onBackup={act(backup)}
      onExport={kind => { close(); h.onExport?.(kind); }}/>}
    {page === "note" && s && <DecisionNoteBar note={s.decisionNote} lang={lang} onSave={text => { close(); s.updateWorkspaceNote(text); }}/>}
    {(page === "settings" || homeSettings) && <>
      <Item icon={h.theme === "dark" ? Sun : Moon} test="toggle-theme" onClick={act(h.onToggleTheme)}>
        {h.theme === "dark" ? c.switchLight : c.switchDark}
      </Item>
      {h.onLanguage && <Item icon={Languages} onClick={act(h.onLanguage)} test="toggle-language">{fr ? "English" : "Français"}</Item>}
      <Item icon={SlidersHorizontal} test="forma-connection-settings" label={c.connectionSettings}
        live={h.mode === "live" && h.liveAvailable ? "live" : "offline"} onClick={act(h.onOpenConnectLive)}>
        {fr ? "Connexion IA" : "AI connection"}
      </Item>
      {s && <Item icon={MonitorOff} test="forma-offline-setting" onClick={act(() => s.setMode(h.mode === "live" ? "instant" : "live"))}>
        {h.mode === "live" ? fr ? "Travailler hors ligne" : "Work offline" : fr ? "Reprendre avec l’IA" : "Resume with AI"}
      </Item>}
      <hr/>
      <Item icon={Upload} test="restore-backup" onClick={() => input.current?.click()}>{fr ? "Ouvrir un fichier .forma ou .openui" : "Open .forma or .openui file"}</Item>
      <input type="file" accept=".forma,.openui" hidden ref={input} onChange={(e) => { void choose(e.target.files?.[0]); }}/>
      {!showHome && !h.isStreaming && <>
        {h.canReset && <Item icon={RotateCcw} onClick={() => go("reset")}>{c.resetAria}</Item>}
        {!locked && <Item icon={Trash2} test="space-delete" onClick={() => go("delete")}>{names.delete}</Item>}
      </>}
      <p className="fs-caption">{fr ? "Tes espaces sont conservés dans ce navigateur. Garde une copie .forma avant d’effacer ses données." :
        "Spaces are saved in this browser. Keep a .forma copy before clearing its data."}</p>
    </>}
    {(page === "delete" || page === "reset") && item && s && <>
      <p className="fs-caption">{item.title} · {page === "delete" ? fr ? "Cette action supprime aussi les sources de cet espace." :
        "This also deletes sources attached to this space." : fr ? "Restaurer les valeurs de départ ?" : "Restore initial values?"}</p>
      <Item icon={Check} test="space-confirm" onClick={act(() => page === "delete" ? s.removeWorkspace(item.id) : h.onReset())}>
        {fr ? "Confirmer" : "Confirm"}
      </Item>
    </>}
  </div>;
}
