/**
 * Main-window paint handshake for the smooth "Masquer" return. While the overlay's snapshot cover
 * hides the app, the shell shows the main window underneath and dispatches `forma-resume`. This
 * listener applies the overlay theme before paint, forces a layout pass, waits two compositor
 * frames (with a short timeout for throttled windows) and acks `main_painted` so the overlay can
 * fade its cover away onto the live, already-painted app. No-op outside Tauri.
 */
import { isNativeShell, notifyMainPainted } from "./tauriBridge";

interface ResumeDetail {
  seq?: unknown;
  theme?: unknown;
  lang?: unknown;
}

let installed = false;
let uninstall: (() => void) | null = null;
let ackedSeq = 0;

function nextMainPaint(timeoutMs = 140): Promise<void> {
  if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    window.requestAnimationFrame(() => window.requestAnimationFrame(finish));
  });
}

/** Applies the overlay theme (or the shared saved theme) to the main document before its paint. */
export function applyMainTheme(theme: unknown): "light" | "dark" | null {
  if (typeof document === "undefined") return null;
  let next: "light" | "dark" | null = theme === "light" || theme === "dark" ? theme : null;
  if (!next) {
    try {
      const saved = window.localStorage.getItem("forma-theme");
      if (saved === "light" || saved === "dark") next = saved;
    } catch {
      /* Storage unavailable: keep the current theme. */
    }
  }
  if (!next) return null;
  const root = document.documentElement;
  root.dataset.theme = next;
  root.classList.toggle("dark", next === "dark");
  try {
    window.localStorage.setItem("forma-theme", next);
  } catch {
    /* Storage unavailable: DOM theme still updated. */
  }
  return next;
}

function parseSeq(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;
}

/** Installs the resume listener on the main window; idempotent, returns a cleanup function. */
export function installMainResumeHandshake(): () => void {
  if (typeof window === "undefined") return () => undefined;
  if (installed && uninstall) return uninstall;
  installed = true;
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<ResumeDetail | undefined>).detail;
    applyMainTheme(detail?.theme);
    // Resolve styles/layout now so the two frames below paint the synchronized theme.
    if (typeof document !== "undefined") void document.documentElement.offsetWidth;
    const seq = parseSeq(detail?.seq);
    if (!seq || !isNativeShell() || seq <= ackedSeq) return;
    void nextMainPaint().then(() => {
      if (seq <= ackedSeq) return;
      ackedSeq = seq;
      void notifyMainPainted(seq);
    });
  };
  window.addEventListener("forma-resume", listener);
  uninstall = () => {
    window.removeEventListener("forma-resume", listener);
    installed = false;
    uninstall = null;
  };
  return uninstall;
}
