import { ArrowLeft, Check, ChevronRight } from "lucide-react";
import { useLayoutEffect, type ReactNode } from "react";
import { getChromeCopy } from "../chromeCopy";
import { DecisionNoteBar } from "../DecisionNoteBar";
import { ExportMenu } from "../ExportMenu";
import type { TopBarProps } from "../TopBar";
import { ModelBrandIcon } from "./AiBrandIcons";
import { formatModelName, modelFamilyKey } from "./FormaModelPicker";
import { KbdHint } from "./KbdHint";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { briefContent, downloadTextFile } from "@/engine/exportSurface";
import { MAX_BACKUP_BYTES, readBackup, writeBackup } from "@/engine/localBackup";
import { DEFAULT_GATEWAY_MODELS } from "@/engine/liveShared";
import { nextForkLabel, slugifyFilename } from "@/hooks/sessionHelpers";
import { tabDrafts } from "@/engine/tabDraft";

export type MenuPage = "main" | "advanced" | "export" | "note" | "settings" | "models" | "delete" | "reset" | "history";
type Props = {
  header: TopBarProps; page: MenuPage; go: (next: MenuPage) => void; close: () => void;
  status: "saved" | "pending" | "failed";
};

function Item({ children, onClick, arrow, confirm, test, label, live, hint, keys }: {
  children: ReactNode; onClick: () => void; arrow?: boolean; confirm?: boolean; test?: string;
  label?: string; live?: "live" | "offline"; hint?: ReactNode; keys?: string;
}) {
  return <button type="button" className="fs-item forma-press text-[14px]" onClick={onClick} data-testid={test} role="menuitem"
    aria-label={label} aria-keyshortcuts={keys} data-live-status={live}>
    {confirm && <Check size={15} aria-hidden="true" />}<span>{children}</span>{hint ? <span className="ms-auto inline-flex">{hint}</span> : null}{arrow && <ChevronRight className="fs-next" size={14} aria-hidden="true" />}
  </button>;
}

