/**
 * Main-window paint handshake for the smooth "Masquer" return. While the overlay's snapshot cover
 * hides the app, the shell shows the main window underneath and dispatches `forma-resume`. This
 * listener applies the overlay theme before paint, forces a layout pass, waits two compositor
 * frames (with a short timeout for throttled windows) and acks `main_painted` so the overlay can
 * fade its cover away onto the live, already-painted app. No-op outside Tauri.
 */
import { syncSavedCreationsFromStorage } from "@/storage/savedCreations";
import { isNativeShell, notifyMainHandoff, notifyMainPainted } from "./tauriBridge";

interface ResumeDetail {
  seq?: unknown;
  theme?: unknown;
  lang?: unknown;
}

let installed = false;
let uninstall: (() => void) | null = null;
let ackedSeq = 0;
let handoffTimer = 0;

/** Measures Home's live Trait center and hides it on main so the burn snapshot never freezes a duplicate. */
export function prepareMainCoverHandoff(): { traitX?: number; traitY?: number } {
  if (typeof document === "undefined") return {};
  const slot = document.querySelector<HTMLElement>('[data-testid="forma-companion-orb"]');
  let out: { traitX?: number; traitY?: number } = {};
  if (slot && !slot.closest("[data-intro], [data-waiting]")) {
    const sr = slot.getBoundingClientRect();
    const body = slot.querySelector<HTMLElement>(".trait-body");
    const br = body?.getBoundingClientRect();
    const target = body ?? slot;
    const op = typeof window.getComputedStyle === "function" ? Number.parseFloat(window.getComputedStyle(target).opacity) : 1;
    const valid = sr.width > 4 && sr.height > 4 && (!Number.isFinite(op) || op >= 0.2);
    if (valid) {
      const useBody = Boolean(br && (br.left !== 0 || br.top !== 0));
      const cx = useBody && br ? br.left + br.width / 2 : sr.left + sr.width / 2;
      const cy = useBody && br ? br.top + br.height / 2 : sr.top + sr.height / 2;
      if (cx > 0 && cy > 0 && cx < window.innerWidth && cy < window.innerHeight) {
        out = { traitX: Math.round(cx), traitY: Math.round(cy) };
      }
    }
  }
  if (out.traitX !== undefined && out.traitY !== undefined) {
    document.documentElement.dataset.formaCoverHandoff = "true";
    window.clearTimeout(handoffTimer);
    handoffTimer = window.setTimeout(clearMainCoverHandoff, 2600);
  }
  return out;
}

export function clearMainCoverHandoff(): void {
  if (typeof document === "undefined") return;
  window.clearTimeout(handoffTimer);
  handoffTimer = 0;
  delete document.documentElement.dataset.formaCoverHandoff;
}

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

export const THEME_SYNC_EVENT = "forma:theme-sync";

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
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem("forma-theme", next);
    } catch {
      /* Storage unavailable: DOM theme still updated. */
    }
    if (typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new CustomEvent(THEME_SYNC_EVENT, { detail: { theme: next } }));
    }
  }
  return next;
}

export const LANG_SYNC_EVENT = "forma:lang-sync";

/** Applies the overlay language (or shared saved language) to main and notifies React state. */
export function applyMainLang(lang: unknown): "fr" | "en" | null {
  if (typeof document === "undefined") return null;
  let next: "fr" | "en" | null = lang === "fr" || lang === "en" ? lang : null;
  if (!next && typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem("forma-language");
      if (saved === "fr" || saved === "en") next = saved;
    } catch {
      /* Storage unavailable: keep the current language. */
    }
  }
  if (!next) return null;
  document.documentElement.lang = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem("forma-language", next);
    } catch {
      /* Storage unavailable: DOM lang still updated. */
    }
    if (typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new CustomEvent(LANG_SYNC_EVENT, { detail: { lang: next } }));
    }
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
    clearMainCoverHandoff();
    syncSavedCreationsFromStorage();
    applyMainTheme(detail?.theme);
    applyMainLang(detail?.lang);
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
  const onPrepCover = (event: Event) => {
    const seq = parseSeq((event as CustomEvent<{ seq?: unknown } | undefined>).detail?.seq);
    const coords = prepareMainCoverHandoff();
    if (!seq || !isNativeShell()) return;
    let sent = false;
    const ack = () => {
      if (sent) return;
      sent = true;
      window.clearTimeout(guard);
      void notifyMainHandoff(seq, coords.traitX ?? null, coords.traitY ?? null);
    };
    const guard = window.setTimeout(ack, 70);
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(() => window.requestAnimationFrame(ack));
    else ack();
  };
  const onVisibility = () => {
    if (typeof document !== "undefined" && !document.hidden) {
      clearMainCoverHandoff();
      syncSavedCreationsFromStorage();
      applyMainTheme(null);
      applyMainLang(null);
    }
  };
  window.addEventListener("forma-resume", listener);
  window.addEventListener("forma-prep-cover", onPrepCover);
  const docEvents = typeof document !== "undefined" && typeof document.addEventListener === "function";
  if (docEvents) document.addEventListener("visibilitychange", onVisibility);
  uninstall = () => {
    window.removeEventListener("forma-resume", listener);
    window.removeEventListener("forma-prep-cover", onPrepCover);
    if (docEvents && typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", onVisibility);
    }
    clearMainCoverHandoff();
    installed = false;
    uninstall = null;
  };
  return uninstall;
}
