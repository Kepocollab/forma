/** Native-dock popover content. Cached-rect roving highlight lives in `nativeDockRoving.tsx`. */
import { useEffect, useLayoutEffect, useRef, useState, type JSX } from "react";
import { ArrowLeft, ChevronRight, FolderOpen, Globe, Lasso, Layers, Moon, SlidersHorizontal, SquareTerminal, Sun, Trash2, X } from "lucide-react";
import { OpenUiMark } from "@/components/studio/OpenUiMark";
import { OpenUiProofPanel } from "@/components/studio/OpenUiProofPanel";
import { usePanelPresence } from "@/components/studio/Popup";
import { LiquidTime } from "@/openui/components/outils/temps/LiquidTime";
import { dispatchOpenUiCode } from "@/openui/openUiProofData";
import { useSavedCreations } from "@/storage/savedCreations";
import { formatShortcut, isApplePlatform } from "@/utils/platformShortcut";
import type { DesktopAppId } from "../desktopTypes";
import { armLasso } from "../lasso/lassoEvents";
import { openLiveSettings } from "../liveErrorNotice";
import type { NativeDockWindow } from "./NativeDock";
import { NativeRovingGroup, prefersReducedMotion, useNativeRoving } from "./nativeDockRoving";
import { HIT_REGIONS_DIRTY_EVENT } from "./useNativeHitRegions";

