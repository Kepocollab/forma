/**
 * Focus gating and handoff origin helpers for the native overlay shell.
 * Keeps `focus_overlay` IPC quiet unless the overlay is open, unfocused, idle (not dragging),
 * and the user clicked an editable or interactive surface (throttled >=150 ms).
 */
import { readZoom } from "@/components/companion/trait/avatarZoom";
import { computeTraitSafeMargins } from "@/components/companion/trait/traitBounds";
import type { CoverRect } from "../fx/coverShot";
import { nativeRevealPoint } from "../fx/burnDirector";
import { LASSO_HIT_SELECTORS } from "./nativeHitSelectors";
import { focusOverlay, type NativeLaunchPayload } from "./tauriBridge";

export type OverlayPhase = "cover" | "revealing" | "open" | "returning";

export const FOCUS_THROTTLE_MS = 150;

const INTERACTIVE_TARGET_SELECTOR = [
  "input", "textarea", "select", "[contenteditable='']", "[contenteditable='true']",
  "[role='textbox']", "button", "a[href]", "[role='button']", "[role='menuitem']",
  "[role='option']", "[tabindex]:not([tabindex='-1'])", ".rp-dock", ".rp-card", ".rp-pin",
  ".wd-desktop-chat-slot", ".wd-sp-surface", ".ns-handle", ".ns-pop", ".wd-win", ".ft-win",
  ".outil-frame", ".outil-vignette", ".outil-status-card", ".outil-status-wrap",
  ".nb-board-box", ".nb-torn-sheet", ".oui-sheet", ".rich-draw-card", ".mn-pop", ".av-size",
  ".dg-skeleton", ".sf-modal-panel", ".fs-popup", ".outil-ctx-menu", ".outil-dp",
  ".ep-add-pop", ".wd-menu", ".forma-toast", ".fc-attach-menu-list", ".fcb-surface",
  ...LASSO_HIT_SELECTORS,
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
  let focusSeq = 0;
  const tryFocus = (interactive: boolean): Promise<boolean> | null => {
    const now = performance.now();
    const ok = shouldFocusOverlay({
      phase: phaseRef.current,
      hasFocus: typeof document !== "undefined" ? document.hasFocus() : false,
      dragging: isOverlayDragging(),
      interactive,
      now,
      lastFocusAt,
    });
    if (!ok) return null;
    lastFocusAt = now;
    const seq = (focusSeq += 1);
    return Promise.resolve(invokeFocus()).then(() => seq === focusSeq, () => false);
  };
  return {
    requestForPointer: (target) => {
      const pending = tryFocus(isInteractiveFocusTarget(target));
      if (!pending) return false;
      const focusEl = resolveRefocusTarget(target);
      if (focusEl) {
        const initialActive = typeof document !== "undefined" ? document.activeElement : null;
        const seqAtStart = focusSeq;
        const applyFocus = (): void => {
          if (seqAtStart !== focusSeq || !focusEl.isConnected || focusEl.closest(BLOCKED_FOCUS_ANCESTOR)) return;
          const active = typeof document !== "undefined" ? document.activeElement : null;
          const otherEditableFocused = Boolean(
            active && active !== focusEl && active !== initialActive && active !== document.body
            && active instanceof HTMLElement && active.matches(EDITABLE_FOCUS_SELECTOR),
          );
          if (!otherEditableFocused) focusEl.focus({ preventScroll: true });
        };
        void pending.then((latest) => {
          if (!latest) return;
          applyFocus();
          if (typeof document !== "undefined" && document.activeElement !== focusEl && typeof window !== "undefined") {
            window.setTimeout(applyFocus, 24);
          }
        });
      }
      return true;
    },
    requestForLaunch: () => tryFocus(true) !== null,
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
  const baseRadius = viewW <= 639 ? 26 : 30;
  const m = computeTraitSafeMargins(baseRadius * readZoom(), undefined, 0);
  const fitX = viewW > m.left + m.right;
  const fitY = viewH > m.top + m.bottom;
  return {
    x: fitX ? clampIn(Math.round(rect.x + tx), m.left, viewW - m.right) : Math.round(viewW / 2),
    y: fitY ? clampIn(Math.round(rect.y + ty), m.top, viewH - m.bottom) : Math.round(viewH / 2),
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
