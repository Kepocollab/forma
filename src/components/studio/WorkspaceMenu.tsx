import {
  ArrowLeft, ArrowRight, Check, ChevronRight, Code2, Columns2, Cpu, Download, FileText, GitFork, History, Languages,
  LayoutGrid, Lock, MessageSquarePlus, MonitorOff, Moon, RotateCcw, Settings2, SlidersHorizontal, StickyNote, Sun, Trash2, Unlock,
  Upload, type LucideIcon,
} from "lucide-react";
import { useRef, type ReactNode } from "react";
import { getChromeCopy } from "../chromeCopy";
import { DecisionNoteBar } from "../DecisionNoteBar";
import { ExportMenu } from "../ExportMenu";
import type { TopBarProps } from "../TopBar";
import { briefContent, downloadTextFile } from "@/engine/exportSurface";
import { MAX_BACKUP_BYTES, readBackup, writeBackup } from "@/engine/localBackup";
import { DEFAULT_GATEWAY_MODELS } from "@/engine/liveShared";
import { nextForkLabel, slugifyFilename } from "@/hooks/sessionHelpers";
import { localStatus } from "@/engine/storageStatus";
import { setTabDraft, tabDrafts } from "@/engine/tabDraft";

export type MenuPage = "main" | "advanced" | "export" | "note" | "settings" | "delete" | "reset" | "history";
type Props = {
  header: TopBarProps; page: MenuPage; go: (next: MenuPage) => void; close: () => void;
  status: "saved" | "pending" | "failed";
};

