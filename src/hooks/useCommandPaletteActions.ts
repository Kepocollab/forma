import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { CommandPaletteProps, StarterLaunchId } from "@/components/studio/CommandPalette";
import type { ContextLang } from "@/context/types";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import type { useContextWorkspace } from "@/hooks/useContextWorkspace";
import type { useFormaSession } from "@/hooks/useFormaSession";
import type { useStudioHome } from "@/hooks/useStudioHome";

const NON_TEXT_INPUT_TYPES = new Set(["range", "checkbox", "radio", "button", "submit", "reset"]);

function isTextInputElement(target: HTMLElement | null): boolean {
  if (!target) return false;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.has(target.type.toLowerCase());
  return target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable;
}

interface SpeedShortcuts {
  onToggleTheme?: () => void;
  onFork?: () => void;
  onCompare?: () => void;
}

/**
 * Alt/Option desktop accelerators for the few verbs worth memorizing.
 * Inert while typing, composing, or whenever a menu/dialog owns the focus.
 */
function useSpeedShortcuts(input: SpeedShortcuts): void {
  const latest = useRef(input);
  latest.current = input;
  const active = Boolean(input.onToggleTheme || input.onFork || input.onCompare);
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.isComposing || event.defaultPrevented) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA"
        || target.tagName === "SELECT" || target.isContentEditable));
      if (typing || document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
      const { onToggleTheme, onFork, onCompare } = latest.current;
      const letter = event.key.length === 1 ? event.key.toLowerCase() : "";
      const run = event.code === "KeyT" || letter === "t" ? onToggleTheme
        : event.code === "KeyB" || letter === "b" ? onFork
        : event.code === "KeyC" || letter === "c" ? onCompare : undefined;
      if (!run) return;
      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);
}

/** Measures the bottom CommandDock wrapper so toasts stay 0px above attached sources. */
export function useDockHeight(ref: RefObject<HTMLDivElement | null>, active: boolean, scopeKey: string): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!active || !el) { setHeight(0); return; }
    const measure = () => setHeight(Math.round(el.getBoundingClientRect().height));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, active, scopeKey]);
  return height;
}

/** Tracks a responsive max-width breakpoint cleanly in client components and SSR. */
export function useNarrowViewport(maxWidth = 479): boolean {
  const [narrow, setNarrow] = useState(
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(`(max-width: ${maxWidth}px)`).matches,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(`(max-width: ${maxWidth}px)`);
    const sync = () => setNarrow(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [maxWidth]);
  return narrow;
}

/** Prefetches lazy workspace UI when opening a space or once the Home screen settles idle. */
export function useIdlePrefetch(prefetchNow: boolean, load: () => Promise<unknown>): void {
  useEffect(() => {
    if (prefetchNow) { void load(); return; }
    const trigger = () => { void load(); };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const idleId = win.requestIdleCallback(trigger, { timeout: 2500 });
      return () => { win.cancelIdleCallback?.(idleId); };
    }
    const timer = window.setTimeout(trigger, 2000);
    return () => { window.clearTimeout(timer); };
  }, [prefetchNow, load]);
}

/** Global keyboard shortcuts: palette, workspace cycling, Undo/Redo, and the Alt/Option speed verbs. */
export function useAppShortcuts({
  session,
  compareOpen,
  connectOpen,
  paletteOpen,
  onTogglePalette,
  onOpenPalette,
  onToggleTheme,
  onFork,
  onCompare,
}: {
  session: ReturnType<typeof useFormaSession>;
  compareOpen: boolean;
  connectOpen: boolean;
  paletteOpen: boolean;
  onTogglePalette: () => void;
  onOpenPalette: () => void;
  onToggleTheme?: () => void;
  onFork?: () => void;
  onCompare?: () => void;
}): void {
  useSpeedShortcuts({ onToggleTheme, onFork, onCompare });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const target = event.target instanceof HTMLElement ? event.target : null;
      const textEditing = isTextInputElement(target);
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && !event.isComposing && key === "k") {
        if (event.defaultPrevented) return;
        if (!paletteOpen && (compareOpen || connectOpen || document.querySelector('[aria-modal="true"]'))) return;
        event.preventDefault();
        onTogglePalette();
        return;
      }
      if (!event.metaKey && !event.ctrlKey && !event.altKey && !event.isComposing && event.key === "/" && !textEditing) {
        if (event.defaultPrevented || paletteOpen || compareOpen || connectOpen || document.querySelector('[aria-modal="true"]')) return;
        event.preventDefault();
        onOpenPalette();
        return;
      }
      if (compareOpen || connectOpen || paletteOpen || event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      if (textEditing && target?.tagName !== "SELECT") return;
      if (event.altKey && !event.metaKey && !event.ctrlKey && (key === "[" || key === "]")) {
        const list = session.workspaces;
        if (list.length < 2) return;
        event.preventDefault();
        const idx = list.findIndex((w) => w.id === session.activeWorkspaceId);
        const next = list[((idx < 0 ? 0 : idx) + (key === "]" ? 1 : -1) + list.length) % list.length];
        if (next) session.selectWorkspace(next.id);
        return;
      }
      if (session.showHome || (!event.metaKey && !event.ctrlKey)) return;
      if (key === "z" && !event.shiftKey) { event.preventDefault(); session.undo(); }
      else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); session.redo(); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [compareOpen, connectOpen, paletteOpen, session, onTogglePalette, onOpenPalette]);
}

