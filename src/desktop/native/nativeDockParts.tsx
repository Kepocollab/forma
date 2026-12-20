/** Native-dock popover content. Cached-rect roving highlight lives in `nativeDockRoving.tsx`. */
import type { JSX } from "react";
import { FolderOpen, Globe, Lasso, Layers, Moon, SlidersHorizontal, SquareTerminal, Sun, Trash2, X } from "lucide-react";
import { useSavedCreations } from "@/storage/savedCreations";
import type { DesktopAppId } from "../desktopTypes";
import { armLasso } from "../lasso/lassoEvents";
import { openLiveSettings } from "../liveErrorNotice";
import type { NativeDockWindow } from "./NativeDock";
import { NativeRovingGroup, prefersReducedMotion, useNativeRoving } from "./nativeDockRoving";

export { NativeRovingGroup, prefersReducedMotion, useNativeRoving };

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || "");
}

const APP_ICON: Record<DesktopAppId, JSX.Element> = {
  chrome: <Globe size={15} strokeWidth={1.8} aria-hidden="true" />,
  explorer: <FolderOpen size={15} strokeWidth={1.8} aria-hidden="true" />,
  trash: <Trash2 size={15} strokeWidth={1.8} aria-hidden="true" />,
};

export interface NativeDockPopoverProps {
  fr: boolean;
  theme: "light" | "dark";
  windows: readonly NativeDockWindow[];
  terminalOpen: boolean;
  closing?: boolean;
  onChoose: (action: () => void) => void;
  onArmLasso?: () => void;
  onOpenApp: (id: DesktopAppId) => void;
  onOpenTerminal: () => void;
  onOpenCreations: () => void;
  onOpenLiveSettings?: () => void;
  onToggleTheme: () => void;
  onHide: () => void;
}

const BUILTIN_APP_IDS = new Set<DesktopAppId>(["explorer", "chrome", "trash"]);

