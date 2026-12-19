import { AURORA_MS, startSky, type AuroraField } from "./auroraCurve";

let runningTimer = 0;
let runningCleanup: ((replaced?: boolean) => void) | null = null;

export const AURORA_START_EVENT = "forma:aurora";
export const AURORA_SETTLE_EVENT = "forma:aurora-settle";

export function supportsAurora(): boolean {
  return typeof document !== "undefined" && typeof window !== "undefined";
}

/**
 * Live zero-freeze Aurora theme switch (no `document.startViewTransition`, no
 * frozen full-screen bitmaps, no input blocking). The RGB canvas clips its own
 * live dark sky & ribbons directly over the scrolling light marquee while
 * targeted CSS chrome tokens cross-fade smoothly.
 */
export function runAuroraWave(nextTheme: "dark" | "light", originX: number, commit: () => void): boolean {
  if (!supportsAurora()) return false;
  if (runningCleanup) runningCleanup(true);

  const w = window.innerWidth, h = window.innerHeight;
  const field: AuroraField = {
    w, h, ox: Math.min(w, Math.max(0, originX)), toDark: nextTheme === "dark",
    phases: [Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2],
  };
  const root = document.documentElement;
  root.setAttribute("data-forma-aurora", field.toDark ? "night" : "dawn");
  startSky({ ...field, born: performance.now() });
  commit();

  let done = false;
  const cleanup = (replaced = false) => {
    if (done) return;
    done = true;
    window.clearTimeout(runningTimer);
    runningTimer = 0;
    if (!replaced) {
      root.removeAttribute("data-forma-aurora");
      window.dispatchEvent(new CustomEvent(AURORA_SETTLE_EVENT));
    }
    if (runningCleanup === cleanup) runningCleanup = null;
  };
  runningCleanup = cleanup;
  runningTimer = window.setTimeout(cleanup, AURORA_MS + 16);
  return true;
}