export { NativeRovingGroup, prefersReducedMotion, useNativeRoving };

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
  const [view, setView] = useState<"main" | "openui">("main");
  const [viewDir, setViewDir] = useState<"idle" | "fwd" | "back">("idle");
  const popRef = useRef<HTMLDivElement>(null);
  const prevViewRef = useRef<"main" | "openui">("main");
  const winById = new Map(windows.map((w) => [w.id, w]));
  const extraWindows = windows.filter((w) => w.open && !BUILTIN_APP_IDS.has(w.id));
  const hasExtra = extraWindows.length > 0;
  const extraPresent = usePanelPresence(hasExtra, 220);
  const lastExtraRef = useRef<readonly NativeDockWindow[]>(extraWindows);
  if (hasExtra) lastExtraRef.current = extraWindows;
  const shownExtra = hasExtra ? extraWindows : lastExtraRef.current;
  const explorerWin = winById.get("explorer");
  const chromeWin = winById.get("chrome");
  const trashWin = winById.get("trash");
  const savedItems = useSavedCreations();
  const lassoShortcut = formatShortcut({ mod: true, shift: true, key: "L" }, isApplePlatform());
  const themeLabel = theme === "dark" ? (fr ? "Clair" : "Light") : (fr ? "Sombre" : "Dark");
  const choose = (action: () => void) => () => onChoose(action);
  const handleArmLasso = onArmLasso ?? choose(() => armLasso("native-dock"));
  const switchView = (next: "main" | "openui") => {
    setViewDir(next === "openui" ? "fwd" : "back");
    setView(next);
  };
  const appMeta = (win: NativeDockWindow | undefined) => (
    win?.minimized ? <>{" "}<span className="ns-item-meta">{fr ? "réduite" : "min"}</span></> : null
  );
  useLayoutEffect(() => {
    const prev = prevViewRef.current;
    prevViewRef.current = view;
    if (prev === view || closing) return;
    const selector = view === "openui"
      ? '[data-testid="native-dock-openui-back"]'
      : '[data-testid="native-dock-openui-proof"]';
    popRef.current?.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true });
  }, [view, closing]);
  useEffect(() => { if (!extraPresent && !hasExtra) lastExtraRef.current = []; }, [extraPresent, hasExtra]);
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const raf = window.requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent(HIT_REGIONS_DIRTY_EVENT));
    });
    return () => window.cancelAnimationFrame(raf);
  }, [view]);
  return (
    <div id="ns-popover" ref={popRef} className="ns-pop" role="dialog" aria-labelledby="ns-pop-title" data-native-hit
      data-view={view} data-closing={closing ? "true" : undefined} inert={closing || undefined}>
      <p id="ns-pop-title" className="ns-pop-title">TRAIT</p>
      <div key={view} className="ns-view" data-dir={viewDir === "idle" ? undefined : viewDir}>
        {view === "openui" ? (
          <>
            <NativeRovingGroup className="ns-list" itemsKey="openui-back">
              <button
                type="button"
                className="ns-item forma-press forma-focus-glow"
                data-testid="native-dock-openui-back"
                onClick={() => switchView("main")}
              >
                <ArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" />
                <span className="ns-item-label">{fr ? "Preuve OpenUI" : "OpenUI code"}</span>
              </button>
            </NativeRovingGroup>
            <OpenUiProofPanel lang={fr ? "fr" : "en"} compact onInspect={choose(() => dispatchOpenUiCode(true))} />
          </>
        ) : (
          <>
            <NativeRovingGroup className="ns-list" role="menu" ariaLabel={fr ? "Applications TRAIT" : "TRAIT apps"} itemsKey="apps">
              <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow" data-testid="native-dock-lasso" onClick={handleArmLasso}>
                <Lasso size={15} strokeWidth={1.8} aria-hidden="true" />
                <span className="ns-item-label">{fr ? "Tracé" : "Trace"}</span>{" "}
                <span className="ns-item-meta">{lassoShortcut}</span>
              </button>
              <button type="button" role="menuitem" className="ns-item forma-press forma-focus-glow" onClick={choose(onOpenCreations)}>
                <Layers size={15} strokeWidth={1.8} aria-hidden="true" />
                <span className="ns-item-label">{fr ? "Créations" : "Saved"}</span>
                {savedItems.length > 0 && (
                  <>
                    {" "}
                    <span className="ns-item-meta" style={{ fontVariantNumeric: "tabular-nums" }}>
                      <LiquidTime text={savedItems.length > 99 ? "99+" : String(savedItems.length)} running={false} done={false} />
                    </span>
                  </>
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
              <button
                type="button"
                role="menuitem"
                className="ns-item forma-press forma-focus-glow"
                data-testid="native-dock-openui-proof"
                onClick={() => switchView("openui")}
              >
                <OpenUiMark size={15} />
                <span className="ns-item-label">{fr ? "Preuve OpenUI" : "OpenUI code"}</span>
                <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </NativeRovingGroup>
            <div className="ns-extra-wrap" data-open={hasExtra ? "true" : "false"} aria-hidden={!hasExtra || undefined} inert={!hasExtra || undefined}>
              <div className="ns-extra-inner">
                {extraPresent && shownExtra.length > 0 ? (
                  <>
                    <div className="ns-sep" aria-hidden="true" />
                    <p className="ns-section">{fr ? "Fenêtres" : "Windows"}</p>
                    <NativeRovingGroup className="ns-list" role="menu" ariaLabel={fr ? "Fenêtres ouvertes" : "Open windows"}
                      itemsKey={shownExtra.map((w) => `${w.id}:${w.minimized ? "m" : "o"}:${w.active ? "a" : "i"}`).join("|")}>
                      {shownExtra.map((win) => (
                        <button key={win.id} type="button" role="menuitem" className="ns-item forma-press forma-focus-glow"
                          data-active={win.active ? "true" : undefined} data-minimized={win.minimized ? "true" : undefined}
                          onClick={choose(() => onOpenApp(win.id))}>
                          {APP_ICON[win.id]}
                          <span className="ns-item-label">{win.title}</span>
                          {win.minimized && <>{" "}<span className="ns-item-meta">{fr ? "réduite" : "min"}</span></>}
                        </button>
                      ))}
                    </NativeRovingGroup>
                  </>
                ) : null}
              </div>
            </div>
            <div className="ns-sep" aria-hidden="true" />
            <NativeRovingGroup className="ns-foot" itemsKey={`${theme}:${fr}`}>
              <button type="button" className="ns-item forma-press forma-focus-glow" onClick={choose(onToggleTheme)}>
                <span className="ns-theme-stack" aria-hidden="true">
                  <span className="ns-theme-ico" data-shown={theme === "dark" ? "true" : "false"}><Sun size={15} strokeWidth={1.8} /></span>
                  <span className="ns-theme-ico" data-shown={theme === "light" ? "true" : "false"}><Moon size={15} strokeWidth={1.8} /></span>
                </span>
                <span>{themeLabel}</span>
              </button>
              <button type="button" className="ns-item ns-hide forma-press forma-focus-glow" data-testid="native-dock-hide" onClick={choose(onHide)}>
                <X size={15} strokeWidth={1.8} aria-hidden="true" /><span>{fr ? "Masquer" : "Hide"}</span>
              </button>
            </NativeRovingGroup>
          </>
        )}
      </div>
    </div>
  );
}
