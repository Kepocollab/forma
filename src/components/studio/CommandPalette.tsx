import "./commandPalette.css";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight, Box, Clock3, Code2, Columns2, GitBranch, Globe, Languages, Layers,
  LayoutGrid, Lock, LockOpen, Moon, PieChart, Plus, Receipt, Search, Sun, TrendingUp, X,
} from "lucide-react";
import { usePanelPresence } from "./Popup";
import { deriveWorkspaceVerdict } from "@/engine/workspaceVerdict";
import { nextForkLabel } from "@/hooks/sessionHelpers";
import type { ContextLang } from "@/context/types";
import type { EverydayTool } from "@/engine/homePreview";
import type { SavedWorkspace } from "@/engine/workspaceStore";

export type StarterLaunchId = Exclude<EverydayTool, "quotes" | "project">;
export interface CommandPaletteProps {
  open: boolean; lang: ContextLang; theme: "light" | "dark"; showHome: boolean; isStreaming: boolean;
  inspectorOpen: boolean; workspaces: SavedWorkspace[]; activeWorkspaceId: string;
  onClose: () => void; onOpenSpace: (id: string) => void; onCreateStarter: (id: StarterLaunchId) => void;
  onBuildPrompt: (prompt: string) => void; onFork?: () => void; onCompare?: () => void;
  onToggleLock?: () => void; onToggleTheme: () => void; onToggleLanguage: () => void; onToggleInspector?: () => void;
}
interface PaletteItem {
  id: string; group: "spaces" | "actions" | "starters" | "prompt"; title: string;
  note?: string; pill?: string; search: string; testId?: string; icon: ReactNode; run: () => void;
}

const STARTERS: readonly { id: StarterLaunchId; en: string; fr: string; kw: string; icon: ReactNode }[] = [
  { id: "projection", en: "Projection simulator", fr: "Simulateur d’épargne", kw: "savings compound growth simulateur epargne projection", icon: <TrendingUp size={15} aria-hidden="true" /> },
  { id: "budget", en: "Budget split", fr: "Budget mensuel", kw: "budget split allocation income depenses repartition", icon: <PieChart size={15} aria-hidden="true" /> },
  { id: "matrix", en: "Decision matrix", fr: "Matrice de choix", kw: "matrix weighted criteria compare matrice choix", icon: <LayoutGrid size={15} aria-hidden="true" /> },
  { id: "map", en: "World map", fr: "Carte du monde", kw: "map places cities geography carte monde lieux", icon: <Globe size={15} aria-hidden="true" /> },
  { id: "room", en: "Room layout", fr: "Plan d’espace", kw: "room floor spatial studio furniture plan piece", icon: <Box size={15} aria-hidden="true" /> },
  { id: "review", en: "Flashcards", fr: "Cartes mémo", kw: "flashcards review deck study memo cartes", icon: <Layers size={15} aria-hidden="true" /> },
  { id: "day", en: "My day", fr: "Ma journée", kw: "day schedule tasks time blocks journee taches", icon: <Clock3 size={15} aria-hidden="true" /> },
  { id: "ledger", en: "My spending", fr: "Mes dépenses", kw: "ledger expenses spending money depenses comptes", icon: <Receipt size={15} aria-hidden="true" /> },
];

const foldText = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
function truncateNote(raw?: string): string | undefined {
  const clean = raw?.trim().replace(/\s+/gu, " ");
  return !clean ? undefined : clean.length > 72 ? `${clean.slice(0, 71).trimEnd()}…` : clean;
}

