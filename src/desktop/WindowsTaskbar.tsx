/**
 * WindowsTaskbar — 48px acrylic taskbar + Start flyout.
 * One 15s clock interval, zero animation loops; apps hop when they launch.
 */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ArrowLeft, Moon, Power, Search, Sun } from "lucide-react";
import type { DesktopAppId, DesktopWindowState } from "./desktopTypes";
import {
  ChromeLogoIcon, Win11LogoIcon, WinExplorerIcon, WinFolderIcon, WinTrashIcon,
  WinTrayBatteryIcon, WinTrayVolumeIcon, WinTrayWifiIcon,
} from "./WinIcons";

export interface WindowsTaskbarProps {
  lang: "fr" | "en";
  windows: Record<DesktopAppId, DesktopWindowState>;
  activeApp: DesktopAppId | null;
  startOpen: boolean;
  onToggleStart: () => void;
  onCloseStart: () => void;
  onTaskbarAppClick: (id: DesktopAppId, from: DOMRect | null) => void;
  onOpenApp: (id: DesktopAppId, from?: DOMRect | null) => void;
  onExitDesktop: () => void;
  onToggleTheme: () => void;
  theme: "light" | "dark";
  autoHide?: boolean;
}

function useClock(fr: boolean) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    date: fr ? `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}` : `${pad(now.getMonth() + 1)}/${pad(now.getDate())}/${now.getFullYear()}`,
  };
}

interface StartMenuProps {
  lang: "fr" | "en";
  theme: "light" | "dark";
  closing: boolean;
  focusSeq: number;
  onClose: () => void;
  onPick: (id: DesktopAppId, from?: DOMRect | null) => void;
  onToggleTheme: () => void;
  onExit: () => void;
  onSearchWeb: (query: string) => void;
}

