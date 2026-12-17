/** Compact launcher pill docked bottom-right of the real desktop: Forma's apps, open
 * windows, theme and "Masquer". Lives on top of every overlay layer. */
import { useEffect, useRef, useState, type JSX } from "react";
import { FolderOpen, Globe, Layers, Moon, SquareTerminal, Sun, Trash2, X } from "lucide-react";
import { FormaMark } from "@/components/FormaMark";
import type { DesktopAppId } from "../desktopTypes";
import { useRovingHighlight, RovingPill } from "@/hooks/useRovingHighlight";

export interface NativeDockWindow {
  readonly id: DesktopAppId;
  readonly title: string;
  readonly open: boolean;
  readonly minimized: boolean;
  readonly active: boolean;
}

export interface NativeDockProps {
  lang: "fr" | "en";
  theme: "light" | "dark";
  windows: readonly NativeDockWindow[];
  terminalOpen: boolean;
  onOpenApp: (id: DesktopAppId) => void;
  onOpenTerminal: () => void;
  onOpenCreations: () => void;
  onToggleTheme: () => void;
  onHide: () => void;
}

const APP_ICON: Record<DesktopAppId, JSX.Element> = {
  chrome: <Globe size={15} strokeWidth={1.8} aria-hidden="true" />,
  explorer: <FolderOpen size={15} strokeWidth={1.8} aria-hidden="true" />,
  trash: <Trash2 size={15} strokeWidth={1.8} aria-hidden="true" />,
};

export function NativeDock({ lang, theme, windows, terminalOpen, onOpenApp, onOpenTerminal, onOpenCreations, onToggleTheme, onHide }: NativeDockProps): JSX.Element {
  const fr = lang === "fr";
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  const roving = useRovingHighlight(".ns-item");

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      handleRef.current?.focus({ preventScroll: true });
    };
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onBlur = () => setOpen(false);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [open]);

  // Roving arrow-key focus inside the launcher menu.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      const items = Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>(".ns-pop .ns-item:not(:disabled)") ?? []);
      if (!items.length) return;
      event.preventDefault();
      event.stopPropagation();
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
        : event.key === "ArrowDown" ? (current + 1 + items.length) % items.length
        : (current <= 0 ? items.length - 1 : current - 1);
      items[next]?.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open]);

  useEffect(() => { if (!open) roving.clear(); }, [open, roving.clear]);

  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  const visibleWindows = windows.filter((w) => w.open);
  const themeLabel = theme === "dark" ? (fr ? "Clair" : "Light") : (fr ? "Sombre" : "Dark");

  return (
    <div className="ns-root" ref={rootRef} data-native-hit data-open={open ? "true" : "false"}>
      {open && (
        <div id="ns-popover" className="ns-pop" role="dialog" aria-labelledby="ns-pop-title" data-native-hit>
          <p id="ns-pop-title" className="ns-pop-title">Forma</p>
          <div className="ns-list" ref={roving.containerRef} role="menu" aria-label={fr ? "Applications Forma" : "Forma apps"}
            onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
            onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
            <RovingPill style={roving.pillStyle} className="ns-roving" />
            <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow" onClick={run(onOpenCreations)}>
              <Layers size={15} strokeWidth={1.8} aria-hidden="true" /><span>{fr ? "Créations" : "Creations"}</span>
            </button>
            <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow" onClick={run(() => onOpenApp("explorer"))}>
              {APP_ICON.explorer}<span>{fr ? "Explorateur" : "Explorer"}</span>
            </button>
            <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow" onClick={run(() => onOpenApp("chrome"))}>
              {APP_ICON.chrome}<span>Chrome</span>
            </button>
            <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow" data-open={terminalOpen ? "true" : undefined} onClick={run(onOpenTerminal)}>
              <SquareTerminal size={15} strokeWidth={1.8} aria-hidden="true" /><span>Terminal</span>
            </button>
            <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow" onClick={run(() => onOpenApp("trash"))}>
              {APP_ICON.trash}<span>{fr ? "Corbeille" : "Trash"}</span>
            </button>
          </div>
          {visibleWindows.length > 0 && (
            <>
              <div className="ns-sep" aria-hidden="true" />
              <p className="ns-section">{fr ? "Fenêtres" : "Windows"}</p>
              <div className="ns-list" role="menu" aria-label={fr ? "Fenêtres ouvertes" : "Open windows"}>
                {visibleWindows.map((win) => (
                  <button key={win.id} type="button" role="menuitem" className="ns-item forma-press forma-focus-glow"
                    data-active={win.active ? "true" : undefined} data-minimized={win.minimized ? "true" : undefined}
                    onClick={run(() => onOpenApp(win.id))}>
                    {APP_ICON[win.id]}
                    <span className="ns-item-label">{win.title}</span>
                    {win.minimized && <span className="ns-item-meta">{fr ? "réduite" : "min"}</span>}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="ns-sep" aria-hidden="true" />
          <div className="ns-foot">
            <button type="button" className="ns-item forma-press forma-focus-glow" onClick={run(onToggleTheme)}>
              {theme === "dark" ? <Sun size={15} strokeWidth={1.8} aria-hidden="true" /> : <Moon size={15} strokeWidth={1.8} aria-hidden="true" />}
              <span>{themeLabel}</span>
            </button>
            <button type="button" className="ns-item ns-hide forma-press forma-focus-glow" data-testid="native-dock-hide" onClick={run(onHide)}>
              <X size={15} strokeWidth={1.8} aria-hidden="true" /><span>{fr ? "Masquer" : "Hide"}</span>
            </button>
          </div>
        </div>
      )}
      <button
        ref={handleRef}
        type="button"
        className="ns-handle forma-press forma-focus-glow"
        data-native-hit
        data-testid="native-dock-handle"
        aria-label="Forma"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="ns-popover"
        onClick={() => setOpen((current) => !current)}
      >
        <FormaMark size={22} />
      </button>
    </div>
  );
}
