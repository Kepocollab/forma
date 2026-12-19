/* Custom sliding-highlight meal picker popover for WeeklyMenu (zero native <select>). */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { EASE, anim, clamp } from "../cadre";
import { DISHES, DISHES_EN, type DishKey, type MenuCellEntry } from "./maisonShoppingLogic";

export interface WeeklyMenuPopoverProps {
  readonly d: number;
  readonly m: 0 | 1;
  readonly left: number;
  readonly top: number;
  readonly activeCur: MenuCellEntry;
  readonly rootRef: React.RefObject<HTMLDivElement | null>;
  readonly fr: boolean;
  readonly onChoose: (d: number, m: 0 | 1, val: MenuCellEntry) => void;
  readonly onClose: (refocus: boolean) => void;
}

export function WeeklyMenuPopover({
  d, m, left, top, activeCur, rootRef, fr, onChoose, onClose,
}: WeeklyMenuPopoverProps) {
  const [hlBox, setHlBox] = useState({ top: 4, height: 30 });
  const popRef = useRef<HTMLDivElement | null>(null);
  const closingRef = useRef(false);

  const dismiss = useCallback((after: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    const popEl = popRef.current;
    if (!popEl) { after(); return; }
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || typeof popEl.animate !== "function") { after(); return; }
    popEl.style.pointerEvents = "none";
    const a = anim(popEl, [{ opacity: 1, clipPath: "inset(0 0 0% 0 round 12px)" }, { opacity: 0, clipPath: "inset(0 0 100% 0 round 12px)" }], { duration: 150, easing: EASE.settle });
    if (a) a.onfinish = () => after();
    else after();
  }, []);

  const moveHlTo = useCallback((btn: HTMLElement | null) => {
    if (!btn) return;
    setHlBox({ top: btn.offsetTop, height: btn.offsetHeight || 30 });
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!popRef.current?.contains(target) && !target?.closest('.mn-cell:not([aria-disabled="true"])')) dismiss(() => onClose(false));
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [onClose, dismiss]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault(); e.stopPropagation(); dismiss(() => onClose(true));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, dismiss]);

  useLayoutEffect(() => {
    const popEl = popRef.current;
    const rootEl = rootRef.current;
    if (!popEl || !rootEl) return;
    const clampedTop = clamp(top, 8, Math.max(8, rootEl.clientHeight - popEl.offsetHeight - 8));
    const clampedLeft = clamp(left, 8, Math.max(8, rootEl.clientWidth - popEl.offsetWidth - 8));
    popEl.style.transform = `translate(${clampedLeft}px, ${clampedTop}px)`;
    anim(popEl, [{ opacity: 0, clipPath: "inset(0 0 100% 0 round 12px)" }, { opacity: 1, clipPath: "inset(0 0 0% 0 round 12px)" }], { duration: 200, easing: EASE.settle });
    const first = popEl.querySelector<HTMLButtonElement>('[aria-selected="true"]') ?? popEl.querySelector<HTMLButtonElement>(".mn-opt");
    first?.focus();
    moveHlTo(first);
  }, [left, top, rootRef, moveHlTo]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const opts = Array.from(popRef.current?.querySelectorAll<HTMLButtonElement>(".mn-opt") ?? []);
    const idx = opts.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (opts.length === 0) return;
      const next = opts[(idx + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length] ?? null;
      next?.focus();
      moveHlTo(next);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      const next = (e.key === "Home" ? opts[0] : opts[opts.length - 1]) ?? null;
      next?.focus();
      moveHlTo(next);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      dismiss(() => onClose(true));
    }
  };

  return (
    <div ref={popRef} className="mn-pop" role="listbox" aria-label={fr ? "Choisir un plat" : "Choose a meal"} onKeyDown={onKeyDown}>
      <span className="mn-hl" aria-hidden="true" style={{ transform: `translateY(${hlBox.top}px)`, height: `${hlBox.height}px` }} />
      {(Object.entries(fr ? DISHES : DISHES_EN) as [DishKey, readonly [string, readonly string[]]][]).map(([k, [name]]) => (
        <button
          key={k} type="button" role="option" className="mn-opt" data-k={k} aria-selected={k === activeCur}
          onPointerOver={(e) => moveHlTo(e.currentTarget)} onFocus={(e) => moveHlTo(e.currentTarget)}
          onClick={() => dismiss(() => onChoose(d, m, k))}
        >
          {name}
        </button>
      ))}
      {activeCur ? (
        <button
          type="button" role="option" className="mn-opt mn-clear" data-k="" aria-selected={false}
          onPointerOver={(e) => moveHlTo(e.currentTarget)} onFocus={(e) => moveHlTo(e.currentTarget)}
          onClick={() => dismiss(() => onChoose(d, m, null))}
        >
          {fr ? "Vider la case" : "Clear slot"}
        </button>
      ) : null}
    </div>
  );
}