interface PaletteWiringInput {
  session: ReturnType<typeof useFormaSession>;
  ctx: ReturnType<typeof useContextWorkspace>;
  home: ReturnType<typeof useStudioHome>;
  travel: { open: (id?: string) => void; back: () => void };
  theme: "light" | "dark";
  paletteOpen: boolean;
  inspectorOpen: boolean;
  surfaceReady: boolean;
  canCompare: boolean;
  canReset: boolean;
  active?: SavedWorkspace;
  onClosePalette: () => void;
  onOpenCompare: () => void;
  onOpenConnect: () => void;
  onToggleTheme: () => void;
  onToggleInspector: () => void;
  onRequestQuotes: () => void;
}

/** Pure builder for CommandPalette props; exported for direct unit testing of P0 prompt/starter routing. */
export function buildCommandPaletteProps({
  session, ctx, home, travel, theme, paletteOpen, inspectorOpen, surfaceReady, canCompare, canReset, active,
  onClosePalette, onOpenCompare, onOpenConnect, onToggleTheme, onToggleInspector, onRequestQuotes,
}: PaletteWiringInput): CommandPaletteProps {
  const fr = ctx.lang === "fr";
  const activeLocked = active?.status === "locked";
  const createNewFromPrompt = (prompt: string) => {
    const clean = prompt.trim();
    if (!clean) return;
    travel.open();
    const result = ctx.submitPromptWithSources(clean, false);
    if (result === "preserve" && !session.showHome) {
      const unavailable = session.mode === "live" && (!session.liveStatus.available || session.liveStatus.provider === "none");
      const fallback = unavailable
        ? (fr ? "IA indisponible. Ouvre les réglages IA pour te connecter." : "AI is unavailable. Open AI settings to connect.")
        : (fr ? "Précise des chiffres, dates ou active l’IA dans les réglages." : "Add numbers, dates, or enable AI in Settings.");
      session.notify(ctx.sourceIssue || fallback);
    }
  };
  const createStarter = (id: StarterLaunchId) => {
    if (id === "quotes") {
      if (!session.showHome) { travel.back(); session.openNewHome(); }
      onRequestQuotes();
      return;
    }
    travel.open();
    home.create(id);
  };
  const lang: ContextLang = ctx.lang;
  return {
    open: paletteOpen, lang, theme, showHome: session.showHome, isStreaming: session.isStreaming, inspectorOpen,
    canUndo: !activeLocked && session.canUndo, canRedo: !activeLocked && session.canRedo, canReset,
    workspaces: session.workspaces, activeWorkspaceId: session.activeWorkspaceId, onClose: onClosePalette,
    onOpenSpace: (id: string) => { travel.open(id); session.selectWorkspace(id); },
    onCreateStarter: createStarter, onBuildPrompt: createNewFromPrompt,
    onGoHome: !session.showHome ? () => { travel.back(); session.openNewHome(); } : undefined,
    onUndo: !session.showHome && !activeLocked && session.canUndo ? session.undo : undefined,
    onRedo: !session.showHome && !activeLocked && session.canRedo ? session.redo : undefined,
    onReset: canReset ? () => session.resetSurface() : undefined,
    onExportCopy: !session.showHome && surfaceReady ? () => session.exportActiveWorkspace("copy") : undefined,
    onOpenConnect,
    onFork: surfaceReady ? () => session.duplicateWorkspace(session.activeWorkspaceId) : undefined,
    onCompare: canCompare ? onOpenCompare : undefined,
    onToggleLock: active && !session.showHome ? () => session.toggleWorkspaceStatus(active.id) : undefined,
    onToggleTheme, onToggleLanguage: ctx.toggleLanguage,
    onToggleInspector: !session.showHome ? onToggleInspector : undefined,
  };
}

/** Wires CommandPalette actions safely without leaking active/locked workspace state on new builds. */
export function useCommandPaletteActions(input: PaletteWiringInput): CommandPaletteProps {
  const {
    session, ctx, home, travel, theme, paletteOpen, inspectorOpen, surfaceReady, canCompare, canReset, active,
    onClosePalette, onOpenCompare, onOpenConnect, onToggleTheme, onToggleInspector, onRequestQuotes,
  } = input;
  // Same speed verbs as useAppShortcuts; whichever listener runs first claims the key.
  const speedFork = !session.showHome && surfaceReady && active ? () => session.duplicateWorkspace(active.id) : undefined;
  useSpeedShortcuts({ onToggleTheme, onFork: speedFork, onCompare: canCompare ? onOpenCompare : undefined });
  return useMemo(() => buildCommandPaletteProps({
    session, ctx, home, travel, theme, paletteOpen, inspectorOpen, surfaceReady, canCompare, canReset, active,
    onClosePalette, onOpenCompare, onOpenConnect, onToggleTheme, onToggleInspector, onRequestQuotes,
  }), [
    active, canCompare, canReset, ctx, home, inspectorOpen, onClosePalette, onOpenCompare,
    onOpenConnect, onRequestQuotes, onToggleInspector, onToggleTheme, paletteOpen, session, surfaceReady, theme, travel,
  ]);
}
