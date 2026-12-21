/** Window manager: z-order, open from an origin, close, minimise to the taskbar, maximise, move, resize. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { DesktopAppId, DesktopWindowState } from "./desktopTypes";
import { TASKBAR_H, currentTopWindowZ, dockTarget, initialWindows, launchFrom, nextWindowZ } from "./desktopLayout";

const CLOSE_MS = 190;
const isReducedMotion = (): boolean =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
  && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface DesktopWindows {
  windows: Record<DesktopAppId, DesktopWindowState>;
  activeApp: DesktopAppId | null;
  focus: (id: DesktopAppId) => void;
  open: (id: DesktopAppId, from?: DOMRect | null) => void;
  close: (id: DesktopAppId) => void;
  minimize: (id: DesktopAppId) => void;
  toggleMaximize: (id: DesktopAppId) => void;
  move: (id: DesktopAppId, x: number, y: number) => void;
  resize: (id: DesktopAppId, width: number, height: number) => void;
  taskbarClick: (id: DesktopAppId, from: DOMRect | null) => void;
  anyMaximized: boolean;
}

interface DesktopState {
  windows: Record<DesktopAppId, DesktopWindowState>;
  activeApp: DesktopAppId | null;
}

/** Airy first-open geometry that clears the icon rail, taskbar and companion perch. */
function balancedInitialWindows(fr: boolean): Record<DesktopAppId, DesktopWindowState> {
  const base = initialWindows(fr);
  if (typeof window === "undefined") return base;
  const vw = window.innerWidth;
  const workH = Math.max(240, window.innerHeight - TASKBAR_H);
  const chromeW = Math.min(Math.max(460, vw - 24), Math.max(300, Math.min(960, Math.round(vw - 340))));
  const chromeH = Math.min(Math.max(360, workH - 24), Math.max(300, Math.min(660, Math.round(workH * 0.84))));
  const explorerW = Math.min(Math.max(460, vw - 24), Math.max(300, Math.min(900, Math.round(vw - 440))));
  const explorerH = Math.min(Math.max(360, workH - 24), Math.max(300, Math.min(580, Math.round(workH * 0.76))));
  const trashW = Math.min(520, Math.max(280, vw - 24));
  const trashH = Math.min(390, Math.max(280, workH - 24));
  return {
    chrome: {
      ...base.chrome,
      x: Math.max(12, Math.round((vw - chromeW) / 2) - 10),
      y: Math.max(12, Math.round((workH - chromeH) / 2)),
      width: chromeW,
      height: chromeH,
    },
    explorer: {
      ...base.explorer,
      x: Math.max(12, Math.round((vw - explorerW) / 2) - 22),
      y: Math.max(12, Math.round((workH - explorerH) / 2) + 12),
      width: explorerW,
      height: explorerH,
    },
    trash: {
      ...base.trash,
      x: Math.max(12, Math.round((vw - trashW) / 2)),
      y: Math.max(12, Math.round((workH - trashH) / 2)),
      width: trashW,
      height: trashH,
    },
  };
}

function maxZIndex(windows: Record<DesktopAppId, DesktopWindowState>): number {
  return Math.max(windows.chrome.zIndex, windows.explorer.zIndex, windows.trash.zIndex);
}

/** Pure raise: returns the previous state when the window is already active and topmost. */
function raised(state: DesktopState, id: DesktopAppId, patch: Partial<DesktopWindowState> | null): DesktopState {
  const win = state.windows[id];
  const top = Math.max(maxZIndex(state.windows), currentTopWindowZ());
  const visibleTop = win.open && !win.closing && !win.minimized && win.zIndex >= top;
  if (visibleTop && patch === null) {
    if (state.activeApp === id) return state;
    return { windows: state.windows, activeApp: id };
  }
  const zIndex = visibleTop ? win.zIndex : nextWindowZ(top);
  const nextWin: DesktopWindowState = { ...win, ...patch, open: true, minimized: false, closing: false, zIndex };
  if (state.activeApp === id && nextWin.zIndex === win.zIndex && nextWin.maximized === win.maximized &&
    nextWin.open === win.open && nextWin.minimized === win.minimized && nextWin.closing === win.closing &&
    nextWin.x === win.x && nextWin.y === win.y && nextWin.width === win.width && nextWin.height === win.height &&
    nextWin.fromX === win.fromX && nextWin.fromY === win.fromY && nextWin.fromS === win.fromS) return state;
  return { windows: { ...state.windows, [id]: nextWin }, activeApp: id };
}

