import { flushSync } from "react-dom";
import { AURORA_START_EVENT, runAuroraWave } from "./aurora/auroraWave";

interface ClickPoint {
  x: number;
  y: number;
  at: number;
}

let lastClick: ClickPoint | null = null;
let listenerReady = false;

function ensurePointerTracker(): void {
  if (listenerReady || typeof window === "undefined") return;
  listenerReady = true;
  window.addEventListener("pointerdown", (e) => {
    if (e.isPrimary) lastClick = { x: e.clientX, y: e.clientY, at: performance.now() };
  }, { capture: true, passive: true });
}

if (typeof window !== "undefined") ensurePointerTracker();

function resolveOrigin(): { x: number; y: number } {
  if (lastClick && performance.now() - lastClick.at <= 900) {
    return { x: lastClick.x, y: lastClick.y };
  }
  const el = document.querySelector<HTMLElement>('[data-testid="toggle-theme"], [data-testid="space-settings"]');
  if (el) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  return { x: window.innerWidth - 36, y: 28 };
}

function applyDomTheme(next: "dark" | "light"): void {
  document.documentElement.dataset.theme = next;
  document.documentElement.classList.toggle("dark", next === "dark");
  try { localStorage.setItem("forma-theme", next); } catch { /* ignore */ }
}

interface ActiveWave {
  el: HTMLDivElement;
  anim: Animation;
  swapTimer: number;
  done: boolean;
}

let activeWave: ActiveWave | null = null;
let desktopFadeTimer = 0;

function cleanupWave(wave: ActiveWave | null): void {
  if (!wave || wave.done) return;
  wave.done = true;
  window.clearTimeout(wave.swapTimer);
  wave.anim.cancel();
  wave.el.remove();
  if (activeWave === wave) activeWave = null;
}

/**
 * Aurora curtain (View Transitions) where supported; otherwise falls back to a
 * pure GPU-composited circular ink wave (`transform: scale()` + `opacity` only).
 * Avoids Chromium's 100-150ms Retina `startViewTransition` + software `clip-path`
 * stall so Dark <-> Light sweeps at a locked 60/120fps with zero halfway slowdown.
 */
export function runThemeWave(nextTheme: "dark" | "light", applyReactState: () => void): void {
  if (typeof document === "undefined" || typeof window === "undefined") { applyReactState(); return; }
  ensurePointerTracker();
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

  if (reduce) {
    cleanupWave(activeWave);
    window.clearTimeout(desktopFadeTimer);
    document.documentElement.removeAttribute("data-desktop-theme-fade");
    applyDomTheme(nextTheme);
    applyReactState();
    return;
  }

  // On Windows Desktop Mode, skip the circular ink wave and run a silky synchronized fade with the WebGL wallpaper.
  if (document.documentElement.getAttribute("data-forma-desktop") === "on") {
    cleanupWave(activeWave);
    window.clearTimeout(desktopFadeTimer);
    document.documentElement.setAttribute("data-desktop-theme-fade", "on");
    applyDomTheme(nextTheme);
    applyReactState();
    desktopFadeTimer = window.setTimeout(() => {
      document.documentElement.removeAttribute("data-desktop-theme-fade");
    }, 540);
    return;
  }

  cleanupWave(activeWave);

  const { x, y } = resolveOrigin();
  const auroraStarted = runAuroraWave(nextTheme, x, () => {
    applyDomTheme(nextTheme);
    flushSync(() => {
      window.dispatchEvent(new CustomEvent(AURORA_START_EVENT));
      applyReactState();
      window.dispatchEvent(new CustomEvent("forma:theme-sync", { detail: nextTheme }));
    });
  });
  if (auroraStarted) return;

  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) * 1.38;
  const baseSize = 200;
  const endScale = (radius * 2) / baseSize;
  const ink = nextTheme === "dark" ? "#12110F" : "#FAF7F2";
  const edge = nextTheme === "dark" ? "rgba(18, 17, 15, 0.86)" : "rgba(250, 247, 242, 0.88)";
  const mist = nextTheme === "dark" ? "rgba(18, 17, 15, 0)" : "rgba(250, 247, 242, 0)";

  const el = document.createElement("div");
  el.className = "forma-theme-veil";
  el.setAttribute("aria-hidden", "true");
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.width = `${baseSize}px`;
  el.style.height = `${baseSize}px`;
  el.style.background = `radial-gradient(circle, ${ink} 0%, ${ink} 72%, ${edge} 86%, ${mist} 100%)`;
  document.body.appendChild(el);
  if (typeof el.animate !== "function") {
    el.remove();
    applyDomTheme(nextTheme);
    flushSync(() => {
      applyReactState();
      window.dispatchEvent(new CustomEvent("forma:theme-sync", { detail: nextTheme }));
    });
    return;
  }

  const anim = el.animate(
    [
      { transform: "translate3d(-50%, -50%, 0) scale(0.08)", opacity: 0, offset: 0, easing: "cubic-bezier(0.25, 0.1, 0.25, 1)" },
      { transform: "translate3d(-50%, -50%, 0) scale(0.28)", opacity: 0.98, offset: 0.14, easing: "cubic-bezier(0.25, 0.08, 0.22, 1)" },
      { transform: `translate3d(-50%, -50%, 0) scale(${endScale.toFixed(2)})`, opacity: 1, offset: 0.62, easing: "cubic-bezier(0.33, 0, 0.2, 1)" },
      { transform: `translate3d(-50%, -50%, 0) scale(${(endScale * 1.06).toFixed(2)})`, opacity: 0, offset: 1 },
    ],
    { duration: 420, fill: "forwards" },
  );

  const wave: ActiveWave = { el, anim, swapTimer: 0, done: false };
  activeWave = wave;

  wave.swapTimer = window.setTimeout(() => {
    if (wave.done) return;
    applyDomTheme(nextTheme);
    flushSync(() => {
      applyReactState();
      window.dispatchEvent(new CustomEvent("forma:theme-sync", { detail: nextTheme }));
    });
  }, 245);

  anim.finished.catch(() => undefined).finally(() => {
    const wasCurrent = activeWave === wave;
    cleanupWave(wave);
    if (wasCurrent && nextTheme === "dark") {
      window.dispatchEvent(new CustomEvent("forma:rgb-pulse"));
    }
  });
}
