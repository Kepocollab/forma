/**
 * Hybrid WebGL 1 + Canvas 2D Retina desktop wallpaper powered by WallpaperScene:
 * 4 light atelier compositions and 4 distinct dark watchmaker/architect scenes,
 * reacting live to pointer/Trait position and real desktop states (idle, think,
 * work, linked, done). Pauses cleanly when maximized, hidden, or reduced-motion.
 */
import { memo, useEffect, useRef, useState } from "react";
import { lookAt, lookInkRgb, themeLookId, type WallpaperState } from "./fx/palettes";
import { WallpaperScene } from "./fx/wallpaperScene";

export interface WindowsWallpaperProps {
  theme: "light" | "dark";
  look: number;
  paused: boolean;
  state?: "idle" | "think" | "work" | "done" | "error";
}

const TRAIT_BODY_SELECTOR = '[data-testid="desktop-companion-orb"] .trait-body';
const STATE_ATTRS = ["data-link-active", "data-forma-notebook-drawing", "data-forma-outil-drawing"] as const;

function readDomFlags(): { linkActive: boolean; drawing: boolean } {
  if (typeof document === "undefined") return { linkActive: false, drawing: false };
  const ds = document.documentElement.dataset;
  return {
    linkActive: ds.linkActive === "true",
    drawing: ds.formaNotebookDrawing === "true" || ds.formaOutilDrawing === "true",
  };
}

function resolveWallpaperState(
  openUiState: WindowsWallpaperProps["state"],
  flags: { linkActive: boolean; drawing: boolean },
): WallpaperState {
  if (flags.drawing || openUiState === "work") return "work";
  if (openUiState === "think") return "think";
  if (flags.linkActive) return "linked";
  if (openUiState === "done") return "done";
  return "idle";
}

export const WindowsWallpaper = memo(function WindowsWallpaper({
  theme,
  look,
  paused,
  state = "idle",
}: WindowsWallpaperProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<WallpaperScene | null>(null);
  const [domFlags, setDomFlags] = useState(readDomFlags);

  const spec = lookAt(look);
  const dataLook = themeLookId(look, theme);
  const resolvedState = resolveWallpaperState(state, domFlags);

  useEffect(() => {
    const sync = () => {
      const next = readDomFlags();
      setDomFlags((cur) => (cur.linkActive === next.linkActive && cur.drawing === next.drawing ? cur : next));
    };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: [...STATE_ATTRS] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    const scene = new WallpaperScene(host, spec.id, theme, lookInkRgb(spec, theme), still);
    sceneRef.current = scene;

    let viewW = host.clientWidth || window.innerWidth || 1;
    let viewH = host.clientHeight || window.innerHeight || 1;
    const fit = () => {
      viewW = host.clientWidth || window.innerWidth || 1;
      viewH = host.clientHeight || window.innerHeight || 1;
      scene.resize(viewW, viewH);
    };
    fit();
    scene.setState(resolvedState);
    scene.setPaused(paused || document.hidden);

    const ro = new ResizeObserver(fit);
    ro.observe(host);

    const onMove = (e: PointerEvent) => {
      const pu = Math.min(1, Math.max(0, e.clientX / viewW));
      const pv = Math.min(1, Math.max(0, e.clientY / viewH));
      const body = document.querySelector<HTMLElement>(TRAIT_BODY_SELECTOR);
      const rect = body?.getBoundingClientRect();
      if (rect && (rect.left !== 0 || rect.top !== 0)) {
        const tu = Math.min(1, Math.max(0, (rect.left + rect.width * 0.5) / viewW));
        const tv = Math.min(1, Math.max(0, (rect.top + rect.height * 0.5) / viewH));
        scene.pointer(tu * 0.62 + pu * 0.38, tv * 0.62 + pv * 0.38);
      } else {
        scene.pointer(pu, pv);
      }
    };
    const onVis = () => { scene.setPaused(paused || document.hidden); };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("visibilitychange", onVis);
      ro.disconnect();
      scene.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    sceneRef.current?.setScene(spec.id, theme, lookInkRgb(spec, theme), true);
  }, [spec, theme]);

  useEffect(() => {
    sceneRef.current?.setState(resolvedState);
  }, [resolvedState]);

  useEffect(() => {
    sceneRef.current?.setPaused(paused || document.hidden);
  }, [paused]);

  return (
    <div
      ref={hostRef}
      className="wd-wallpaper"
      data-theme={theme}
      data-look={dataLook}
      data-state={resolvedState}
      data-paused={paused ? "true" : "false"}
      aria-hidden="true"
    />
  );
});
