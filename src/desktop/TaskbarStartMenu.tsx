/** TaskbarStartMenu — Editorial Start flyout extracted from WindowsTaskbar. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Moon, Power, Search, Sun } from "lucide-react";
import { FormaMark } from "@/components/FormaMark";
import { SavedFolderIcon } from "@/components/creations/SavedFolderIcon";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { openCreationsFolder, useSavedCreations } from "@/storage/savedCreations";
import type { DesktopAppId } from "./desktopTypes";
import { ChromeLogoIcon, WinExplorerIcon, WinFolderIcon } from "./WinIcons";

function isReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface TaskbarStartMenuProps {
  lang: "fr" | "en";
  theme: "light" | "dark";
  closing: boolean;
  onClose: () => void;
  onPick: (id: DesktopAppId, from?: DOMRect | null) => void;
  onOpenFolder?: (folderId: string, from?: DOMRect) => void;
  onToggleTheme: () => void;
  onExit: () => void;
  onSearchWeb: (query: string) => void;
}

export function TaskbarStartMenu({
  lang, theme, closing, onClose, onPick, onOpenFolder, onToggleTheme, onExit, onSearchWeb,
}: TaskbarStartMenuProps) {
  const fr = lang === "fr";
  const creations = useSavedCreations();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const roving = useRovingHighlight(".wd-start-tile");
  const { containerRef: gridRef, clear: clearRoving } = roving;
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const prevKeysRef = useRef<string | null>(null);
  const flipAnimsRef = useRef<Animation[]>([]);

  useEffect(() => {
    if (!closing) inputRef.current?.focus();
  }, [closing]);

  useEffect(() => () => {
    for (const anim of flipAnimsRef.current) anim.cancel();
    flipAnimsRef.current = [];
  }, []);

  const items: Array<{ key: string; label: string; icon: ReactNode; run: (from?: DOMRect) => void }> = [
    { key: "chrome", label: "Google Chrome", icon: <ChromeLogoIcon size={30} />, run: (from) => onPick("chrome", from) },
    { key: "explorer", label: fr ? "Explorateur" : "File Explorer", icon: <WinExplorerIcon size={34} />, run: (from) => onPick("explorer", from) },
    { key: "documents", label: "Documents", icon: <WinFolderIcon size={34} badge="doc" />, run: (from) => (onOpenFolder ? onOpenFolder("documents", from) : onPick("explorer", from)) },
    { key: "creations", label: fr ? "Créations" : "Creations", icon: <SavedFolderIcon items={creations} size={34} compact />, run: (from) => openCreationsFolder(from) },
    {
      key: "theme",
      label: theme === "dark" ? (fr ? "Mode clair" : "Light mode") : fr ? "Mode sombre" : "Dark mode",
      icon: (
        <span className="wd-start-glyph" aria-hidden="true">
          <span className="wd-tb-theme-ico" data-shown={theme === "dark" ? "true" : "false"}><Sun size={20} strokeWidth={1.8} /></span>
          <span className="wd-tb-theme-ico" data-shown={theme === "light" ? "true" : "false"}><Moon size={20} strokeWidth={1.8} /></span>
        </span>
      ),
      run: onToggleTheme,
    },
  ];
  const needle = query.trim().toLowerCase();
  const matches = needle ? items.filter((item) => item.label.toLowerCase().includes(needle)) : items;
  const isEmpty = matches.length === 0;
  const emptyPresent = usePanelPresence(isEmpty, 190);
  const matchKeys = matches.map((item) => item.key).join(",");

  useLayoutEffect(() => {
    const host = gridRef.current;
    if (!host) return;
    for (const anim of flipAnimsRef.current) anim.cancel();
    flipAnimsRef.current = [];
    const changed = prevKeysRef.current !== null && prevKeysRef.current !== matchKeys;
    const prevRects = prevRectsRef.current;
    const nextRects = new Map<string, DOMRect>();
    const reduced = isReducedMotion();
    for (const btn of host.querySelectorAll<HTMLElement>("[data-start-key]")) {
      const key = btn.dataset.startKey;
      if (!key) continue;
      const rect = btn.getBoundingClientRect();
      nextRects.set(key, rect);
      if (!changed || reduced || typeof btn.animate !== "function") continue;
      const prev = prevRects.get(key);
      if (!prev) {
        flipAnimsRef.current.push(btn.animate(
          [
            { opacity: 0, transform: "translate3d(0, 6px, 0) scale(0.96)" },
            { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
          ],
          { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        ));
      } else {
        const dx = prev.left - rect.left;
        const dy = prev.top - rect.top;
        if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) {
          flipAnimsRef.current.push(btn.animate(
            [
              { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)` },
              { transform: "translate3d(0, 0, 0)" },
            ],
            { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
          ));
        }
      }
    }
    prevRectsRef.current = nextRects;
    prevKeysRef.current = matchKeys;
    if (changed) clearRoving();
  }, [matchKeys, gridRef, clearRoving]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || !needle) return;
    e.preventDefault();
    const first = matches[0];
    if (!first) return onSearchWeb(needle);
    first.run();
    if (first.key !== "theme") onClose();
  };

  return (
    <section
      className="wd-start"
      role="dialog"
      aria-modal="false"
      aria-label={fr ? "Menu Démarrer" : "Start menu"}
      data-closing={closing ? "true" : "false"}
      aria-hidden={closing || undefined}
      inert={closing || undefined}
    >
      <div className="wd-start-search">
        <Search size={15} strokeWidth={2} aria-hidden="true" />
        <input
          ref={inputRef}
          className="forma-field-flat"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={fr ? "Rechercher des applications" : "Search for apps"}
          aria-label={fr ? "Rechercher des applications" : "Search for apps"}
          spellCheck={false}
          autoComplete="off"
        />
      </div>

      <p className="wd-start-cap">{fr ? "Épinglées" : "Pinned"}</p>
      <div
        ref={roving.containerRef}
        className="wd-start-grid forma-roving-host"
        onPointerMove={roving.onPointerMove}
        onPointerLeave={roving.onPointerLeave}
        onFocusCapture={roving.onFocusCapture}
        onBlurCapture={roving.onBlurCapture}
      >
        <RovingPill style={roving.pillStyle} className="wd-start-pill" />
        {matches.map((item, index) => (
          <button
            key={item.key}
            type="button"
            className="wd-start-tile"
            data-start-key={item.key}
            style={{ "--i": index } as CSSProperties}
            onClick={(e) => {
              item.run(e.currentTarget.getBoundingClientRect());
              if (item.key !== "theme") onClose();
            }}
          >
            <span className="wd-start-tile-icon">{item.icon}</span>
            <span className="wd-start-tile-label">{item.label}</span>
          </button>
        ))}
        {emptyPresent && (
          <p
            className="wd-start-empty"
            data-closing={!isEmpty ? "true" : "false"}
            aria-hidden={!isEmpty || undefined}
            role={isEmpty ? "status" : undefined}
          >
            {fr ? "Aucune application." : "No app found."}
            <span>{fr ? "Entrée pour chercher sur le Web" : "Press Enter to search the web"}</span>
          </p>
        )}
      </div>

      <footer className="wd-start-foot">
        <span className="wd-start-user">
          <span className="wd-start-avatar" aria-hidden="true"><FormaMark size={24} /></span>
          <span className="wd-start-user-text">
            <strong>TRAIT</strong>
          </span>
        </span>
        <button type="button" className="wd-start-power" onClick={onExit} title={fr ? "Quitter le bureau" : "Exit desktop"}>
          <Power size={15} strokeWidth={2} aria-hidden="true" />
          <span>{fr ? "Quitter le bureau" : "Exit desktop"}</span>
        </button>
      </footer>
    </section>
  );
}