export function WorkspaceMenu({ header: h, page, go, close, status }: Props) {
  const { session: s, source, showHome, lang = "en" } = h;
  const fr = lang === "fr";
  const c = getChromeCopy(lang);
  const roving = useRovingHighlight(".fs-item");
  const { clear: clearRoving } = roving;
  // A page swap replaces every option: drop the stale pill before Popup refocuses.
  useLayoutEffect(() => { clearRoving(); }, [page, clearRoving]);
  const item = s?.workspaces.find((w) => w.id === s.activeWorkspaceId);
  const locked = item?.status === "locked";
  const act = (fn?: () => void) => () => { close(); fn?.(); };
  const names = {
    main: showHome ? (fr ? "Réglages" : "Settings") : c.workspaceActions,
    advanced: fr ? "Avancé" : "Advanced",
    history: fr ? "Historique" : "History",
    export: c.exportLabel,
    note: c.noteLabel,
    settings: fr ? "Réglages" : "Settings",
    models: fr ? "Modèle" : "Model",
    delete: fr ? "Supprimer l’espace" : "Delete space",
    reset: c.resetAria,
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
  const parent: MenuPage = page === "models" ? (showHome ? "main" : "settings") : (page === "reset" || page === "delete" ? "settings" : "main");
  const forkLabel = item ? nextForkLabel(item.title, (s?.workspaces ?? []).map((w) => w.title)) : c.planBShort;
  const rawModels = s?.liveStatus.models.length ? s.liveStatus.models : DEFAULT_GATEWAY_MODELS;
  const isGateway = !s?.liveStatus.provider || s.liveStatus.provider === "openui-gateway" || s.liveStatus.provider === "none";
  const gatewayFree = isGateway ? rawModels.filter((id) => /(?:-free|:free)$/i.test(id)) : rawModels;
  const baseModels = gatewayFree.length > 0 ? gatewayFree : DEFAULT_GATEWAY_MODELS;
  const rawCurrent = s?.liveStatus.model || "";
  const currentModel = (isGateway && !/(?:-free|:free)$/i.test(rawCurrent)) ? (baseModels[0] ?? "") : (rawCurrent || baseModels[0] || "");
  const modelOptions = currentModel && !baseModels.includes(currentModel) ? [currentModel, ...baseModels] : baseModels;
  const groupedModels = (() => {
    const map = new Map<string, string[]>();
    const seenLabels = new Set<string>();
    for (const id of modelOptions) {
      const label = formatModelName(id).toLowerCase();
      if (seenLabels.has(label)) continue;
      seenLabels.add(label);
      const fam = modelFamilyKey(id);
      const list = map.get(fam) ?? [];
      list.push(id);
      map.set(fam, list);
    }
    return [...map.values()];
  })();

  return <div data-testid="space-menu" className="fs-menu forma-roving-host" role={page === "note" ? "group" : "menu"} aria-label={names[page]} data-page={page}
    ref={roving.containerRef} onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
    onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
    <RovingPill style={roving.pillStyle} />
    <div key={page} className="fs-menu-page">
    {page !== "main" && <button type="button" className="fs-item fs-back text-[14px]" role={page === "note" ? undefined : "menuitem"}
      aria-label={(fr ? "Retour : " : "Back to ") + names[parent]} onClick={() => go(parent)}>
      <ArrowLeft size={16} aria-hidden="true" /><span>{names[page]}</span>
    </button>}
    {page === "main" && !showHome && <>
      {!!source?.sourcesCount && <Item test="surface-sources-trigger" onClick={act(() => source.openSource(source.briefSourceId))}>
        {c.sourcesLabel(source.sourcesCount)}
      </Item>}
      {h.onChangeViews && <Item test="surface-toggle-plan-views" onClick={act(h.onChangeViews)}>
        {h.showFullPlan ? c.impactView : c.diagramViews}
      </Item>}
      {h.onSampleFollowUp && <Item test="surface-sample-followup" onClick={act(h.onSampleFollowUp)}>{c.simulateMessage}</Item>}
      {h.onFork && !h.isStreaming && <Item onClick={act(h.onFork)} test="space-fork">{fr ? `Créer ${forkLabel}` : `Create ${forkLabel}`}</Item>}
      {h.canCompare && <Item test="space-compare" label={c.compareAria} onClick={act(h.onOpenCompare)}>{c.compare}</Item>}
      {s && <Item test="forma-note-toggle" arrow onClick={() => go("note")}>{s.decisionNote ? (fr ? "Modifier ma note" : "Edit note") : (fr ? "Ajouter une note" : "Add a note")}</Item>}
      {s && (s.canUndo || s.canRedo || s.history.length > 0) && !locked && !h.isStreaming &&
        <Item test="space-history" arrow onClick={() => go("history")}>{names.history}</Item>}
      {h.onExport && !h.isStreaming && <Item label={c.exportAria} test="space-export" arrow onClick={() => go("export")}>
        {fr ? "Exporter ou sauvegarder" : "Export or back up"}
      </Item>}
      <hr />
      {!h.isStreaming && s && item && <Item test="space-lock" onClick={act(() => s.toggleWorkspaceStatus(item.id))}>
        {locked ? c.unlockDecision : c.lockDecision}
      </Item>}
      <Item arrow test="space-advanced" onClick={() => go("advanced")}>{names.advanced}</Item>
      <Item test="space-settings" onClick={() => go("settings")} arrow>{names.settings}</Item>
      {status === "failed" && <p className="fs-caption text-[12px] leading-snug" role="alert">{fr ? "Stockage indisponible. Télécharge une sauvegarde avant de fermer." :
        "Storage unavailable. Back up this space before closing."}</p>}
    </>}
    {page === "advanced" && <>
      <Item label={h.inspectorOpen ? c.closeInspectorAria : (fr ? "Voir le code OpenUI Lang" : "View OpenUI Lang code")} test="space-inspector"
        onClick={act(h.onToggleInspector)}>{h.inspectorOpen ? c.closeInspectorAria : (fr ? "Voir le code" : "View code")}</Item>
      <p className="fs-caption text-[12px] leading-snug">{fr ? "Inspecter OpenUI Lang révèle le code qui relie les objets à leurs valeurs." : "Inspect OpenUI Lang shows the code linking objects to their values."}</p>
    </>}
    {page === "history" && s && <>
      {s.history.length ? <Item onClick={act(s.goBack)}>{fr ? "Espace précédent" : "Previous space"}</Item> : null}
      {s.canUndo && <Item test="history-undo" onClick={act(s.undo)}>{c.undo}</Item>}
      {s.canRedo && <Item test="history-redo" onClick={act(s.redo)}>{fr ? "Rétablir" : "Redo"}</Item>}
      {s.previousSnapshot && h.onShowBefore && <Item test="hold-to-compare" onClick={act(h.onShowBefore)}>
        {fr ? "Voir la version précédente" : "View previous version"}
      </Item>}
    </>}
    {page === "export" && <ExportMenu lang={lang} summaryOnly={h.summaryOnly} onBackup={act(backup)}
      filename={item && slugifyFilename(item.title)} hasNote={!!s?.decisionNote}
      noteInBrief={Boolean(s?.decisionNote && briefContent({ code: s.code, state: s.liveState, note: s.decisionNote }).note)}
      onExport={(kind) => { close(); h.onExport?.(kind); }} />}
    {page === "note" && s && <DecisionNoteBar note={s.decisionNote} lang={lang} onSave={(text) => { close(); s.updateWorkspaceNote(text); }} />}
    {(page === "settings" || homeSettings) && <>
      {s && (
        <Item test="space-model-select" label={fr ? "Modèle" : "Model"} arrow onClick={() => go("models")}>
          <span className="inline-flex min-w-0 items-center gap-2">
            <ModelBrandIcon modelId={currentModel} size={15} />
            <span className="truncate">{formatModelName(currentModel)}</span>
          </span>
        </Item>
      )}
      <Item test="toggle-theme" keys="Alt+T" hint={<KbdHint shortcut={{ alt: true, key: "T" }} />} onClick={act(h.onToggleTheme)}>
        {h.theme === "dark" ? (fr ? "Passer en mode clair" : "Switch to light theme") : (fr ? "Passer en mode sombre" : "Switch to dark theme")}
      </Item>
      {h.onLanguage && <Item onClick={act(h.onLanguage)} test="toggle-language">{fr ? "English" : "Français"}</Item>}
      <Item test="forma-connection-settings" label={c.connectionSettings}
        live={h.mode === "live" && h.liveAvailable ? "live" : "offline"} onClick={act(h.onOpenConnectLive)}>
        {fr ? "Fournisseur IA" : "AI provider"}
      </Item>
      {!showHome && !h.isStreaming && (h.canReset || !locked) && <>
        <hr />
        {h.canReset && <Item onClick={() => go("reset")}>{c.resetAria}</Item>}
        {!locked && <Item test="space-delete" onClick={() => go("delete")}>{names.delete}</Item>}
      </>}
    </>}
    {page === "models" && s && <>
      {groupedModels.map((group, gi) => (
        <div key={group[0] ?? gi}>
          {gi > 0 ? <hr /> : null}
          {group.map((id) => (
            <Item key={id} test={`model-opt-${id}`} onClick={() => { s.selectLiveModel(id); go(parent); }}
              hint={id === currentModel ? <Check size={14} strokeWidth={2.2} className="text-[var(--signal)]" aria-hidden="true" /> : undefined}>
              <span className="inline-flex min-w-0 items-center gap-2.5">
                <ModelBrandIcon modelId={id} size={15} />
                <span className="truncate">{formatModelName(id)}</span>
              </span>
            </Item>
          ))}
        </div>
      ))}
    </>}
    {(page === "delete" || page === "reset") && item && s && <>
      <p className="fs-caption text-[12px] leading-snug [overflow-wrap:anywhere]"><strong>{item.title}</strong><br />
        {page === "delete" ? (fr ? "Cet espace et ses sources seront supprimés. Les autres espaces ne changeront pas." :
          "This space and its sources will be deleted. Other spaces will not change.") :
          (fr ? "Rétablir les valeurs de départ sans supprimer cet espace ni sa note ?" :
          "Restore initial values without deleting this space or its note?")}</p>
      <Item confirm test="space-confirm" onClick={act(() => page === "delete" ? s.removeWorkspace(item.id) : h.onReset())}>
        {page === "delete" ? (fr ? "Supprimer cet espace" : "Delete this space")
          : (fr ? "Rétablir les valeurs" : "Restore values")}
      </Item>
    </>}
    </div>
  </div>;
}
