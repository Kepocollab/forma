/* Orchestrates smooth GPU exit/enter transitions between OutilFrame and its collapsed .outil-vignette. */
import { useEffect, useRef, useState, type RefObject } from "react";
import { playOutilExit } from "./outilExitMotion";
import { prefersReduced } from "./outilKit";

export const VIGNETTE_EXIT_MS = 160;

export interface OutilFramePresence {
  readonly shownCollapsed: boolean;
  readonly vignetteClosing: boolean;
}

/** Smoothly transitions between expanded frame (`playOutilExit`) and collapsed vignette (`data-closing`). */
export function useOutilFramePresence(
  toolId: string,
  collapsed: boolean,
  frameRef: RefObject<HTMLDivElement | null>,
): OutilFramePresence {
  const [shownCollapsed, setShownCollapsed] = useState(collapsed);
  const [vignetteClosing, setVignetteClosing] = useState(false);
  const mountedRef = useRef(true);
  const prevToolIdRef = useRef(toolId);
  const exitCancelRef = useRef<(() => void) | null>(null);
  const timerRef = useRef(0);

  const clearPending = () => {
    exitCancelRef.current?.();
    exitCancelRef.current = null;
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = 0;
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPending();
    };
  }, []);

  useEffect(() => {
    if (prevToolIdRef.current !== toolId) {
      prevToolIdRef.current = toolId;
      clearPending();
      setVignetteClosing(false);
      setShownCollapsed(collapsed);
      return;
    }

    if (collapsed === shownCollapsed) {
      clearPending();
      setVignetteClosing(false);
      return;
    }

    if (collapsed) {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = 0;
      }
      setVignetteClosing(false);
      const el = frameRef.current;
      if (prefersReduced() || !el) {
        setShownCollapsed(true);
        return;
      }
      exitCancelRef.current?.();
      exitCancelRef.current = playOutilExit(toolId, el, () => {
        exitCancelRef.current = null;
        if (mountedRef.current) setShownCollapsed(true);
      });
      return;
    }

    exitCancelRef.current?.();
    exitCancelRef.current = null;
    if (prefersReduced() || typeof window === "undefined") {
      setVignetteClosing(false);
      setShownCollapsed(false);
      return;
    }
    setVignetteClosing(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = 0;
      if (!mountedRef.current) return;
      setVignetteClosing(false);
      setShownCollapsed(false);
    }, VIGNETTE_EXIT_MS);
  }, [toolId, collapsed, shownCollapsed, frameRef]);

  return { shownCollapsed, vignetteClosing };
}