function formatModelOption(id: string): string {
  const short = id.includes("/") ? id.split("/")[1] ?? id : id;
  const tier = /(?:pro|sonnet|gpt-4\.1$|gpt-5$|opus)/i.test(short) ? "Pro"
    : /(?:flash|mini|nano|haiku|neon)/i.test(short) ? "Fast" : "";
  const pretty = short
    .replace(/^gemini-/, "Gemini ")
    .replace(/^gpt-/, "GPT-")
    .replace(/^claude-/, "Claude ")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
  return tier ? `${pretty} · ${tier}` : pretty;
}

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
    main: showHome ? fr ? "Réglages" : "Settings" : c.workspaceActions, advanced: fr ? "Avancé" : "Advanced", history: fr ? "Historique" : "History",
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
  const parent = page === "reset" || page === "delete" ? "settings" : "main";
  const forkLabel = item ? nextForkLabel(item.title, (s?.workspaces ?? []).map((w) => w.title)) : c.planBShort;
  const baseModels = s?.liveStatus.models.length ? s.liveStatus.models : DEFAULT_GATEWAY_MODELS;
  const currentModel = s?.liveStatus.model || baseModels[0] || "";
  const modelOptions = currentModel && !baseModels.includes(currentModel) ? [currentModel, ...baseModels] : baseModels;
  return <div data-testid="space-menu" className="fs-menu" role={page === "note" ? "group" : "menu"} aria-label={names[page]} data-page={page}>
    <div key={page} className="fs-menu-page">
    {page !== "main" && <button type="button" className="fs-item fs-back" role={page === "note" ? undefined : "menuitem"}
      aria-label={(fr ? "Retour : " : "Back to ") + names[parent]} onClick={() => go(parent)}>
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
      {h.onFork && !h.isStreaming && <Item icon={GitFork} onClick={act(h.onFork)} test="space-fork">{fr ? `Créer ${forkLabel}` : `Create ${forkLabel}`}</Item>}
      {h.canCompare && <Item icon={Columns2} test="space-compare" label={c.compareAria} onClick={act(h.onOpenCompare)}>{c.compare}</Item>}
      {s && <Item icon={StickyNote} test="forma-note-toggle" arrow onClick={() => go("note")}>{s.decisionNote ? fr ? "Modifier ma note" : "Edit note" : fr ? "Ajouter une note" : "Add a note"}</Item>}
      {s && (s.canUndo || s.canRedo || s.history.length > 0) && !locked && !h.isStreaming &&
        <Item icon={History} test="space-history" arrow onClick={() => go("history")}>{names.history}</Item>}
      {h.onExport && !h.isStreaming && <Item icon={Download} label={c.exportAria} test="space-export" arrow onClick={() => go("export")}>
        {fr ? "Exporter ou sauvegarder" : "Export or back up"}
      </Item>}
      <hr/>
      {!h.isStreaming && s && item && <Item icon={locked ? Unlock : Lock} test="space-lock" onClick={act(() => s.toggleWorkspaceStatus(item.id))}>
        {locked ? c.unlockDecision : c.lockDecision}
      </Item>}
      <Item icon={Code2} arrow test="space-advanced" onClick={() => go("advanced")}>{names.advanced}</Item>
      <Item icon={Settings2} test="space-settings" onClick={() => go("settings")} arrow>{names.settings}</Item>
      {status === "failed" && <p className="fs-caption" role="alert">{fr ? "Stockage indisponible. Télécharge une sauvegarde avant de fermer." :
        "Storage unavailable. Back up this space before closing."}</p>}
    </>}
    {page === "advanced" && <>
      <Item icon={Code2} label={h.inspectorOpen ? c.closeInspectorAria : c.openInspectorAria} test="space-inspector"
        onClick={act(h.onToggleInspector)}>{h.inspectorOpen ? c.closeInspectorAria : fr ? "Inspecter OpenUI" : "Inspect OpenUI"}</Item>
      <p className="fs-caption">{fr ? "Voir le code qui relie les objets à leurs valeurs." : "View the code linking objects to their values."}</p>
    </>}
    {page === "history" && s && <>
      {s.history.length ? <Item icon={ArrowLeft} onClick={act(s.goBack)}>{fr ? "Espace précédent" : "Previous space"}</Item> : null}
      {s.canUndo && <Item icon={ArrowLeft} test="history-undo" onClick={act(s.undo)}>{c.undo}</Item>}
      {s.canRedo && <Item icon={ArrowRight} test="history-redo" onClick={act(s.redo)}>{fr ? "Rétablir" : "Redo"}</Item>}
      {s.previousSnapshot && h.onShowBefore && <Item icon={History} test="hold-to-compare" onClick={act(h.onShowBefore)}>
        {fr ? "Voir la version précédente" : "View previous version"}
      </Item>}
    </>}
    {page === "export" && <ExportMenu lang={lang} summaryOnly={h.summaryOnly} onBackup={act(backup)}
      filename={item && slugifyFilename(item.title)} hasNote={!!s?.decisionNote}
      noteInBrief={Boolean(s?.decisionNote && briefContent({ code: s.code, state: s.liveState, note: s.decisionNote }).note)}
      onExport={kind => { close(); h.onExport?.(kind); }}/>}
    {page === "note" && s && <DecisionNoteBar note={s.decisionNote} lang={lang} onSave={text => { close(); s.updateWorkspaceNote(text); }}/>}
    {(page === "settings" || homeSettings) && <>
      <Item icon={h.theme === "dark" ? Sun : Moon} test="toggle-theme" onClick={act(h.onToggleTheme)}>
        {h.theme === "dark" ? c.switchLight : c.switchDark}
      </Item>
      {h.onLanguage && <Item icon={Languages} onClick={act(h.onLanguage)} test="toggle-language">{fr ? "English" : "Français"}</Item>}
      {s && (
        <label className="fs-model-row">
          <Cpu size={16} aria-hidden />
          <span className="fs-model-label">{fr ? "Modèle IA" : "AI model"}</span>
          <select
            data-testid="space-model-select"
            aria-label={fr ? "Modèle IA" : "AI model"}
            className="fs-model-select forma-focus-glow"
            value={currentModel}
            onChange={(event) => s.selectLiveModel(event.target.value)}
          >
            {modelOptions.map((modelId) => (
              <option key={modelId} value={modelId}>{formatModelOption(modelId)}</option>
            ))}
          </select>
        </label>
      )}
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
      <p className="fs-caption" data-testid="connection-scope">
        {fr ? "Sauvegarde dans ce navigateur. " : "Saved in this browser. "}
        {h.mode === "live"
          ? fr ? "Les demandes traitées par l’IA sont envoyées au fournisseur configuré." : "AI requests are sent to your configured provider."
          : fr ? "Hors ligne, aucune demande n’est envoyée à l’IA." : "Offline requests are not sent to AI."}
      </p>
    </>}
    {(page === "delete" || page === "reset") && item && s && <>
      <p className="fs-caption [overflow-wrap:anywhere]"><strong>{item.title}</strong><br/>
        {page === "delete" ? fr ? "Cet espace et ses sources seront supprimés. Les autres espaces ne changeront pas." :
          "This space and its sources will be deleted. Other spaces will not change." :
          fr ? "Rétablir les valeurs de départ sans supprimer cet espace ni sa note ?" :
          "Restore initial values without deleting this space or its note?"}</p>
      <Item icon={Check} test="space-confirm" onClick={act(() => page === "delete" ? s.removeWorkspace(item.id) : h.onReset())}>
        {page === "delete" ? fr ? "Supprimer cet espace" : "Delete this space"
          : fr ? "Rétablir les valeurs" : "Restore values"}
      </Item>
    </>}
    </div>
  </div>;
}
