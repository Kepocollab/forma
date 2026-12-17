import { AURORA_MS, curtainKeyframes, setActiveSky, startSky, type AuroraField, type ClipOptions } from "./auroraCurve";
import { drawAuroraRibbons } from "./auroraRibbons";

interface Running {
  vt: ViewTransition;
  cleanup: () => void;
}

let running: Running | null = null;

const RIBBON_DPR_CAP = 1.25;
const COLUMN_PX = 3;
/** Hide the old-theme layers this long before the end, once the curtain covers every column. */
const SETTLE_LEAD_MS = 90;
export const AURORA_START_EVENT = "forma:aurora";
export const AURORA_SETTLE_EVENT = "forma:aurora-settle";

/** Live layers that keep animating during the switch instead of freezing in the old snapshot. */
const FIELD_SELECTOR = ".fs-home > .fm-bg-field";

export function supportsAurora(): boolean {
  return typeof document !== "undefined" && typeof document.startViewTransition === "function";
}

function boxOf(selector: string): ClipOptions | null {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { dx: r.left, dy: r.top };
}

function clipLayer(field: AuroraField, pseudo: string, o: ClipOptions): Animation {
  return document.documentElement.animate(curtainKeyframes(field, o), {
    duration: AURORA_MS, easing: "linear", fill: "forwards", pseudoElement: pseudo,
  });
}

/**
 * Aurora theme switch: the new theme is revealed live (View Transition, new
 * snapshot clipped by a draped curtain path) while an unclipped ribbon canvas
 * rides the hem. The light card wall, the RGB lattice and the companion are
 * their own live layers (see aurora.css), so they never freeze mid-switch.
 * Returns false when the browser cannot run it, so the caller can fall back.
 */
export function runAuroraWave(nextTheme: "dark" | "light", originX: number, commit: () => void): boolean {
  if (!supportsAurora()) return false;
  if (running) { running.vt.skipTransition(); running.cleanup(); }

  const w = window.innerWidth, h = window.innerHeight;
  const field: AuroraField = {
    w, h, ox: Math.min(w, Math.max(0, originX)), toDark: nextTheme === "dark",
    phases: [Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2],
  };
  const root = document.documentElement;
  const dpr = Math.min(RIBBON_DPR_CAP, window.devicePixelRatio || 1);
  const canvas = document.createElement("canvas");
  canvas.className = "forma-aurora-ribbons";
  canvas.setAttribute("aria-hidden", "true");
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const ctx = canvas.getContext("2d");
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  const depths = new Float32Array(Math.ceil(w / COLUMN_PX) + 1);

  let raf = 0;
  let done = false;
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    window.dispatchEvent(new CustomEvent(AURORA_SETTLE_EVENT));
  };

  const popups = Array.from(document.querySelectorAll<HTMLElement>(".fs-popup"));
  for (const p of popups) p.setAttribute("data-aurora-hidden", "");
  root.setAttribute("data-forma-aurora", field.toDark ? "night" : "dawn");
  const vt = document.startViewTransition(() => {
    document.body.appendChild(canvas);
    startSky({ ...field, born: performance.now() });
    window.dispatchEvent(new CustomEvent(AURORA_START_EVENT));
    commit();
  });

  const cleanup = () => {
    if (done) return;
    done = true;
    window.cancelAnimationFrame(raf);
    canvas.remove();
    root.removeAttribute("data-forma-aurora");
    for (const p of popups) p.removeAttribute("data-aurora-hidden");
    settle();
    if (running?.vt === vt) running = null;
  };
  running = { vt, cleanup };

  vt.ready.then(() => {
    if (done) return;
    const anim = clipLayer(field, "::view-transition-new(root)", {});
    const fieldBox = boxOf(FIELD_SELECTOR);
    if (fieldBox) clipLayer(field, "::view-transition-new(forma-vt-field)", { ...fieldBox, invert: field.toDark });
    clipLayer(field, field.toDark ? "::view-transition-new(forma-vt-sky)" : "::view-transition-old(forma-vt-sky)", { invert: !field.toDark });
    setActiveSky({ ...field, born: performance.now() });
    const tick = () => {
      if (done) return;
      const t = Number(anim.currentTime ?? 0);
      if (ctx) drawAuroraRibbons(ctx, field, t, depths);
      if (t >= AURORA_MS - SETTLE_LEAD_MS) settle();
      if (t < AURORA_MS) raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
  }, cleanup);
  vt.finished.then(cleanup, cleanup);
  return true;
}
