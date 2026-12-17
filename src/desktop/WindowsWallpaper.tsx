/**
 * Interactive WebGL animated wallpaper powered by WallpaperScene (30 fps idle,
 * 60 fps while light follows pointer or look transitions; pauses during burn
 * or reduced motion). Falls back gracefully to the layered CSS bloom if WebGL
 * is unavailable.
 */
import { memo, useEffect, useRef, useState } from "react";
import { returnQuad, takeQuad, type PooledQuad } from "./fx/glPool";
import { lookAt } from "./fx/palettes";
import { WALLPAPER_KEY, WALLPAPER_SPEC } from "./fx/shaderSource";
import { WallpaperScene } from "./fx/wallpaperScene";

export interface WindowsWallpaperProps {
  theme: "light" | "dark";
  look: number;
  paused: boolean;
}

export const WindowsWallpaper = memo(function WindowsWallpaper({ theme, look, paused }: WindowsWallpaperProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<WallpaperScene | null>(null);
  const [hasGl, setHasGl] = useState(false);
  const lookId = lookAt(look).id;
  const grade = lookAt(look)[theme];

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const item: PooledQuad | null = takeQuad(WALLPAPER_KEY, WALLPAPER_SPEC);
    if (!item) return;
    setHasGl(true);
    const canvas = item.canvas;
    Object.assign(canvas.style, {
      position: "absolute", inset: "0", width: "100%", height: "100%", display: "block", pointerEvents: "none",
    });
    host.appendChild(canvas);
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    const scene = new WallpaperScene(item.quad, canvas, grade, still);
    sceneRef.current = scene;
    let viewW = host.clientWidth || window.innerWidth || 1;
    let viewH = host.clientHeight || window.innerHeight || 1;
    const fit = () => {
      viewW = host.clientWidth || window.innerWidth || 1;
      viewH = host.clientHeight || window.innerHeight || 1;
      scene.resize(viewW, viewH);
    };
    fit();
    scene.setPaused(paused);
    const ro = new ResizeObserver(fit);
    ro.observe(host);
    const onMove = (e: PointerEvent) => {
      scene.pointer(Math.min(1, Math.max(0, e.clientX / viewW)), Math.min(1, Math.max(0, 1 - e.clientY / viewH)));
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
      returnQuad(WALLPAPER_KEY, item);
      setHasGl(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { sceneRef.current?.setGrade(grade, true); }, [grade]);
  useEffect(() => { sceneRef.current?.setPaused(paused || document.hidden); }, [paused]);

  return (
    <div
      ref={hostRef}
      className="wd-wallpaper"
      data-theme={theme}
      data-look={lookId}
      data-paused={paused ? "true" : "false"}
      aria-hidden="true"
    >
      {!hasGl && (
        <div className="wd-bloom">
          <span className="wd-wp-layer wd-wp-sky" />
          <span className="wd-wp-layer wd-wp-warm" />
        </div>
      )}
    </div>
  );
});
