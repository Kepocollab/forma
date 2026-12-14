import { flushSync } from "react-dom";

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

/** Circular clip-path View Transition wave radiating outward on theme switch. */
export function runThemeWave(nextTheme: "dark" | "light", applyReactState: () => void): void {
  if (typeof document === "undefined" || typeof window === "undefined") { applyReactState(); return; }
  ensurePointerTracker();
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const startVt = (document as Document & {
    startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
  }).startViewTransition;

  if (reduce || typeof startVt !== "function") {
    applyDomTheme(nextTheme);
    applyReactState();
    return;
  }

  const { x, y } = resolveOrigin();
  const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  document.documentElement.dataset.themeWave = "true";

  const vt = startVt.call(document, () => {
    applyDomTheme(nextTheme);
    flushSync(() => {
      applyReactState();
      window.dispatchEvent(new CustomEvent("forma:theme-sync", { detail: nextTheme }));
    });
  });

  vt.ready.then(() => {
    window.dispatchEvent(new CustomEvent("forma:rgb-pulse"));
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius.toFixed(1)}px at ${x}px ${y}px)`] },
      { duration: 560, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" },
    );
  }).catch(() => {});

  vt.finished.finally(() => {
    delete document.documentElement.dataset.themeWave;
  });
}
