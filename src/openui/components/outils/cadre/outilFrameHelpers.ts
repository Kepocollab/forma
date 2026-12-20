/* Pure helpers, sizing budget, zoom floor, and clipboard mirror shared by OutilFrame. */
import { clamp } from "./outilKit";

export type OutilInk = "amber" | "prussian" | "terra" | "forest" | "verm";
export interface OutilBudgetBox { readonly maxWidth: number; readonly maxHeight: number; }
export interface OutilMeasuredBox { readonly nw: number; readonly nh: number; readonly fitScale: number; }

/** Minimum effective CSS zoom so 32px+ intrinsic controls always keep >= 24px physical hit targets. */
export const MIN_EFFECTIVE_ZOOM = 0.75;

export function createFrameResizeScheduler(measure: () => void): { readonly schedule: () => void; readonly cancel: () => void } {
  let rafId = 0;
  const cancel = () => {
    if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
    rafId = 0;
  };
  const schedule = () => {
    if (typeof requestAnimationFrame !== "function") { measure(); return; }
    cancel();
    rafId = requestAnimationFrame(() => { rafId = 0; measure(); });
  };
  return { schedule, cancel };
}

/** Computes viewport-safe screen budget (<= 580x540 at 1440px, <= 48%W / <= 72%H desktop, 0 overflow mobile). */
export function computeOutilBudgetBox(vw: number, vh: number, scale: number): OutilBudgetBox {
  const safeW = Math.max(240, vw), safeH = Math.max(320, vh);
  const baseW = safeW >= 768 ? Math.min(580, Math.floor(safeW * 0.48)) : Math.min(540, safeW - 16);
  const maxMobileH = safeW <= 639 ? Math.max(220, safeH - 140) : Math.floor(safeH * 0.86);
  const baseH = Math.min(540, Math.floor(safeH * 0.72), maxMobileH);
  return {
    maxWidth: Math.max(200, Math.min(safeW - 16, Math.round(baseW * Math.max(0.7, scale)))),
    maxHeight: Math.max(180, Math.min(maxMobileH, Math.round(baseH * Math.max(0.7, scale)))),
  };
}

/** Computes fitScale keeping effective zoom (scale * fitScale) >= MIN_EFFECTIVE_ZOOM (0.75). */
export function computeFitScale(sw: number, sh: number, nw: number, nh: number, scale: number): number {
  if (nw <= 0 || nh <= 0 || scale <= 0) return 1;
  const wFits = nw * scale <= sw + 1;
  const hFits = nh * scale <= sh + 1;
  if (wFits && hFits) return 1;
  const minFit = Math.min(1, MIN_EFFECTIVE_ZOOM / scale);
  return clamp(Math.min(wFits ? 1 : sw / (nw * scale), hFits ? 1 : sh / (nh * scale), 1), minFit, 1);
}

/** Returns final CSS zoom floored at MIN_EFFECTIVE_ZOOM so interactive targets stay >= 24px. */
export function computeEffectiveOutilZoom(scale: number, fitScale: number): number {
  return Math.max(MIN_EFFECTIVE_ZOOM, scale * fitScale);
}

/** Measures the tool's natural unscaled size and clamped fitScale without mutating style.zoom. */
export function measureOutilBox(
  frameEl: HTMLElement | null, stageEl: HTMLElement, objEl: HTMLElement,
  budgetBox: OutilBudgetBox, viewportW: number, scale: number,
): OutilMeasuredBox {
  const cs = typeof getComputedStyle === "function" ? getComputedStyle(stageEl) : null;
  const padX = cs ? (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) : 0;
  const padY = cs ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 0;
  const frameCs = frameEl && typeof getComputedStyle === "function" ? getComputedStyle(frameEl) : null;
  const cssMaxW = frameCs ? parseFloat(frameCs.maxWidth) : NaN;
  const cssMaxH = frameCs ? parseFloat(frameCs.maxHeight) : NaN;
  const effMaxW = Number.isFinite(cssMaxW) && cssMaxW > 0 ? Math.min(cssMaxW, viewportW - 16) : budgetBox.maxWidth;
  const parentW = frameEl?.parentElement?.clientWidth ?? 0;
  const sw = Math.max(120, (parentW >= 120 ? Math.min(parentW, effMaxW) : effMaxW) - padX);
  const effMaxH = Math.max(180, Number.isFinite(cssMaxH) && cssMaxH > 0 ? cssMaxH : budgetBox.maxHeight);
  const sh = Math.max(80, effMaxH - padY);
  const child = objEl.firstElementChild as HTMLElement | null;
  const nw = Math.max(objEl.offsetWidth, objEl.scrollWidth, child?.scrollWidth ?? 0);
  const nh = Math.max(objEl.offsetHeight, objEl.scrollHeight, child?.scrollHeight ?? 0);
  return { nw, nh, fitScale: computeFitScale(sw, sh, nw, nh, scale) };
}

/** Dispatches close request with title hint so multi-instance tools close only the requested one. */
export function dispatchOutilCloseEvent(toolId: string, title: string): boolean {
  if (typeof window === "undefined") return false;
  const ev = new CustomEvent("forma:outil-close", { detail: { toolId, title }, cancelable: true });
  window.dispatchEvent(ev);
  return ev.defaultPrevented;
}

/** Dispatches save event for the tool frame. */
export function dispatchOutilSaveEvent(toolId: string, title: string, ink: OutilInk, el: HTMLElement | null): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("forma:outil-save", { detail: { toolId, title, ink, el }, cancelable: true }));
  }
}

let clipboardMirror = "";
export const getClipboardMirror = (): string => clipboardMirror;

export async function readClipboardIfGranted(): Promise<string> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.readText && navigator.permissions?.query) {
    try {
      const status = await navigator.permissions.query({ name: "clipboard-read" as PermissionName });
      if (status.state === "granted") {
        const txt = await navigator.clipboard.readText();
        if (txt) return txt;
      }
    } catch { /* fallback to internal clipboard mirror */ }
  }
  return clipboardMirror;
}

export async function writeClipboardSafe(text: string): Promise<void> {
  clipboardMirror = text;
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); } catch { /* mirror already updated */ }
  }
}
