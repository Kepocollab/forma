/**
 * WindowsTaskbar — 48px acrylic taskbar + Start flyout.
 * One 15s clock interval, zero animation loops; apps hop when they launch.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, Moon, Sun } from "lucide-react";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import type { DesktopAppId, DesktopWindowState } from "./desktopTypes";
import { TaskbarStartMenu } from "./TaskbarStartMenu";
import {
  ChromeLogoIcon, Win11LogoIcon, WinExplorerIcon, WinTrashIcon,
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
  onOpenFolder?: (folderId: string, from?: DOMRect) => void;
  onExitDesktop: () => void;
  onToggleTheme: () => void;
  theme: "light" | "dark";
  autoHide?: boolean;
}

const isReducedMotion = () =>
  typeof window !== "undefined"
  && typeof window.matchMedia === "function"
  && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const isMobileOrCoarse = () =>
  typeof window !== "undefined"
  && (window.innerWidth <= 640
    || (typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches));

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

export function WindowsTaskbar({
  lang, windows, activeApp, startOpen, onToggleStart, onCloseStart,
  onTaskbarAppClick, onOpenApp, onOpenFolder, onExitDesktop, onToggleTheme, theme, autoHide = false,
}: WindowsTaskbarProps) {
  const fr = lang === "fr";
  const { time, date } = useClock(fr);
  const menuPresent = usePanelPresence(startOpen, 200);
  const closeStartRef = useRef(onCloseStart);
  useEffect(() => { closeStartRef.current = onCloseStart; }, [onCloseStart]);

  useEffect(() => {
    if (!startOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && !e.isComposing && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeStartRef.current(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [startOpen]);

  const isRunning = (id: DesktopAppId) => windows[id].open && !windows[id].closing;
  const trashRunning = isRunning("trash");
  const trashPresent = usePanelPresence(trashRunning, 190);

  const barRef = useRef<HTMLElement>(null);
  const wasRunning = useRef<Record<DesktopAppId, boolean>>({ chrome: false, explorer: false, trash: false });
  const centerRoving = useRovingHighlight(".wd-tb-btn:not([data-closing='true'])");
  const { containerRef: centerRef, clear: clearCenterRoving } = centerRoving;
  const prevCenterLeftsRef = useRef<Map<string, number>>(new Map());
  const prevTrashPresentRef = useRef(trashPresent);
  const flipAnimsRef = useRef<Animation[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [disableAutoHide, setDisableAutoHide] = useState(isMobileOrCoarse);
  const hideTimerRef = useRef(0);

  useEffect(() => {
    const sync = () => setDisableAutoHide(isMobileOrCoarse());
    sync();
    window.addEventListener("resize", sync, { passive: true });
    const mq = typeof window.matchMedia === "function" ? window.matchMedia("(pointer: coarse)") : null;
    mq?.addEventListener?.("change", sync);
    return () => {
      window.removeEventListener("resize", sync);
      mq?.removeEventListener?.("change", sync);
    };
  }, []);
  const effectiveAutoHide = autoHide && !disableAutoHide;

  useEffect(() => {
    window.clearTimeout(hideTimerRef.current);
    if (!effectiveAutoHide) { setRevealed(false); return; }
    const onMove = (e: PointerEvent) => {
      const h = window.innerHeight;
      if (e.clientY >= h - 10) { window.clearTimeout(hideTimerRef.current); setRevealed(true); }
      else if (e.clientY < h - 64 && !startOpen) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = window.setTimeout(() => setRevealed(false), 260);
      }
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => { window.clearTimeout(hideTimerRef.current); window.removeEventListener("pointermove", onMove); };
  }, [effectiveAutoHide, startOpen]);
  const retracted = effectiveAutoHide && !revealed && !startOpen;

  useEffect(() => {
    const syncLefts = () => {
      const host = centerRef.current;
      if (!host) return;
      for (const btn of host.querySelectorAll<HTMLElement>("[data-tb-flip]")) {
        const key = btn.dataset.tbFlip;
        if (key) prevCenterLeftsRef.current.set(key, btn.getBoundingClientRect().left);
      }
    };
    window.addEventListener("resize", syncLefts);
    return () => window.removeEventListener("resize", syncLefts);
  }, [centerRef]);

  useLayoutEffect(() => {
    for (const anim of flipAnimsRef.current) anim.cancel();
    flipAnimsRef.current = [];
    const host = centerRef.current;
    const changed = prevTrashPresentRef.current !== trashPresent;
    prevTrashPresentRef.current = trashPresent;
    if (!host) return;
    const reduced = isReducedMotion();
    for (const btn of host.querySelectorAll<HTMLElement>("[data-tb-flip]")) {
      const key = btn.dataset.tbFlip;
      if (!key) continue;
      const oldLeft = prevCenterLeftsRef.current.get(key);
      const newLeft = btn.getBoundingClientRect().left;
      prevCenterLeftsRef.current.set(key, newLeft);
      if (changed && !reduced && oldLeft !== undefined && typeof btn.animate === "function") {
        const dx = Math.round(oldLeft - newLeft);
        if (Math.abs(dx) >= 1) {
          flipAnimsRef.current.push(btn.animate(
            [{ transform: `translate3d(${dx}px, 0, 0)` }, { transform: "translate3d(0, 0, 0)" }],
            { duration: 220, easing: "cubic-bezier(0.45, 0, 0.15, 1)" },
          ));
        }
      }
    }
    if (changed) clearCenterRoving();
    return () => { for (const anim of flipAnimsRef.current) anim.cancel(); flipAnimsRef.current = []; };
  }, [trashPresent, centerRef, clearCenterRoving]);

  useEffect(() => {
    const still = isReducedMotion();
    (["chrome", "explorer", "trash"] as const).forEach((id) => {
      const running = windows[id].open && !windows[id].closing;
      if (running && !wasRunning.current[id] && !still) {
        const iconEl = barRef.current?.querySelector<HTMLElement>(`[data-tb-app="${id}"] .wd-tb-icon`);
        if (iconEl && typeof iconEl.animate === "function") {
          iconEl.animate(
            [{ transform: "translate3d(0, 0, 0) scale(1)" }, { transform: "translate3d(0, -6px, 0) scale(1.08)", offset: 0.36 }, { transform: "translate3d(0, 0, 0) scale(1)" }],
            { duration: 460, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
          );
        }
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

  const appButton = (id: DesktopAppId, label: string, icon: ReactNode, index: number, opts?: { flipKey?: string; trash?: boolean; closing?: boolean }) => (
    <button type="button" className="wd-tb-btn" data-tb-app={id} data-tb-flip={opts?.flipKey}
      data-tb-trash={opts?.trash ? "true" : undefined} data-closing={opts?.closing ? "true" : undefined}
      inert={opts?.closing || undefined} tabIndex={opts?.closing ? -1 : undefined}
      data-running={isRunning(id) ? "true" : "false"}
      data-active={activeApp === id && isRunning(id) && !windows[id].minimized ? "true" : "false"}
      style={{ "--i": index } as CSSProperties}
      onClick={(e) => { if (!opts?.closing) onTaskbarAppClick(id, e.currentTarget.getBoundingClientRect()); }}
      aria-label={label} title={label}>
      <span className="wd-tb-icon">{icon}</span>
      <span className="wd-tb-ind" aria-hidden="true" />
    </button>
  );

  return (
    <>
      {menuPresent && <div className="wd-start-scrim" onClick={onCloseStart} aria-hidden="true" />}
      {menuPresent && (
        <TaskbarStartMenu lang={lang} theme={theme} closing={!startOpen} onClose={onCloseStart}
          onPick={onOpenApp} onOpenFolder={onOpenFolder} onToggleTheme={onToggleTheme} onExit={onExitDesktop} onSearchWeb={searchWeb} />
      )}
      {effectiveAutoHide && retracted && (
        <div className="wd-taskbar-hotzone" data-testid="desktop-taskbar-hotzone" aria-hidden="true"
          onPointerEnter={() => { window.clearTimeout(hideTimerRef.current); setRevealed(true); }} />
      )}
      <footer ref={barRef} className="wd-taskbar" data-testid="desktop-taskbar"
        data-retracted={retracted ? "true" : "false"} data-floating={effectiveAutoHide && !retracted ? "true" : "false"}
        onPointerEnter={() => { if (effectiveAutoHide) { window.clearTimeout(hideTimerRef.current); setRevealed(true); } }}
        aria-label={fr ? "Barre des tâches" : "Taskbar"}>
        <div className="wd-tb-left">
          <button type="button" className="wd-tb-back" onClick={onExitDesktop} aria-label={fr ? "Revenir à TRAIT" : "Back to TRAIT"}
            title={fr ? "Revenir à TRAIT · aperçu Web" : "Back to TRAIT · web preview"}>
            <ArrowLeft size={13} strokeWidth={2.2} aria-hidden="true" />
            <span>TRAIT</span>
          </button>
        </div>
        <div ref={centerRoving.containerRef} className="wd-tb-center forma-roving-host"
          onPointerMove={centerRoving.onPointerMove} onPointerLeave={centerRoving.onPointerLeave}
          onFocusCapture={centerRoving.onFocusCapture} onBlurCapture={centerRoving.onBlurCapture}>
          <RovingPill style={centerRoving.pillStyle} className="wd-tb-pill" />
          <button type="button" className="wd-tb-btn wd-tb-start" data-tb-flip="start" data-active={startOpen ? "true" : "false"}
            onClick={onToggleStart} aria-label={fr ? "Démarrer" : "Start"} aria-expanded={startOpen}
            title={fr ? "Démarrer" : "Start"} style={{ "--i": 0 } as CSSProperties}>
            <span className="wd-tb-icon"><Win11LogoIcon size={22} /></span>
            <span className="wd-tb-ind" aria-hidden="true" />
          </button>
          {appButton("chrome", "Google Chrome", <ChromeLogoIcon size={24} />, 1, { flipKey: "chrome" })}
          {appButton("explorer", fr ? "Explorateur de fichiers" : "File Explorer", <WinExplorerIcon size={26} />, 2, { flipKey: "explorer" })}
          {trashPresent && appButton("trash", fr ? "Corbeille" : "Recycle Bin", <WinTrashIcon size={24} />, 3, { trash: true, closing: !trashRunning })}
        </div>
        <div className="wd-tb-right">
          <button type="button" className="wd-tb-theme" onClick={onToggleTheme}
            aria-label={theme === "dark" ? (fr ? "Passer en thème clair" : "Switch to light theme") : fr ? "Passer en thème sombre" : "Switch to dark theme"}
            title={theme === "dark" ? (fr ? "Thème clair" : "Light theme") : fr ? "Thème sombre" : "Dark theme"}>
            <span className="wd-tb-theme-stack" aria-hidden="true">
              <span className="wd-tb-theme-ico" data-shown={theme === "dark" ? "true" : "false"}><Sun size={15} strokeWidth={1.9} /></span>
              <span className="wd-tb-theme-ico" data-shown={theme === "light" ? "true" : "false"}><Moon size={15} strokeWidth={1.9} /></span>
            </span>
          </button>
          <span className="wd-tray" aria-hidden="true">
            <WinTrayWifiIcon />
            <WinTrayVolumeIcon />
            <WinTrayBatteryIcon />
          </span>
          <div className="wd-clock">
            <span className="wd-clock-time"><LiquidValue text={time} numericOnly /></span>
            <span className="wd-clock-date">{date}</span>
          </div>
        </div>
      </footer>
    </>
  );
}
