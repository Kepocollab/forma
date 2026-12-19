/**
 * Focus gating and handoff origin helpers for the native overlay shell.
 * Keeps `focus_overlay` IPC quiet unless the overlay is open, unfocused, idle (not dragging),
 * and the user clicked an editable or interactive surface (throttled >=150 ms).
 */
import type { CoverRect } from "../fx/coverShot";
import { nativeRevealPoint } from "../fx/burnDirector";
import { focusOverlay, type NativeLaunchPayload } from "./tauriBridge";

export type OverlayPhase = "cover" | "revealing" | "open" | "returning";

export const FOCUS_THROTTLE_MS = 150;

const INTERACTIVE_TARGET_SELECTOR = [
  "input", "textarea", "select", "[contenteditable='']", "[contenteditable='true']",
  "[role='textbox']", "button", "a[href]", "[role='button']", "[role='menuitem']",
  "[role='option']", "[tabindex]:not([tabindex='-1'])", ".rp-dock", ".rp-card", ".rp-pin",
  ".wd-desktop-chat-slot", ".wd-sp-surface", ".ns-handle", ".ns-pop", ".wd-win", ".ft-win",
  ".outil-frame", ".outil-vignette", ".nb-board-box", ".sf-modal-panel", ".fs-popup",
  ".outil-ctx-menu", ".outil-dp", ".ep-add-pop", ".wd-menu", ".forma-toast",
  ".fc-attach-menu-list", ".fcb-surface",
].join(", ");

const BLOCKED_FOCUS_ANCESTOR = "[data-dragging-companion], [inert], [data-closing='true']";
const EDITABLE_FOCUS_SELECTOR = "input, textarea, [contenteditable=''], [contenteditable='true']";

function resolveRefocusTarget(target: EventTarget | null): HTMLElement | null {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return null;
  if (target.matches(EDITABLE_FOCUS_SELECTOR)) return target;
  const dock = target.closest(".rp-dock");
  if (!dock || target.closest("button, a[href], [role='button']")) return null;
  const field = dock.querySelector<HTMLElement>("input, textarea");
  return field && !field.hasAttribute("disabled") ? field : null;
}

export interface FocusGateArgs {
  readonly phase: OverlayPhase;
  readonly hasFocus: boolean;
  readonly dragging: boolean;
  readonly interactive: boolean;
  readonly now: number;
  readonly lastFocusAt: number;
}

export function shouldFocusOverlay(args: FocusGateArgs): boolean {
  return (
    args.phase === "open" &&
    !args.hasFocus &&
    !args.dragging &&
    args.interactive &&
    args.now - args.lastFocusAt >= FOCUS_THROTTLE_MS
  );
}

export function isOverlayDragging(): boolean {
  return typeof document !== "undefined" && document.querySelector("[data-dragging-companion]") !== null;
}

export function isInteractiveFocusTarget(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  if (target.closest(BLOCKED_FOCUS_ANCESTOR)) return false;
  return Boolean(target.closest(INTERACTIVE_TARGET_SELECTOR));
}

export function createOverlayFocusController(
  phaseRef: { readonly current: OverlayPhase },
  invokeFocus: () => void | Promise<void> = focusOverlay,
): {
  requestForPointer(target: EventTarget | null): boolean;
  requestForLaunch(): boolean;
} {
  let lastFocusAt = -Infinity;
  const tryFocus = (interactive: boolean): boolean => {
    const now = performance.now();
    const ok = shouldFocusOverlay({
      phase: phaseRef.current,
      hasFocus: typeof document !== "undefined" ? document.hasFocus() : false,
      dragging: isOverlayDragging(),
      interactive,
      now,
      lastFocusAt,
    });
    if (!ok) return false;
    lastFocusAt = now;
    void invokeFocus();
    return true;
  };
  return {
    requestForPointer: (target) => {
      const ok = tryFocus(isInteractiveFocusTarget(target));
      if (!ok) return false;
      const focusEl = resolveRefocusTarget(target);
      if (focusEl && typeof window !== "undefined" && typeof window.setTimeout === "function") {
        window.setTimeout(() => {
          if (focusEl.isConnected && !focusEl.closest(BLOCKED_FOCUS_ANCESTOR)) {
            focusEl.focus({ preventScroll: true });
          }
        }, 40);
      }
      return true;
    },
    requestForLaunch: () => tryFocus(true),
  };
}

function clampIn(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

export function resolveHandoffTrait(
  rect: CoverRect,
  tx: number | undefined,
  ty: number | undefined,
  viewW: number,
  viewH: number,
): { x: number; y: number } | null {
  if (tx === undefined || ty === undefined) return null;
  return {
    x: clampIn(Math.round(rect.x + tx), 48, Math.max(48, viewW - 48)),
    y: clampIn(Math.round(rect.y + ty), 48, Math.max(48, viewH - 88)),
  };
}

export function resolveBurnOrigin(
  preparedRect: CoverRect | null,
  payload: NativeLaunchPayload,
): { x: number; y: number } {
  if (!preparedRect) return nativeRevealPoint();
  return {
    x: clampIn(
      payload.burnX !== undefined ? preparedRect.x + payload.burnX : preparedRect.x + preparedRect.w - 110,
      preparedRect.x + 28,
      preparedRect.x + preparedRect.w - 28,
    ),
    y: clampIn(
      payload.burnY !== undefined ? preparedRect.y + payload.burnY : preparedRect.y + 44,
      preparedRect.y + 24,
      preparedRect.y + preparedRect.h - 24,
    ),
  };
}