function StartMenu({ lang, theme, closing, focusSeq, onClose, onPick, onToggleTheme, onExit, onSearchWeb }: StartMenuProps) {
  const fr = lang === "fr";
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
  }, [focusSeq]);

  const items: Array<{ key: string; label: string; icon: ReactNode; run: (from?: DOMRect) => void }> = [
    { key: "chrome", label: "Google Chrome", icon: <ChromeLogoIcon size={30} />, run: (from) => onPick("chrome", from) },
    { key: "explorer", label: fr ? "Explorateur" : "File Explorer", icon: <WinExplorerIcon size={34} />, run: (from) => onPick("explorer", from) },
    { key: "documents", label: "Documents", icon: <WinFolderIcon size={34} badge="doc" />, run: (from) => onPick("explorer", from) },
    { key: "theme", label: theme === "dark" ? (fr ? "Mode clair" : "Light mode") : fr ? "Mode sombre" : "Dark mode",
      icon: <span className="wd-start-glyph">{theme === "dark" ? <Sun size={20} strokeWidth={1.8} /> : <Moon size={20} strokeWidth={1.8} />}</span>, run: onToggleTheme },
  ];
  const needle = query.trim().toLowerCase();
  const matches = needle ? items.filter((item) => item.label.toLowerCase().includes(needle)) : items;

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
      <div className="wd-start-grid">
        {matches.map((item, index) => (
          <button
            key={item.key}
            type="button"
            className="wd-start-tile"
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
        {matches.length === 0 && (
          <p className="wd-start-empty" role="status">
            {fr ? "Aucune application." : "No app found."}
            <span>{fr ? "Entrée pour chercher sur le Web" : "Press Enter to search the web"}</span>
          </p>
        )}
      </div>

      <footer className="wd-start-foot">
        <span className="wd-start-user">
          <span className="wd-start-avatar" aria-hidden="true">F</span>
          <span className="wd-start-user-text">
            <strong>Forma</strong>
            <small>{fr ? "Compte local" : "Local account"}</small>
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

export function WindowsTaskbar({
  lang, windows, activeApp, startOpen, onToggleStart, onCloseStart,
  onTaskbarAppClick, onOpenApp, onExitDesktop, onToggleTheme, theme, autoHide = false,
}: WindowsTaskbarProps) {
  const fr = lang === "fr";
  const { time, date } = useClock(fr);
  const [menuMounted, setMenuMounted] = useState(startOpen);
  const [menuClosing, setMenuClosing] = useState(false);
  const [focusSeq] = useState(0);
  const closeStartRef = useRef(onCloseStart);
  useEffect(() => { closeStartRef.current = onCloseStart; }, [onCloseStart]);

  useEffect(() => {
    if (startOpen) { setMenuMounted(true); setMenuClosing(false); return; }
    if (!menuMounted) return;
    setMenuClosing(true);
    const timer = window.setTimeout(() => { setMenuMounted(false); setMenuClosing(false); }, 200);
    return () => window.clearTimeout(timer);
  }, [startOpen, menuMounted]);

  useEffect(() => {
    if (!menuMounted) return;
    const onKey = (e: KeyboardEvent) => { if (!e.isComposing && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeStartRef.current(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [menuMounted]);
  const isRunning = (id: DesktopAppId) => windows[id].open && !windows[id].closing;
  const barRef = useRef<HTMLElement>(null);
  const wasRunning = useRef<Record<DesktopAppId, boolean>>({ chrome: false, explorer: false, trash: false });
  const [revealed, setRevealed] = useState(false);
  const hideTimerRef = useRef(0);

  useEffect(() => {
    window.clearTimeout(hideTimerRef.current);
    if (!autoHide) { setRevealed(false); return; }
    const onMove = (e: PointerEvent) => {
      const h = window.innerHeight;
      if (e.clientY >= h - 10) {
        window.clearTimeout(hideTimerRef.current);
        setRevealed(true);
      } else if (e.clientY < h - 64 && !startOpen) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = window.setTimeout(() => setRevealed(false), 260);
      }
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.clearTimeout(hideTimerRef.current);
      window.removeEventListener("pointermove", onMove);
    };
  }, [autoHide, startOpen]);
  const retracted = autoHide && !revealed && !startOpen;

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    (["chrome", "explorer", "trash"] as const).forEach((id) => {
      const running = windows[id].open && !windows[id].closing;
      if (running && !wasRunning.current[id] && !still) {
        barRef.current?.querySelector<HTMLElement>(`[data-tb-app="${id}"] .wd-tb-icon`)?.animate(
          [
            { transform: "translate3d(0, 0, 0) scale(1)" },
            { transform: "translate3d(0, -6px, 0) scale(1.08)", offset: 0.36 },
            { transform: "translate3d(0, 0, 0) scale(1)" },
          ],
          { duration: 460, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        );
      }
      wasRunning.current[id] = running;
    });
  }, [windows]);

  const searchWeb = (query: string) => {
    onCloseStart();
    onOpenApp("chrome");
    // Integration seam: the Chrome workspace may open a search tab for this query.
    window.dispatchEvent(new CustomEvent("forma:chrome-search", { detail: { query } }));
  };

  const appButton = (id: DesktopAppId, label: string, icon: ReactNode, index: number) => (
    <button type="button" className="wd-tb-btn" data-tb-app={id} data-running={isRunning(id) ? "true" : "false"}
      data-active={activeApp === id && isRunning(id) && !windows[id].minimized ? "true" : "false"}
      style={{ "--i": index } as CSSProperties}
      onClick={(e) => onTaskbarAppClick(id, e.currentTarget.getBoundingClientRect())} aria-label={label} title={label}>
      <span className="wd-tb-icon">{icon}</span>
      <span className="wd-tb-ind" aria-hidden="true" />
    </button>
  );

  return (
    <>
      {menuMounted && <div className="wd-start-scrim" onClick={onCloseStart} aria-hidden="true" />}
      {menuMounted && (
        <StartMenu
          lang={lang}
          theme={theme}
          closing={menuClosing}
          focusSeq={focusSeq}
          onClose={onCloseStart}
          onPick={onOpenApp}
          onToggleTheme={onToggleTheme}
          onExit={onExitDesktop}
          onSearchWeb={searchWeb}
        />
      )}

      {autoHide && retracted && (
        <div className="wd-taskbar-hotzone" data-testid="desktop-taskbar-hotzone" aria-hidden="true"
          onPointerEnter={() => { window.clearTimeout(hideTimerRef.current); setRevealed(true); }} />
      )}
      <footer ref={barRef} className="wd-taskbar" data-testid="desktop-taskbar"
        data-retracted={retracted ? "true" : "false"} data-floating={autoHide && !retracted ? "true" : "false"}
        onPointerEnter={() => { if (autoHide) { window.clearTimeout(hideTimerRef.current); setRevealed(true); } }}
        aria-label={fr ? "Barre des tâches" : "Taskbar"}>
        <div className="wd-tb-left">
          <button type="button" className="wd-tb-back" onClick={onExitDesktop} aria-label={fr ? "Revenir à Forma" : "Back to Forma"}
            title={fr ? "Revenir à Forma · aperçu Web" : "Back to Forma · web preview"}>
            <ArrowLeft size={13} strokeWidth={2.2} aria-hidden="true" />
            <span>Forma</span>
          </button>
        </div>

        <div className="wd-tb-center">
          <button type="button" className="wd-tb-btn wd-tb-start" data-active={startOpen ? "true" : "false"}
            onClick={onToggleStart} aria-label={fr ? "Démarrer" : "Start"} aria-expanded={startOpen}
            title={fr ? "Démarrer" : "Start"} style={{ "--i": 0 } as CSSProperties}>
            <span className="wd-tb-icon"><Win11LogoIcon size={22} /></span>
            <span className="wd-tb-ind" aria-hidden="true" />
          </button>
          {appButton("chrome", "Google Chrome", <ChromeLogoIcon size={24} />, 1)}
          {appButton("explorer", fr ? "Explorateur de fichiers" : "File Explorer", <WinExplorerIcon size={26} />, 2)}
          {isRunning("trash") && appButton("trash", fr ? "Corbeille" : "Recycle Bin", <WinTrashIcon size={24} />, 3)}
        </div>

        <div className="wd-tb-right">
          <button type="button" className="wd-tb-theme" onClick={onToggleTheme}
            aria-label={theme === "dark" ? (fr ? "Passer en thème clair" : "Switch to light theme") : fr ? "Passer en thème sombre" : "Switch to dark theme"}
            title={theme === "dark" ? (fr ? "Thème clair" : "Light theme") : fr ? "Thème sombre" : "Dark theme"}>
            {theme === "dark" ? <Sun size={15} strokeWidth={1.9} aria-hidden="true" /> : <Moon size={15} strokeWidth={1.9} aria-hidden="true" />}
          </button>
          <span className="wd-tray" aria-hidden="true">
            <WinTrayWifiIcon />
            <WinTrayVolumeIcon />
            <WinTrayBatteryIcon />
          </span>
          <div className="wd-clock">
            <span className="wd-clock-time">{time}</span>
            <span className="wd-clock-date">{date}</span>
          </div>
        </div>
      </footer>
    </>
  );
}
