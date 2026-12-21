import { useEffect, useLayoutEffect, useRef, useState, type JSX } from "react";
import { createPortal } from "react-dom";
import { Lasso, Minus, Plus } from "lucide-react";
import { armLasso } from "@/desktop/lasso/lassoEvents";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { detectWebTaskbarBottom, isNativeOverlay } from "./traitBounds";
import { getTraitOutfit, subscribeTraitOutfit } from "./accessories/traitOutfitStore";
import "@/styles/avatarSize.css";

export const AVATAR_MENU_EXIT_MS = 180;

interface Props {
  /** Whether the pill is open; stays mounted briefly when false for its GPU exit. */
  open?: boolean;
  /** The avatar's moving centre (its `.trait-body`): the pill sits beside it. */
  body: HTMLElement;
  /** The avatar's width at its biggest size: the pill keeps clear of it. */
  reach: number;
  canGrow: boolean;
  canShrink: boolean;
  onGrow: () => void;
  onShrink: () => void;
  onClose: () => void;
}

const MENU_W = 286;
const MENU_H = 48;
const SIDE_HYST = 28;
export const HANDLE_CLEAR = 74;
type MenuSide = "right" | "left" | "above" | "below";

export function clampAvatarMenuY(
  rawY: number,
  x: number,
  menuW: number,
  menuH: number,
  vw: number,
  vh: number,
  maxY: number,
  native: boolean,
): number {
  const capY = native && x + menuW > vw - HANDLE_CLEAR && vh > HANDLE_CLEAR + menuH + 8
    ? Math.min(maxY, Math.max(8, vh - HANDLE_CLEAR - menuH))
    : maxY;
  return Math.min(Math.max(8, rawY), capY);
}

