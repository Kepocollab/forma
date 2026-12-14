import "./commandPalette.css";
import { ArrowRight, Plus, Search, X } from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ContextLang } from "@/context/types";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { formatShortcut } from "@/utils/platformShortcut";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { usePanelPresence } from "./Popup";
import { buildPaletteLists, foldPaletteText, type PaletteGroup, type PaletteItem, type StarterLaunchId } from "./paletteItems";

export type { StarterLaunchId } from "./paletteItems";

export interface CommandPaletteProps {
  open: boolean;
  lang: ContextLang;
  theme: "light" | "dark";
  showHome: boolean;
  isStreaming: boolean;
  inspectorOpen: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  canReset?: boolean;
  workspaces: SavedWorkspace[];
  activeWorkspaceId: string;
  onClose: () => void;
  onOpenSpace: (id: string) => void;
  onCreateStarter: (id: StarterLaunchId) => void;
  onBuildPrompt: (prompt: string) => void;
  onGoHome?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onReset?: () => void;
  onExportCopy?: () => void;
  onOpenConnect?: () => void;
  onFork?: () => void;
  onCompare?: () => void;
  onToggleLock?: () => void;
  onToggleTheme: () => void;
  onToggleLanguage: () => void;
  onToggleInspector?: () => void;
}

