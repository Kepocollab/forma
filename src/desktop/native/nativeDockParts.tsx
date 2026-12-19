/** Native-dock popover content and cached-rect roving highlight. Item boxes are measured once
 * per open/layout change; pointer moves only write a compositor transform (no layout reads,
 * no per-item background transition). */
import {
  useCallback, useEffect, useRef, type FocusEvent, type JSX, type PointerEvent, type ReactNode, type RefObject,
} from "react";
import { FolderOpen, Globe, Layers, Moon, SlidersHorizontal, SquareTerminal, Sun, Trash2, X } from "lucide-react";
import { useSavedCreations } from "@/storage/savedCreations";
import type { DesktopAppId } from "../desktopTypes";
import { openLiveSettings } from "../liveErrorNotice";
import type { NativeDockWindow } from "./NativeDock";

const ITEM_SELECTOR = ".ns-item";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface CachedBox { readonly x: number; readonly y: number }

function itemFrom(target: EventTarget | null): HTMLElement | null {
  if (!target || typeof (target as Element).closest !== "function") return null;
  return (target as Element).closest<HTMLElement>(ITEM_SELECTOR);
}

function focusVisibleItem(host: HTMLElement | null): HTMLElement | null {
  if (!host) return null;
  try { return host.querySelector<HTMLElement>(`${ITEM_SELECTOR}:focus-visible`); } catch { return null; }
}

function useNativeRoving(itemsKey: string): {
  hostRef: RefObject<HTMLDivElement | null>;
  pillRef: RefObject<HTMLSpanElement | null>;
  onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerLeave: () => void;
  onFocusCapture: (event: FocusEvent<HTMLDivElement>) => void;
  onBlurCapture: (event: FocusEvent<HTMLDivElement>) => void;
} {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const cacheRef = useRef(new Map<HTMLElement, CachedBox>());
  const activeRef = useRef<HTMLElement | null>(null);
  const hoverRef = useRef<HTMLElement | null>(null);
  const shownRef = useRef(false);

  const hide = useCallback(() => {
    activeRef.current = null;
    shownRef.current = false;
    if (pillRef.current) pillRef.current.style.opacity = "0";
  }, []);

  const place = useCallback((item: HTMLElement, box: CachedBox) => {
    const pill = pillRef.current;
    if (!pill) return;
    activeRef.current = item;
    const transform = `translate3d(${box.x}px, ${box.y}px, 0)`;
    if (!shownRef.current && !prefersReducedMotion()) {
      // First entry: snap while still transparent, commit the position, then hand over to CSS glide.
      pill.style.transition = "none";
      pill.style.transform = transform;
      pill.style.opacity = "1";
      void pill.offsetWidth;
      pill.style.transition = "";
    } else {
      pill.style.transform = transform;
      pill.style.opacity = "1";
    }
    shownRef.current = true;
  }, []);

  const measure = useCallback(() => {
    const host = hostRef.current;
    const next = new Map<HTMLElement, CachedBox>();
    if (host) {
      for (const item of host.querySelectorAll<HTMLElement>(ITEM_SELECTOR)) {
        next.set(item, { x: item.offsetLeft, y: item.offsetTop });
      }
    }
    cacheRef.current = next;
    const current = activeRef.current;
    const box = current ? next.get(current) : undefined;
    if (current && box) place(current, box);
  }, [place]);

  const boxFor = useCallback((item: HTMLElement): CachedBox | undefined => {
    const cached = cacheRef.current.get(item);
    if (cached) return cached;
    measure();
    return cacheRef.current.get(item);
  }, [measure]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    activeRef.current = null;
    hoverRef.current = null;
    shownRef.current = false;
    if (pillRef.current) {
      pillRef.current.style.opacity = "0";
      pillRef.current.style.transition = "";
    }
    measure();
    let measureRaf = 0;
    const scheduleMeasure = () => {
      if (measureRaf) return;
      measureRaf = requestAnimationFrame(() => {
        measureRaf = 0;
        measure();
      });
    };
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(scheduleMeasure) : null;
    observer?.observe(host);
    window.addEventListener("resize", scheduleMeasure);
    return () => {
      if (measureRaf) cancelAnimationFrame(measureRaf);
      observer?.disconnect();
      window.removeEventListener("resize", scheduleMeasure);
    };
  }, [itemsKey, measure]);

  const onPointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;
    const host = hostRef.current;
    const item = itemFrom(event.target);
    if (!host || !item || !host.contains(item)) return;
    hoverRef.current = item;
    if (item === activeRef.current) return;
    const box = boxFor(item);
    if (box) place(item, box);
  }, [boxFor, place]);

  const onPointerLeave = useCallback(() => {
    const host = hostRef.current;
    hoverRef.current = null;
    const focused = focusVisibleItem(host);
    const box = focused ? boxFor(focused) : undefined;
    if (focused && box) { place(focused, box); return; }
    hide();
  }, [boxFor, hide, place]);

  const onFocusCapture = useCallback((event: FocusEvent<HTMLDivElement>) => {
    const item = itemFrom(event.target);
    if (!item || item === event.currentTarget) return;
    try { if (!item.matches(":focus-visible")) return; } catch { return; }
    const box = boxFor(item);
    if (box) place(item, box);
  }, [boxFor, place]);

  const onBlurCapture = useCallback((event: FocusEvent<HTMLDivElement>) => {
    const host = hostRef.current;
    const next = itemFrom(event.relatedTarget);
    const nextItem = next && host?.contains(next) ? next : focusVisibleItem(host);
    const hovered = hoverRef.current && host?.contains(hoverRef.current) ? hoverRef.current : null;
    const target = nextItem ?? hovered;
    if (target) {
      const box = boxFor(target);
      if (box) { place(target, box); return; }
    }
    hide();
  }, [boxFor, hide, place]);

  return { hostRef, pillRef, onPointerMove, onPointerLeave, onFocusCapture, onBlurCapture };
}