export function NativeDockPopover({
  fr, theme, windows, terminalOpen, closing = false,
  onChoose, onArmLasso, onOpenApp, onOpenTerminal, onOpenCreations, onOpenLiveSettings, onToggleTheme, onHide,
}: NativeDockPopoverProps): JSX.Element {
  const winById = new Map(windows.map((w) => [w.id, w]));
  const extraWindows = windows.filter((w) => w.open && !BUILTIN_APP_IDS.has(w.id));
  const explorerWin = winById.get("explorer");
  const chromeWin = winById.get("chrome");
  const trashWin = winById.get("trash");
  const savedItems = useSavedCreations();
  const isMac = isMacPlatform();
  const themeLabel = theme === "dark" ? (fr ? "Clair" : "Light") : (fr ? "Sombre" : "Dark");
  const choose = (action: () => void) => () => onChoose(action);
  const handleArmLasso = onArmLasso ?? choose(() => armLasso("native-dock"));
  const appMeta = (win: NativeDockWindow | undefined) => (
    win?.minimized ? <span className="ns-item-meta">{fr ? "réduite" : "min"}</span> : null
  );
  return (
    <div id="ns-popover" className="ns-pop" role="dialog" aria-labelledby="ns-pop-title" data-native-hit
      data-closing={closing ? "true" : undefined} inert={closing || undefined}>
      <p id="ns-pop-title" className="ns-pop-title">Forma</p>
      <NativeRovingGroup className="ns-list" role="menu" ariaLabel={fr ? "Applications Forma" : "Forma apps"} itemsKey="apps">
        <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow" data-testid="native-dock-lasso" onClick={handleArmLasso}>
          <Lasso size={15} strokeWidth={1.8} aria-hidden="true" />
          <span className="ns-item-label">{fr ? "Tracé" : "Trace"}</span>
          <span className="ns-item-meta">{isMac ? "⌘⇧L" : "Ctrl+Shift+L"}</span>
        </button>
        <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow" onClick={choose(onOpenCreations)}>
          <Layers size={15} strokeWidth={1.8} aria-hidden="true" />
          <span className="ns-item-label">{fr ? "Créations" : "Saved"}</span>
          {savedItems.length > 0 && (
            <span className="ns-item-meta" style={{ fontVariantNumeric: "tabular-nums" }}>
              {savedItems.length > 99 ? "99+" : savedItems.length}
            </span>
          )}
        </button>
        <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow"
          data-open={explorerWin?.open ? "true" : undefined} data-active={explorerWin?.active ? "true" : undefined}
          data-minimized={explorerWin?.minimized ? "true" : undefined} onClick={choose(() => onOpenApp("explorer"))}>
          {APP_ICON.explorer}<span className="ns-item-label">{fr ? "Explorateur" : "Explorer"}</span>{appMeta(explorerWin)}
        </button>
        <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow"
          data-open={chromeWin?.open ? "true" : undefined} data-active={chromeWin?.active ? "true" : undefined}
          data-minimized={chromeWin?.minimized ? "true" : undefined} onClick={choose(() => onOpenApp("chrome"))}>
          {APP_ICON.chrome}<span className="ns-item-label">Chrome</span>{appMeta(chromeWin)}
        </button>
        <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow" data-open={terminalOpen ? "true" : undefined} onClick={choose(onOpenTerminal)}>
          <SquareTerminal size={15} strokeWidth={1.8} aria-hidden="true" /><span className="ns-item-label">Terminal</span>
        </button>
        <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow"
          data-open={trashWin?.open ? "true" : undefined} data-active={trashWin?.active ? "true" : undefined}
          data-minimized={trashWin?.minimized ? "true" : undefined} onClick={choose(() => onOpenApp("trash"))}>
          {APP_ICON.trash}<span className="ns-item-label">{fr ? "Corbeille" : "Trash"}</span>{appMeta(trashWin)}
        </button>
        <button
          type="button"
          role="menuitem"
          className="ns-item forma-press forma-focus-glow"
          data-testid="native-dock-live-settings"
          onClick={choose(onOpenLiveSettings ?? openLiveSettings)}
        >
          <SlidersHorizontal size={15} strokeWidth={1.8} aria-hidden="true" />
          <span className="ns-item-label">{fr ? "Réglages IA" : "AI Settings"}</span>
        </button>
      </NativeRovingGroup>
      {extraWindows.length > 0 && (
        <>
          <div className="ns-sep" aria-hidden="true" />
          <p className="ns-section">{fr ? "Fenêtres" : "Windows"}</p>
          <NativeRovingGroup className="ns-list" role="menu" ariaLabel={fr ? "Fenêtres ouvertes" : "Open windows"}
            itemsKey={extraWindows.map((w) => `${w.id}:${w.minimized ? "m" : "o"}:${w.active ? "a" : "i"}`).join("|")}>
            {extraWindows.map((win) => (
              <button key={win.id} type="button" role="menuitem" className="ns-item forma-press forma-focus-glow"
                data-active={win.active ? "true" : undefined} data-minimized={win.minimized ? "true" : undefined}
                onClick={choose(() => onOpenApp(win.id))}>
                {APP_ICON[win.id]}
                <span className="ns-item-label">{win.title}</span>
                {win.minimized && <span className="ns-item-meta">{fr ? "réduite" : "min"}</span>}
              </button>
            ))}
          </NativeRovingGroup>
        </>
      )}
      <div className="ns-sep" aria-hidden="true" />
      <NativeRovingGroup className="ns-foot" itemsKey={`${theme}:${fr}`}>
        <button type="button" className="ns-item forma-press forma-focus-glow" onClick={choose(onToggleTheme)}>
          {theme === "dark" ? <Sun size={15} strokeWidth={1.8} aria-hidden="true" /> : <Moon size={15} strokeWidth={1.8} aria-hidden="true" />}
          <span>{themeLabel}</span>
        </button>
        <button type="button" className="ns-item ns-hide forma-press forma-focus-glow" data-testid="native-dock-hide" onClick={choose(onHide)}>
          <X size={15} strokeWidth={1.8} aria-hidden="true" /><span>{fr ? "Masquer" : "Hide"}</span>
        </button>
      </NativeRovingGroup>
    </div>
  );
}