export function CommandPalette(props: CommandPaletteProps) {
  const { open, lang, theme, showHome, isStreaming, inspectorOpen, canUndo, canRedo, canReset, workspaces, activeWorkspaceId } = props;
  const fr = lang === "fr";
  const mounted = usePanelPresence(open, 220);
  const closing = !open;
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 480px)").matches,
  );
  const inputRef = useRef<HTMLInputElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const skipRestoreRef = useRef(false);
  const pointerDismissRef = useRef(false);
  const triggerFocusVisibleRef = useRef(false);
  const pointerActiveRef = useRef(false);
  const propsRef = useRef(props);
  propsRef.current = props;
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const roving = useRovingHighlight(".forma-cmd-item");
  const { showAt, clear } = roving;
  // The sheet unmounts between opens: never re-mount a stale pill.
  useLayoutEffect(() => { if (!mounted) clear(); }, [mounted, clear]);
  const closeEvent = useEffectEvent(props.onClose);
  const dismiss = (viaPointer = false) => {
    skipRestoreRef.current = false;
    pointerDismissRef.current = viaPointer;
    closeEvent();
  };

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(max-width: 480px)");
    const sync = () => setIsNarrow(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    skipRestoreRef.current = false;
    pointerDismissRef.current = false;
    prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    triggerFocusVisibleRef.current = Boolean(prevFocusRef.current?.matches?.(":focus-visible"));
    setQuery("");
    setActiveIndex(0);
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
      if (!skipRestoreRef.current && !pointerDismissRef.current) {
        const fallback = document.querySelector<HTMLElement>('[data-testid="space-command-palette"]');
        const target = prevFocusRef.current?.isConnected ? prevFocusRef.current : fallback;
        target?.focus({ preventScroll: true, focusVisible: triggerFocusVisibleRef.current } as FocusOptions & { focusVisible?: boolean });
      }
    };
  }, [open]);

  const hasGoHome = Boolean(props.onGoHome);
  const hasUndo = Boolean(props.onUndo);
  const hasRedo = Boolean(props.onRedo);
  const hasReset = Boolean(props.onReset);
  const hasExportCopy = Boolean(props.onExportCopy);
  const hasOpenConnect = Boolean(props.onOpenConnect);
  const hasFork = Boolean(props.onFork);
  const hasCompare = Boolean(props.onCompare);
  const hasToggleLock = Boolean(props.onToggleLock);
  const hasToggleInspector = Boolean(props.onToggleInspector);

  const lists = useMemo(() => {
    if (!mounted) return { spaces: [], actions: [], starters: [] };
    return buildPaletteLists({
      lang, theme, showHome, isStreaming, inspectorOpen, canUndo, canRedo, canReset, workspaces, activeWorkspaceId,
      onOpenSpace: (id) => propsRef.current.onOpenSpace(id),
      onCreateStarter: (id) => propsRef.current.onCreateStarter(id),
      onGoHome: hasGoHome ? () => propsRef.current.onGoHome?.() : undefined,
      onUndo: hasUndo ? () => propsRef.current.onUndo?.() : undefined,
      onRedo: hasRedo ? () => propsRef.current.onRedo?.() : undefined,
      onReset: hasReset ? () => propsRef.current.onReset?.() : undefined,
      onExportCopy: hasExportCopy ? () => propsRef.current.onExportCopy?.() : undefined,
      onOpenConnect: hasOpenConnect ? () => propsRef.current.onOpenConnect?.() : undefined,
      onFork: hasFork ? () => propsRef.current.onFork?.() : undefined,
      onCompare: hasCompare ? () => propsRef.current.onCompare?.() : undefined,
      onToggleLock: hasToggleLock ? () => propsRef.current.onToggleLock?.() : undefined,
      onToggleTheme: () => propsRef.current.onToggleTheme(),
      onToggleLanguage: () => propsRef.current.onToggleLanguage(),
      onToggleInspector: hasToggleInspector ? () => propsRef.current.onToggleInspector?.() : undefined,
    });
  }, [
    mounted, lang, theme, showHome, isStreaming, inspectorOpen, canUndo, canRedo, canReset, workspaces, activeWorkspaceId,
    hasGoHome, hasUndo, hasRedo, hasReset, hasExportCopy, hasOpenConnect, hasFork, hasCompare, hasToggleLock, hasToggleInspector,
  ]);

  const trimmedQuery = query.trim();
  const { filteredGroups, nonPromptMatches } = useMemo(() => {
    const tokens = foldPaletteText(query).split(/\s+/).filter(Boolean);
    const match = (item: PaletteItem) => tokens.length === 0 || tokens.every((tok) => item.search.includes(tok));
    const spaces = lists.spaces.filter(match);
    const actions = lists.actions.filter(match);
    const starters = lists.starters.filter(match);
    const groups: PaletteGroup[] = [];
    if (spaces.length) groups.push({ id: "spaces", label: fr ? "Espaces" : "Spaces", items: spaces });
    if (actions.length) groups.push({ id: "actions", label: "Actions", items: actions });
    if (starters.length) groups.push({ id: "starters", label: fr ? "Outils prêts" : "Starter tools", items: starters });
    if (trimmedQuery) {
      groups.push({
        id: "prompt", label: fr ? "Nouvelle création" : "New space",
        items: [{
          id: "build-prompt", group: "prompt", pill: "↵", testId: "command-palette-build-prompt", search: trimmedQuery,
          title: fr ? `Créer un espace : « ${trimmedQuery} »` : `Build new space: "${trimmedQuery}"`,
          icon: <Plus size={15} aria-hidden="true" />, restoresFocus: false,
          run: () => propsRef.current.onBuildPrompt(trimmedQuery),
        }],
      });
    }
    return { filteredGroups: groups, nonPromptMatches: spaces.length + actions.length + starters.length };
  }, [query, trimmedQuery, lists, fr]);

  const flatItems = useMemo(() => filteredGroups.flatMap((g) => g.items), [filteredGroups]);
  const safeIndex = flatItems.length === 0 ? -1 : Math.min(activeIndex, flatItems.length - 1);
  const activeItem = safeIndex >= 0 ? flatItems[safeIndex] : undefined;
  useEffect(() => {
    if (!open) return;
    const element = activeItem ? itemRefs.current.get(activeItem.id) ?? null : null;
    element?.scrollIntoView({ block: "nearest" });
    showAt(element);
  }, [open, activeItem, showAt]);
  if (!mounted) return null;

  const execute = (item: PaletteItem) => {
    skipRestoreRef.current = !item.restoresFocus;
    closeEvent();
    item.run();
  };
  const paletteShortcut = formatShortcut({ mod: true, shift: true, key: "K" });
  const placeholder = isNarrow
    ? (fr ? "Rechercher ou créer…" : "Search or build…")
    : (fr ? "Espace, action, outil ou demande…" : "Search spaces, actions, or prompt…");

  return (
    <div inert={closing} className="forma-cmd-overlay">
      <button type="button" aria-hidden="true" tabIndex={-1} onClick={() => dismiss(true)} data-closing={closing ? "true" : "false"} className="forma-scrim forma-backdrop-scrim absolute inset-0 cursor-default" />
      <div role="dialog" aria-modal="true" aria-label={fr ? "Palette de commandes" : "Command palette"} data-testid="forma-command-palette" data-closing={closing ? "true" : "false"} className={`forma-cmd-sheet forma-modal-sheet forma-glass-modal relative ${closing ? "pointer-events-none" : ""}`}>
        <div className="forma-cmd-head">
          <div className="forma-cmd-input-wrap forma-focus-glow">
            <Search size={16} strokeWidth={1.8} aria-hidden="true" />
            <input ref={inputRef} type="text" value={query} data-testid="command-palette-input" role="combobox"
              aria-expanded={flatItems.length > 0} aria-autocomplete="list" aria-controls="forma-cmd-listbox"
              aria-activedescendant={activeItem ? `forma-cmd-opt-${activeItem.id}` : undefined}
              aria-label={fr ? "Rechercher un espace, une action ou un outil" : "Search spaces, actions, or tools"}
              placeholder={placeholder} autoComplete="off" spellCheck={false} className="forma-cmd-input"
              onChange={(e) => { setQuery(e.target.value); setActiveIndex(0); }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "ArrowDown") { e.preventDefault(); pointerActiveRef.current = false; if (flatItems.length) setActiveIndex((i) => (i + 1) % flatItems.length); }
                else if (e.key === "ArrowUp") { e.preventDefault(); pointerActiveRef.current = false; if (flatItems.length) setActiveIndex((i) => (i - 1 + flatItems.length) % flatItems.length); }
                else if (e.key === "Home") { e.preventDefault(); pointerActiveRef.current = false; if (flatItems.length) setActiveIndex(0); }
                else if (e.key === "End") { e.preventDefault(); pointerActiveRef.current = false; if (flatItems.length) setActiveIndex(flatItems.length - 1); }
                else if (e.key === "Enter" && activeItem) { e.preventDefault(); execute(activeItem); }
              }} />
          </div>
          <button ref={closeBtnRef} type="button" onClick={(e) => dismiss(e.detail > 0)} aria-label={fr ? "Fermer la palette" : "Close command palette"} className="forma-press forma-ghost inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--fg-muted)]">
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        <div id="forma-cmd-listbox" role="listbox" aria-label={fr ? "Résultats" : "Results"} className="forma-cmd-list forma-roving-host" ref={roving.containerRef}
          onPointerMove={(event) => { pointerActiveRef.current = true; roving.onPointerMove(event); }}>
          <RovingPill style={roving.pillStyle} />
          {trimmedQuery && nonPromptMatches === 0 && (
            <p data-testid="command-palette-empty" role="status" className="forma-cmd-empty">
              {fr ? `Aucun espace ni action pour « ${trimmedQuery} »` : `No matching space, action, or tool for "${trimmedQuery}"`}
            </p>
          )}
          {!trimmedQuery && flatItems.length === 0 && (
            <p data-testid="command-palette-empty" role="status" className="forma-cmd-empty">
              {fr ? "Aucun résultat disponible." : "No matching results."}
            </p>
          )}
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
                    {item.shortcut ? <kbd className="forma-cmd-kbd shrink-0">{item.shortcut}</kbd>
                      : item.pill ? <span className="forma-cmd-pill">{item.pill}</span>
                      : <ArrowRight size={14} className="shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="forma-cmd-foot">
          <span>{fr ? "↑↓ naviguer · ↵ ouvrir" : "↑↓ navigate · ↵ open"}</span>
          <span className="flex items-center gap-1.5">
            <kbd className="forma-cmd-kbd">{paletteShortcut}</kbd>
            <kbd className="forma-cmd-kbd">Esc</kbd>
          </span>
        </div>
      </div>
    </div>
  );
}