export function CommandPalette(props: CommandPaletteProps) {
  const { open, lang, theme, showHome, isStreaming, inspectorOpen, workspaces, activeWorkspaceId } = props;
  const fr = lang === "fr";
  const mounted = usePanelPresence(open, 220);
  const closing = !open;
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const skipRestoreRef = useRef(false);
  const pointerActiveRef = useRef(false);
  const propsRef = useRef(props);
  propsRef.current = props;
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const closeEvent = useEffectEvent(props.onClose);
  const dismiss = () => { skipRestoreRef.current = false; closeEvent(); };

  useLayoutEffect(() => {
    if (!open) return;
    skipRestoreRef.current = false;
    prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery(""); setActiveIndex(0);
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dismiss(); return; }
      if (event.key !== "Tab") return;
      event.preventDefault();
      if (document.activeElement === inputRef.current) closeBtnRef.current?.focus({ preventScroll: true });
      else inputRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (!skipRestoreRef.current && prevFocusRef.current?.isConnected) prevFocusRef.current.focus({ preventScroll: true });
    };
  }, [open]);

  const spaceItems = useMemo<PaletteItem[]>(() => {
    if (!mounted) return [];
    return [...workspaces].sort((a, b) => b.updatedAt - a.updatedAt).map((ws) => {
      const verdict = deriveWorkspaceVerdict(ws, lang);
      const note = truncateNote(ws.note);
      const pill = verdict.pill || (!showHome && ws.id === activeWorkspaceId ? (fr ? "Ouvert" : "Open") : undefined);
      return {
        id: `space-${ws.id}`, group: "spaces", title: ws.title, note, pill, testId: `command-space-${ws.id}`,
        search: foldText([ws.title, note ?? "", pill ?? "", ws.scenarioId].join(" ")),
        icon: ws.status === "locked" ? <Lock size={15} aria-hidden="true" /> : <Layers size={15} aria-hidden="true" />,
        run: () => propsRef.current.onOpenSpace(ws.id),
      };
    });
  }, [mounted, workspaces, lang, fr, showHome, activeWorkspaceId]);

  const hasFork = Boolean(props.onFork), hasCompare = Boolean(props.onCompare);
  const hasToggleLock = Boolean(props.onToggleLock), hasToggleInspector = Boolean(props.onToggleInspector);
  const actionItems = useMemo<PaletteItem[]>(() => {
    if (!mounted) return [];
    const active = workspaces.find((w) => w.id === activeWorkspaceId);
    const list: PaletteItem[] = [];
    if (!showHome && active && active.status !== "locked" && !isStreaming && hasFork) {
      const forkLabel = nextForkLabel(active.title, workspaces.map((w) => w.title));
      list.push({
        id: "action-fork", group: "actions", title: fr ? `Créer ${forkLabel}` : `Create ${forkLabel}`,
        pill: forkLabel, testId: "command-action-fork", search: foldText(`create fork branch duplicate variant ${forkLabel}`),
        icon: <GitBranch size={15} aria-hidden="true" />, run: () => propsRef.current.onFork?.(),
      });
    }
    if (workspaces.length >= 2 && hasCompare) {
      list.push({
        id: "action-compare", group: "actions", title: fr ? "Comparer les espaces" : "Compare spaces",
        testId: "command-action-compare", search: foldText("compare spaces diff side by side comparer ecart"),
        icon: <Columns2 size={15} aria-hidden="true" />, run: () => propsRef.current.onCompare?.(),
      });
    }
    if (!showHome && active && !isStreaming && hasToggleLock) {
      const locked = active.status === "locked";
      list.push({
        id: "action-lock", group: "actions",
        title: locked ? (fr ? "Déverrouiller l’espace" : "Unlock space") : (fr ? "Verrouiller l’espace" : "Lock space"),
        testId: "command-action-lock", search: foldText("lock unlock space decision verrouiller deverrouiller"),
        icon: locked ? <LockOpen size={15} aria-hidden="true" /> : <Lock size={15} aria-hidden="true" />,
        run: () => propsRef.current.onToggleLock?.(),
      });
    }
    list.push({
      id: "action-theme", group: "actions", testId: "command-action-theme",
      title: theme === "dark" ? (fr ? "Passer au thème clair" : "Switch to Light theme") : (fr ? "Passer au thème sombre" : "Switch to Dark theme"),
      search: foldText("theme dark light mode appearance theme clair sombre"),
      icon: theme === "dark" ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />,
      run: () => propsRef.current.onToggleTheme(),
    });
    list.push({
      id: "action-language", group: "actions", title: fr ? "Switch to English" : "Passer en français",
      testId: "command-action-language", search: foldText("language french english francais anglais lang"),
      icon: <Languages size={15} aria-hidden="true" />, run: () => propsRef.current.onToggleLanguage(),
    });
    if (!showHome && active && hasToggleInspector) {
      list.push({
        id: "action-inspector", group: "actions", testId: "command-action-inspector",
        title: inspectorOpen ? (fr ? "Fermer le code OpenUI" : "Close OpenUI code") : (fr ? "Ouvrir le code OpenUI" : "Open OpenUI code"),
        search: foldText("openui code inspector source inspecteur"),
        icon: <Code2 size={15} aria-hidden="true" />, run: () => propsRef.current.onToggleInspector?.(),
      });
    }
    return list;
  }, [mounted, workspaces, activeWorkspaceId, showHome, isStreaming, theme, fr, inspectorOpen, hasFork, hasCompare, hasToggleLock, hasToggleInspector]);

  const starterItems = useMemo<PaletteItem[]>(() => STARTERS.map((tool) => ({
    id: `starter-${tool.id}`, group: "starters", title: fr ? tool.fr : tool.en, testId: `start-${tool.id}`,
    search: foldText(`${tool.en} ${tool.fr} ${tool.kw}`), icon: tool.icon, run: () => propsRef.current.onCreateStarter(tool.id),
  })), [fr]);

  const trimmedQuery = query.trim();
  const filteredGroups = useMemo(() => {
    const tokens = foldText(query).split(/\s+/).filter(Boolean);
    const match = (item: PaletteItem) => tokens.length === 0 || tokens.every((tok) => item.search.includes(tok));
    const spaces = spaceItems.filter(match), actions = actionItems.filter(match), starters = starterItems.filter(match);
    const groups: { id: string; label: string; items: PaletteItem[] }[] = [];
    if (spaces.length) groups.push({ id: "spaces", label: fr ? "Espaces" : "Spaces", items: spaces });
    if (actions.length) groups.push({ id: "actions", label: "Actions", items: actions });
    if (starters.length) groups.push({ id: "starters", label: fr ? "Outils prêts" : "Starter tools", items: starters });
    if (trimmedQuery) {
      groups.push({
        id: "prompt", label: fr ? "Nouvelle création" : "New space",
        items: [{
          id: "build-prompt", group: "prompt", pill: "↵", testId: "command-palette-build-prompt", search: trimmedQuery,
          title: fr ? `Créer un espace : « ${trimmedQuery} »` : `Build new space: "${trimmedQuery}"`,
          icon: <Plus size={15} aria-hidden="true" />, run: () => propsRef.current.onBuildPrompt(trimmedQuery),
        }],
      });
    }
    return groups;
  }, [query, trimmedQuery, spaceItems, actionItems, starterItems, fr]);

  const flatItems = useMemo(() => filteredGroups.flatMap((g) => g.items), [filteredGroups]);
  const safeIndex = flatItems.length === 0 ? -1 : Math.min(activeIndex, flatItems.length - 1);
  const activeItem = safeIndex >= 0 ? flatItems[safeIndex] : undefined;
  useEffect(() => { if (open && activeItem) itemRefs.current.get(activeItem.id)?.scrollIntoView({ block: "nearest" }); }, [open, activeItem]);
  if (!mounted) return null;

  const execute = (item: PaletteItem) => { skipRestoreRef.current = true; closeEvent(); item.run(); };
  return (
    <div inert={closing} className="forma-cmd-overlay">
      <button type="button" aria-hidden="true" tabIndex={-1} onClick={dismiss} data-closing={closing ? "true" : "false"} className="forma-scrim forma-backdrop-scrim absolute inset-0 cursor-default" />
      <div role="dialog" aria-modal="true" aria-label={fr ? "Palette de commandes" : "Command palette"} data-testid="forma-command-palette" data-closing={closing ? "true" : "false"} className={`forma-cmd-sheet forma-modal-sheet forma-glass-modal relative ${closing ? "pointer-events-none" : ""}`}>
        <div className="forma-cmd-head">
          <div className="forma-cmd-input-wrap forma-focus-glow">
            <Search size={16} strokeWidth={1.8} aria-hidden="true" />
            <input ref={inputRef} type="text" value={query} data-testid="command-palette-input" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="forma-cmd-listbox" aria-activedescendant={activeItem ? `forma-cmd-opt-${activeItem.id}` : undefined} aria-label={fr ? "Rechercher un espace, une action ou un outil" : "Search spaces, actions, or tools"} placeholder={fr ? "Espace, action, outil ou demande libre…" : "Search spaces, actions, tools, or prompt…"} autoComplete="off" spellCheck={false} className="forma-cmd-input" onChange={(e) => { setQuery(e.target.value); setActiveIndex(0); }} onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "ArrowDown") { e.preventDefault(); pointerActiveRef.current = false; if (flatItems.length) setActiveIndex((i) => (i + 1) % flatItems.length); }
              else if (e.key === "ArrowUp") { e.preventDefault(); pointerActiveRef.current = false; if (flatItems.length) setActiveIndex((i) => (i - 1 + flatItems.length) % flatItems.length); }
              else if (e.key === "Enter" && activeItem) { e.preventDefault(); execute(activeItem); }
            }} />
          </div>
          <button ref={closeBtnRef} type="button" onClick={dismiss} aria-label={fr ? "Fermer la palette" : "Close command palette"} className="forma-press forma-ghost inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--fg-muted)]">
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        <div id="forma-cmd-listbox" role="listbox" aria-label={fr ? "Résultats" : "Results"} className="forma-cmd-list" onPointerMove={() => { pointerActiveRef.current = true; }}>
          {filteredGroups.map((group) => (
            <div key={group.id} className="forma-cmd-group" data-group={group.id}>
              <div className="forma-cmd-group-label">{group.label}</div>
              {group.items.map((item) => {
                const isActive = activeItem?.id === item.id;
                return (
                  <button key={item.id} id={`forma-cmd-opt-${item.id}`} ref={(el) => { if (el) itemRefs.current.set(item.id, el); else itemRefs.current.delete(item.id); }} type="button" role="option" aria-selected={isActive} data-active={isActive ? "true" : "false"} data-kind={item.group} data-testid={item.testId} className="forma-cmd-item forma-focus-glow" onMouseMove={() => { if (!pointerActiveRef.current) return; const idx = flatItems.findIndex((x) => x.id === item.id); if (idx >= 0) setActiveIndex(idx); }} onClick={() => execute(item)}>
                    <span className="forma-cmd-icon">{item.icon}</span>
                    <span className="forma-cmd-main">
                      <span className="forma-cmd-title">{item.title}</span>
                      {item.note && <span className="forma-cmd-note">{item.note}</span>}
                    </span>
                    {item.pill ? <span className="forma-cmd-pill">{item.pill}</span> : <ArrowRight size={14} className="shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="forma-cmd-foot">
          <span>{fr ? "↑↓ naviguer · ↵ ouvrir" : "↑↓ navigate · ↵ open"}</span>
          <kbd className="forma-cmd-kbd">Esc</kbd>
        </div>
      </div>
    </div>
  );
}