/** Right-click on the avatar: a small pill to make it bigger or smaller. Stays open for several taps. */
export function AvatarSizeMenu({ open = true, body, reach, canGrow, canShrink, onGrow, onShrink, onClose }: Props): JSX.Element {
  const fr = typeof document !== "undefined" ? !document.documentElement.lang.startsWith("en") : true;
  const roving = useRovingHighlight(".av-size-btn:not(:disabled)");
  const { containerRef: box, clear: clearRoving } = roving;
  const anchor = useRef<HTMLDivElement>(null);
  const [tap, setTap] = useState<{ which: "grow" | "shrink" | "lasso"; n: number } | null>(null);
  const done = useRef(onClose);
  done.current = onClose;
  const closing = !open;
  // Beside the avatar, past the room its biggest size takes; the side is picked once per opening.
  const gap = reach / 2 + 12;

  useEffect(() => {
    if (!open) { clearRoving(); return; }
    box.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    const slot = body.closest<HTMLElement>(".trait-slot");
    const dismiss = () => done.current();
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
        return;
      }
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && box.current) {
        const items = [...box.current.querySelectorAll<HTMLButtonElement>(".av-size-btn:not(:disabled)")];
        if (items.length < 2) return;
        const idx = items.indexOf(document.activeElement as HTMLButtonElement);
        const dir = e.key === "ArrowRight" ? 1 : -1;
        const next = items[(idx + dir + items.length) % items.length];
        e.preventDefault();
        next?.focus({ preventScroll: true });
      }
    };
    // Grabbing the avatar itself keeps the pill: it follows the drag.
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !slot?.contains(t)) dismiss();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("blur", dismiss);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("blur", dismiss);
    };
  }, [open, body, clearRoving]);

  useLayoutEffect(() => {
    if (!open) return;
    const slot = body.closest<HTMLElement>(".trait-slot");
    let raf = 0;
    let lastX = -1e9;
    let lastY = -1e9;
    let side: MenuSide | null = null;
    const place = () => {
      raf = 0;
      const outfit = getTraitOutfit();
      const menuW = box.current?.offsetWidth || MENU_W;
      const menuH = box.current?.offsetHeight || MENU_H;
      const gapRight = outfit.hand ? Math.ceil(gap + reach * 0.42) : gap;
      const gapTop = outfit.head ? Math.ceil(gap + reach * 0.36) : gap;
      const vw = window.innerWidth, vh = window.innerHeight;
      const native = isNativeOverlay();
      const maxX = Math.max(8, vw - menuW - 8);
      const bottomLimit = vh - 8 - detectWebTaskbarBottom();
      const maxY = Math.max(8, bottomLimit - menuH);
      const c = body.getBoundingClientRect();
      const fitsRight = (pad: number) => c.left + gapRight + menuW <= vw - 8 - pad;
      const fitsLeft = (pad: number) => c.left - gap - menuW >= 8 + pad;
      const centeredX = Math.min(Math.max(8, c.left - menuW / 2), maxX);
      const belowLimit = native && centeredX + menuW > vw - HANDLE_CLEAR ? Math.min(bottomLimit, vh - HANDLE_CLEAR) : bottomLimit;
      let next: MenuSide;
      if (vw <= 420 || (!fitsRight(0) && !fitsLeft(0))) {
        if (c.top - gapTop - menuH >= 8) next = "above";
        else if (c.top + gap + menuH <= belowLimit) next = "below";
        else next = c.top - 8 >= belowLimit - c.top ? "above" : "below";
      } else if (side === "left") next = fitsRight(SIDE_HYST) ? "right" : fitsLeft(0) ? "left" : "right";
      else next = fitsRight(0) ? "right" : "left";
      if (next !== side) {
        side = next;
        if (box.current) {
          box.current.style.transformOrigin = next === "right" ? `-${gapRight}px 50%`
            : next === "left" ? `${menuW + gap}px 50%`
            : next === "above" ? `50% ${menuH + gapTop}px` : `50% -${gap}px`;
        }
      }
      const rawX = next === "right" ? c.left + gapRight : next === "left" ? c.left - gap - menuW : c.left - menuW / 2;
      const rawY = next === "above" ? c.top - gapTop - menuH : next === "below" ? c.top + gap : c.top - menuH / 2;
      const x = Math.min(Math.max(8, rawX), maxX);
      const y = clampAvatarMenuY(rawY, x, menuW, menuH, vw, vh, maxY, native);
      if (anchor.current && (Math.abs(x - lastX) > 0.1 || Math.abs(y - lastY) > 0.1)) {
        anchor.current.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        lastX = x;
        lastY = y;
      }
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(place); };

    let dragging = false;
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      window.removeEventListener("pointermove", schedule);
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("pointercancel", endDrag);
    };
    const startDrag = (e: PointerEvent) => {
      if (dragging || !e.isPrimary || e.button !== 0) return;
      dragging = true;
      window.addEventListener("pointermove", schedule, { passive: true });
      window.addEventListener("pointerup", endDrag);
      window.addEventListener("pointercancel", endDrag);
    };

    place();
    window.addEventListener("resize", schedule, { passive: true });
    window.addEventListener("scroll", schedule, { passive: true, capture: true });
    window.visualViewport?.addEventListener("resize", schedule, { passive: true });
    window.visualViewport?.addEventListener("scroll", schedule, { passive: true });
    slot?.addEventListener("pointerdown", startDrag, { passive: true });
    const mo = typeof MutationObserver === "function" ? new MutationObserver(schedule) : null;
    mo?.observe(body, { attributes: true, attributeFilter: ["style"] });
    const offOutfit = subscribeTraitOutfit(schedule);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    if (ro) {
      ro.observe(body);
      if (box.current) ro.observe(box.current);
      if (slot) ro.observe(slot);
      ro.observe(document.documentElement);
    }
    return () => {
      if (raf) cancelAnimationFrame(raf);
      endDrag();
      mo?.disconnect();
      offOutfit();
      ro?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
      slot?.removeEventListener("pointerdown", startDrag);
    };
  }, [open, body, gap, reach]);

  const press = (which: "grow" | "shrink" | "lasso", run: () => void) => { setTap((t) => ({ which, n: (t?.n ?? 0) + 1 })); run(); };

  return createPortal(
    <div ref={anchor} className="av-size-anchor">
    <div ref={box} role="menu" aria-label={fr ? "Taille de TRAIT" : "TRAIT size"} data-testid="avatar-size-menu"
      style={{ maxWidth: "calc(100vw - 16px)" }}
      className="av-size forma-roving-host max-w-[calc(100vw-16px)] flex-nowrap" data-closing={closing ? "true" : undefined} data-leaving={closing ? "" : undefined}
      onPointerMove={roving.onPointerMove} onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}
      // React events bubble out of a portal: keep these taps away from the avatar's own button.
      onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      <RovingPill style={roving.pillStyle} />
      <button type="button" role="menuitem" className="av-size-btn max-[420px]:px-2! max-[420px]:gap-1.5! max-[420px]:text-[12.5px]!" disabled={!canShrink} data-testid="avatar-shrink"
        onClick={() => press("shrink", onShrink)}>
        <span className="av-size-ic" key={tap?.which === "shrink" ? tap.n : 0} data-tap={tap?.which === "shrink" ? "" : undefined}><Minus size={15} strokeWidth={2.4} aria-hidden /></span>
        {fr ? "Réduire" : "Smaller"}
      </button>
      <span className="av-size-sep" aria-hidden />
      <button type="button" role="menuitem" className="av-size-btn max-[420px]:px-2! max-[420px]:gap-1.5! max-[420px]:text-[12.5px]!" disabled={!canGrow} data-testid="avatar-grow"
        onClick={() => press("grow", onGrow)}>
        <span className="av-size-ic" key={tap?.which === "grow" ? tap.n : 0} data-tap={tap?.which === "grow" ? "" : undefined}><Plus size={15} strokeWidth={2.4} aria-hidden /></span>
        {fr ? "Grossir" : "Bigger"}
      </button>
      <span className="av-size-sep" aria-hidden />
      <button type="button" role="menuitem" className="av-size-btn max-[420px]:px-2! max-[420px]:gap-1.5! max-[420px]:text-[12.5px]!" data-testid="avatar-lasso"
        onClick={() => press("lasso", () => { onClose(); armLasso("trait-menu"); })}>
        <span className="av-size-ic" key={tap?.which === "lasso" ? tap.n : 0} data-tap={tap?.which === "lasso" ? "" : undefined}><Lasso size={14} strokeWidth={2.1} aria-hidden /></span>
        {fr ? "Tracé" : "Trace"}
      </button>
    </div>
    </div>,
    document.body,
  );
}
