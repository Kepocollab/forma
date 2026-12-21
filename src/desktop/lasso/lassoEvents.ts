/**
 * Typed window CustomEvent bus and cross-platform shortcut matcher for "Tracé" (Ink Lasso).
 * Shortcut is strictly Cmd+Shift+L (macOS) / Ctrl+Shift+L (Windows/Linux) — NEVER Option+Space.
 */
import { isApplePlatform } from "@/utils/platformShortcut";
import type { LassoTriggerSource } from "./lassoTypes";

export const LASSO_EVENT_ARM = "forma:lasso-arm";
export const LASSO_EVENT_DISARM = "forma:lasso-disarm";
export const LASSO_EVENT_ARMED_CHANGE = "forma:lasso-armed-change";

export interface LassoArmOptions {
  readonly cross?: boolean;
  readonly entryId?: string;
}

export interface LassoArmDetail extends LassoArmOptions {
  readonly source: LassoTriggerSource;
}

export interface LassoDisarmDetail {
  readonly reason?: string;
}

export interface LassoArmedChangeDetail {
  readonly armed: boolean;
  readonly source?: LassoTriggerSource;
  readonly cross?: boolean;
}

export interface LassoEventHandlers {
  readonly onArm?: (detail: LassoArmDetail) => void;
  readonly onDisarm?: (detail: LassoDisarmDetail) => void;
  readonly onArmedChange?: (detail: LassoArmedChangeDetail) => void;
}

const MAC_PLATFORM_RE = /mac|iphone|ipad|ipod/i;
const NON_MAC_PLATFORM_RE = /win|linux|x11|cros|android/i;

/**
 * Matches Cmd+Shift+L on macOS and Ctrl+Shift+L on Windows/Linux.
 * Explicitly rejects Alt/Option combinations (including Option+Space) and Space keys.
 */
export function isLassoShortcut(e: KeyboardEvent, platform?: string): boolean {
  if (e.altKey || !e.shiftKey) return false;
  const key = typeof e.key === "string" ? e.key.toLowerCase() : "";
  const isL = key === "l" || e.code === "KeyL";
  if (!isL) return false;

  if (typeof platform === "string") {
    if (NON_MAC_PLATFORM_RE.test(platform)) return e.ctrlKey && !e.metaKey;
    if (MAC_PLATFORM_RE.test(platform)) return e.metaKey && !e.ctrlKey;
    return e.metaKey !== e.ctrlKey;
  }
  if (typeof navigator === "undefined") return e.metaKey !== e.ctrlKey;
  return isApplePlatform() ? (e.metaKey && !e.ctrlKey) : (e.ctrlKey && !e.metaKey);
}

/** Returns true when keyboard focus currently sits inside an editable form field or contenteditable region. */
export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  const tag = target.tagName.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target instanceof HTMLElement && target.isContentEditable;
}

/** Requests arming "Tracé" capture mode from any web or native entry point. */
export function armLasso(source: LassoTriggerSource, opts?: LassoArmOptions): void {
  if (typeof window === "undefined") return;
  const detail: LassoArmDetail = {
    source,
    ...(opts?.cross !== undefined ? { cross: opts.cross } : {}),
    ...(opts?.entryId ? { entryId: opts.entryId } : {}),
  };
  window.dispatchEvent(new CustomEvent<LassoArmDetail>(LASSO_EVENT_ARM, { detail }));
}

/** Requests disarming "Tracé" capture mode (Esc, blur, hide, cancel, or capture completion). */
export function disarmLasso(reason?: string): void {
  if (typeof window === "undefined") return;
  const detail: LassoDisarmDetail = reason ? { reason } : {};
  window.dispatchEvent(new CustomEvent<LassoDisarmDetail>(LASSO_EVENT_DISARM, { detail }));
}

/** Broadcasts the live armed state so hit regions, dock chrome, and native input stay synchronized. */
export function emitLassoArmedChange(
  armed: boolean,
  detail?: { readonly source?: LassoTriggerSource; readonly cross?: boolean },
): void {
  if (typeof window === "undefined") return;
  const payload: LassoArmedChangeDetail = {
    armed,
    ...(detail?.source ? { source: detail.source } : {}),
    ...(detail?.cross !== undefined ? { cross: detail.cross } : {}),
  };
  window.dispatchEvent(new CustomEvent<LassoArmedChangeDetail>(LASSO_EVENT_ARMED_CHANGE, { detail: payload }));
}

/** Subscribes to the typed Lasso window bus and returns a single cleanup function. */
export function subscribeLassoEvents(handlers: LassoEventHandlers): () => void {
  if (typeof window === "undefined") return () => undefined;

  const cleanups: Array<() => void> = [];
  if (handlers.onArm) {
    const fn = (ev: Event) => {
      const detail = (ev as CustomEvent<LassoArmDetail>).detail;
      if (detail && typeof detail.source === "string") handlers.onArm?.(detail);
    };
    window.addEventListener(LASSO_EVENT_ARM, fn);
    cleanups.push(() => window.removeEventListener(LASSO_EVENT_ARM, fn));
  }
  if (handlers.onDisarm) {
    const fn = (ev: Event) => {
      const detail = (ev as CustomEvent<LassoDisarmDetail>).detail ?? {};
      handlers.onDisarm?.(detail);
    };
    window.addEventListener(LASSO_EVENT_DISARM, fn);
    cleanups.push(() => window.removeEventListener(LASSO_EVENT_DISARM, fn));
  }
  if (handlers.onArmedChange) {
    const fn = (ev: Event) => {
      const detail = (ev as CustomEvent<LassoArmedChangeDetail>).detail;
      if (detail && typeof detail.armed === "boolean") handlers.onArmedChange?.(detail);
    };
    window.addEventListener(LASSO_EVENT_ARMED_CHANGE, fn);
    cleanups.push(() => window.removeEventListener(LASSO_EVENT_ARMED_CHANGE, fn));
  }
  return () => {
    for (const stop of cleanups) stop();
  };
}
