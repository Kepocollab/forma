/** Compact launcher pill docked bottom-right of the real desktop: Forma's apps, open
 * windows, theme and "Masquer". Lives on top of every overlay layer. The popup stays mounted
 * through a short GPU exit ([data-closing]) so open, close and hover feel continuous. */
import { useCallback, useEffect, useRef, useState, type FocusEvent, type JSX } from "react";
import { FormaMark } from "@/components/FormaMark";
import type { DesktopAppId } from "../desktopTypes";
import { armLasso } from "../lasso/lassoEvents";
import { NativeDockPopover } from "./nativeDockParts";
import { prefersReducedMotion } from "./nativeDockRoving";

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
  onOpenLiveSettings?: () => void;
  onArmLasso?: () => void;
  onToggleTheme: () => void;
  onHide: () => void;
  /** Mounted under the snapshot curtain before open: hidden until the cover lifts. */
  prewarm?: boolean;
}

type DockPhase = "closed" | "open" | "closing";
const POP_EXIT_MS = 140;
const ROVING_KEYS = new Set(["ArrowDown", "ArrowUp", "Home", "End"]);

export function NativeDock({
  lang, theme, windows, terminalOpen,
  onOpenApp, onOpenTerminal, onOpenCreations, onOpenLiveSettings, onArmLasso, onToggleTheme, onHide, prewarm = false,
}: NativeDockProps): JSX.Element {
  const fr = lang === "fr";
  const [phase, setPhase] = useState<DockPhase>("closed");
  const [warm, setWarm] = useState(false);
  const open = phase === "open";
  const closing = phase === "closing";
  const mounted = phase !== "closed";
  const phaseRef = useRef<DockPhase>(phase);
  phaseRef.current = phase;
  const rootRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  const pointerInsideRef = useRef(false);
  const pointerTimerRef = useRef(0);

  useEffect(() => () => window.clearTimeout(pointerTimerRef.current), []);

  useEffect(() => {
    if (prewarm) setWarm(false);
  }, [prewarm]);

  // Warm the popup's shadow/border layer on handle hover or focus so idle frames stay quiet and first open stays smooth.
  const warmHandle = useCallback(() => {
    if (!prewarm && phaseRef.current === "closed") setWarm(true);
  }, [prewarm]);

  const openDock = useCallback(() => {
    phaseRef.current = "open";
    setWarm(false);
    setPhase("open");
    if (!rootRef.current?.contains(document.activeElement)) {
      handleRef.current?.focus({ preventScroll: true });
    }
  }, []);
  const closeDock = useCallback(() => {
    setPhase((current) => {
      if (current !== "open") return current;
      return prefersReducedMotion() ? "closed" : "closing";
    });
  }, []);

  const handleRootPointerDown = useCallback(() => {
    pointerInsideRef.current = true;
    window.clearTimeout(pointerTimerRef.current);
    pointerTimerRef.current = window.setTimeout(() => { pointerInsideRef.current = false; }, 0);
  }, []);

  const handleRootBlur = useCallback((event: FocusEvent<HTMLDivElement>) => {
    if (!open) return;
    const next = event.relatedTarget as Node | null;
    if (next === null && pointerInsideRef.current) return;
    if (!rootRef.current?.contains(next)) closeDock();
  }, [open, closeDock]);

  useEffect(() => {
    if (phase !== "closing") return undefined;
    const timer = window.setTimeout(() => setPhase("closed"), POP_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Escape, roving menu keys (scoped to rootRef), outside pointer, and window blur.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      const root = rootRef.current;
      const active = document.activeElement;
      if (event.key === "Escape") {
        event.stopPropagation();
        const focusInside = Boolean(root?.contains(active));
        closeDock();
        if (focusInside) handleRef.current?.focus({ preventScroll: true });
        return;
      }
      if (!ROVING_KEYS.has(event.key) || !root || !active || !root.contains(active)) return;
      const items = Array.from(root.querySelectorAll<HTMLButtonElement>(".ns-pop .ns-item:not(:disabled)"));
      if (!items.length) return;
      event.preventDefault();
      event.stopPropagation();
      const current = items.indexOf(active as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
        : event.key === "ArrowDown" ? (current + 1 + items.length) % items.length
        : (current <= 0 ? items.length - 1 : current - 1);
      items[next]?.focus({ preventScroll: true });
    };
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) closeDock();
    };
    const onBlur = () => closeDock();
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [open, closeDock]);

  const choose = useCallback((action: () => void) => {
    closeDock();
    action();
  }, [closeDock]);

  const handleArmLasso = useCallback(() => {
    choose(() => {
      if (onArmLasso) onArmLasso();
      else armLasso("native-dock");
    });
  }, [choose, onArmLasso]);

  const toggle = () => {
    if (open) closeDock();
    else openDock();
  };

  return (
    <div
      className="ns-root"
      ref={rootRef}
      data-open={open ? "true" : "false"}
      data-prewarm={prewarm ? "true" : undefined}
      onPointerDownCapture={handleRootPointerDown}
      onBlur={handleRootBlur}
    >
      {warm && !mounted && !prewarm && <div className="ns-prewarm" aria-hidden="true" />}
      {mounted && (
        <NativeDockPopover
          fr={fr} theme={theme} windows={windows} terminalOpen={terminalOpen} closing={closing}
          onChoose={choose} onArmLasso={handleArmLasso} onOpenApp={onOpenApp} onOpenTerminal={onOpenTerminal}
          onOpenCreations={onOpenCreations} onOpenLiveSettings={onOpenLiveSettings}
          onToggleTheme={onToggleTheme} onHide={onHide}
        />
      )}
      <button
        ref={handleRef}
        type="button"
        className="ns-handle forma-press forma-focus-glow"
        data-native-hit
        data-creations-target="active"
        data-testid="native-dock-handle"
        aria-label="TRAIT"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={mounted ? "ns-popover" : undefined}
        onPointerEnter={warmHandle}
        onPointerDown={warmHandle}
        onFocus={warmHandle}
        onClick={toggle}
      >
        <FormaMark size={22} />
      </button>
    </div>
  );
}