function NativeRovingGroup({ className, role, ariaLabel, itemsKey = "", children }: {
  className: string;
  role?: "menu";
  ariaLabel?: string;
  itemsKey?: string;
  children: ReactNode;
}): JSX.Element {
  const roving = useNativeRoving(itemsKey);
  return (
    <div ref={roving.hostRef} className={className} role={role} aria-label={ariaLabel}
      onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
      <span ref={roving.pillRef} className="ns-roving" aria-hidden="true" />
      {children}
    </div>
  );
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
  onChoose, onOpenApp, onOpenTerminal, onOpenCreations, onOpenLiveSettings, onToggleTheme, onHide,
}: NativeDockPopoverProps): JSX.Element {
  const winById = new Map(windows.map((w) => [w.id, w]));
  const extraWindows = windows.filter((w) => w.open && !BUILTIN_APP_IDS.has(w.id));
  const explorerWin = winById.get("explorer");
  const chromeWin = winById.get("chrome");
  const trashWin = winById.get("trash");
  const savedItems = useSavedCreations();
  const themeLabel = theme === "dark" ? (fr ? "Clair" : "Light") : (fr ? "Sombre" : "Dark");
  const choose = (action: () => void) => () => onChoose(action);
  const appMeta = (win: NativeDockWindow | undefined) => (
    win?.minimized ? <span className="ns-item-meta">{fr ? "réduite" : "min"}</span> : null
  );
  return (
    <div id="ns-popover" className="ns-pop" role="dialog" aria-labelledby="ns-pop-title" data-native-hit
      data-closing={closing ? "true" : undefined} inert={closing || undefined}>
      <p id="ns-pop-title" className="ns-pop-title">Forma</p>
      <NativeRovingGroup className="ns-list" role="menu" ariaLabel={fr ? "Applications Forma" : "Forma apps"} itemsKey="apps">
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
