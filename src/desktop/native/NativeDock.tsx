/** Compact launcher pill docked bottom-right of the real desktop: Forma's apps, open
 * windows, theme and "Masquer". Lives on top of every overlay layer. The popup stays mounted
 * through a short GPU exit ([data-closing]) so open, close and hover feel continuous. */
import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { FormaMark } from "@/components/FormaMark";
import type { DesktopAppId } from "../desktopTypes";
import { NativeDockPopover, prefersReducedMotion } from "./nativeDockParts";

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
  onOpenApp, onOpenTerminal, onOpenCreations, onOpenLiveSettings, onToggleTheme, onHide, prewarm = false,
}: NativeDockProps): JSX.Element {
  const fr = lang === "fr";
  const [phase, setPhase] = useState<DockPhase>("closed");
  const [warm, setWarm] = useState(true);
  const open = phase === "open";
  const closing = phase === "closing";
  const mounted = phase !== "closed";
  const rootRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);

  // Warm the popup's shadow/border layer once after the cover lifts so the very first open stays at 60 fps.
  useEffect(() => {
    if (prewarm) return undefined;
    const timer = window.setTimeout(() => setWarm(false), 380);
    return () => window.clearTimeout(timer);
  }, [prewarm]);

  const openDock = useCallback(() => setPhase("open"), []);
  const closeDock = useCallback(() => {
    setPhase((current) => {
      if (current !== "open") return current;
      return prefersReducedMotion() ? "closed" : "closing";
    });
  }, []);

  useEffect(() => {
    if (phase !== "closing") return undefined;
    const timer = window.setTimeout(() => setPhase("closed"), POP_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Escape, outside pointer and window blur all close through the presence state.
  useEffect(() => {
    if (!mounted) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      closeDock();
      handleRef.current?.focus({ preventScroll: true });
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
  }, [mounted, closeDock]);

  // Roving arrow-key focus inside the launcher menu.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (!ROVING_KEYS.has(event.key)) return;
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

  const choose = useCallback((action: () => void) => {
    closeDock();
    action();
  }, [closeDock]);

  const toggle = () => {
    if (open) closeDock();
    else openDock();
  };

  return (
    <div className="ns-root" ref={rootRef} data-open={open ? "true" : "false"} data-prewarm={prewarm ? "true" : undefined}>
      {warm && <div className="ns-prewarm" aria-hidden="true" />}
      {mounted && (
        <NativeDockPopover
          fr={fr} theme={theme} windows={windows} terminalOpen={terminalOpen} closing={closing}
          onChoose={choose} onOpenApp={onOpenApp} onOpenTerminal={onOpenTerminal}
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
        aria-label="Forma"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={mounted ? "ns-popover" : undefined}
        onClick={toggle}
      >
        <FormaMark size={22} />
      </button>
    </div>
  );
}