export function useDesktopWindows(fr: boolean, onActivate: () => void): DesktopWindows {
  const [state, setState] = useState<DesktopState>(() => ({ windows: balancedInitialWindows(fr), activeApp: null }));
  const closeTimers = useRef<Partial<Record<DesktopAppId, number>>>({});
  const activate = useRef(onActivate);
  useEffect(() => { activate.current = onActivate; }, [onActivate]);

  useEffect(() => {
    const timers = closeTimers.current;
    return () => Object.values(timers).forEach((id) => { if (id) window.clearTimeout(id); });
  }, []);
  useEffect(() => {
    setState((prev) => {
      const expTitle = fr ? "Explorateur de fichiers" : "File Explorer";
      const trashTitle = fr ? "Corbeille" : "Recycle Bin";
      if (prev.windows.explorer.title === expTitle && prev.windows.trash.title === trashTitle) return prev;
      return { ...prev, windows: { ...prev.windows, explorer: { ...prev.windows.explorer, title: expTitle }, trash: { ...prev.windows.trash, title: trashTitle } } };
    });
  }, [fr]);

  const focus = useCallback((id: DesktopAppId) => {
    activate.current();
    setState((prev) => raised(prev, id, null));
  }, []);

  const open = useCallback((id: DesktopAppId, from?: DOMRect | null) => {
    const pending = closeTimers.current[id];
    if (pending) {
      window.clearTimeout(pending);
      delete closeTimers.current[id];
    }
    activate.current();
    setState((prev) => {
      const win = prev.windows[id];
      return raised(prev, id, win.open && !win.closing ? null : launchFrom(win, from));
    });
  }, []);

  const close = useCallback((id: DesktopAppId) => {
    if (closeTimers.current[id] !== undefined) return;
    if (isReducedMotion()) {
      setState((prev) => {
        const win = prev.windows[id];
        if (!win.open) return prev;
        const activeApp = prev.activeApp === id ? null : prev.activeApp;
        return { windows: { ...prev.windows, [id]: { ...win, open: false, minimized: false, closing: false } }, activeApp };
      });
      return;
    }
    setState((prev) => {
      const win = prev.windows[id];
      if (!win.open || win.closing) return prev;
      const activeApp = prev.activeApp === id ? null : prev.activeApp;
      return { windows: { ...prev.windows, [id]: { ...win, closing: true } }, activeApp };
    });
    closeTimers.current[id] = window.setTimeout(() => {
      delete closeTimers.current[id];
      setState((prev) => {
        const win = prev.windows[id];
        if (!win.open || !win.closing) return prev;
        return { ...prev, windows: { ...prev.windows, [id]: { ...win, open: false, minimized: false, closing: false } } };
      });
    }, CLOSE_MS);
  }, []);

  const minimize = useCallback((id: DesktopAppId) => {
    setState((prev) => {
      const win = prev.windows[id];
      if (!win.open || win.closing || win.minimized) return prev;
      const activeApp = prev.activeApp === id ? null : prev.activeApp;
      return { windows: { ...prev.windows, [id]: { ...win, ...dockTarget(win), minimized: true } }, activeApp };
    });
  }, []);

  const toggleMaximize = useCallback((id: DesktopAppId) => {
    activate.current();
    setState((prev) => raised(prev, id, { maximized: !prev.windows[id].maximized }));
  }, []);

  const move = useCallback((id: DesktopAppId, x: number, y: number) => {
    setState((prev) => {
      const win = prev.windows[id];
      if (!win.open || (win.x === x && win.y === y)) return prev;
      return { ...prev, windows: { ...prev.windows, [id]: { ...win, x, y } } };
    });
  }, []);

  const resize = useCallback((id: DesktopAppId, width: number, height: number) => {
    setState((prev) => {
      const win = prev.windows[id];
      if (!win.open) return prev;
      let nextW = Math.round(width), nextH = Math.round(height);
      if (typeof window !== "undefined") {
        const bottomInset = typeof document !== "undefined" && document.documentElement.dataset.shell === "native" ? 0 : TASKBAR_H;
        const maxW = Math.max(240, window.innerWidth - Math.max(0, win.x));
        const maxH = Math.max(200, window.innerHeight - bottomInset - Math.max(0, win.y));
        const minW = Math.min(280, maxW), minH = Math.min(220, maxH);
        nextW = Math.max(minW, Math.min(nextW, maxW));
        nextH = Math.max(minH, Math.min(nextH, maxH));
      }
      if (win.width === nextW && win.height === nextH) return prev;
      return { ...prev, windows: { ...prev.windows, [id]: { ...win, width: nextW, height: nextH } } };
    });
  }, []);

  const { windows, activeApp } = state;
  const taskbarClick = useCallback((id: DesktopAppId, from: DOMRect | null) => {
    const win = windows[id];
    if (!win.open || win.closing) return open(id, from);
    if (win.minimized || activeApp !== id) return focus(id);
    minimize(id);
  }, [activeApp, focus, minimize, open, windows]);

  const anyMaximized = Object.values(windows).some((w) => w.open && !w.closing && !w.minimized && w.maximized);

  return { windows, activeApp, focus, open, close, minimize, toggleMaximize, move, resize, taskbarClick, anyMaximized };
}
