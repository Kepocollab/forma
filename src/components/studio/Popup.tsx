import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

const focusable = 'button:not(:disabled),input:not(:disabled):not([type=hidden]),textarea:not(:disabled),a[href],select:not(:disabled)';

export function Popup({ anchor, close, children, align = "end", label, wide = false }: {
  anchor: RefObject<HTMLButtonElement | null>; close: () => void; children: ReactNode;
  align?: "start" | "end"; label: string; wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dismiss = useRef(close);
  dismiss.current = close;
  useLayoutEffect(() => {
    const root = ref.current;
    const trigger = anchor.current;
    if (!root || !trigger) return;
    const place = () => {
      const pos = trigger.getBoundingClientRect();
      const bounds = root.offsetWidth;
      const x = align === "end" ? pos.right - bounds : pos.left;
      const below = window.innerHeight - pos.bottom - 16;
      const flip = below < root.offsetHeight && pos.top > 280;
      root.style.left = `${Math.max(10, Math.min(x, window.innerWidth - bounds - 10))}px`;
      root.style.top = flip ? "auto" : `${pos.bottom + 5}px`;
      root.style.bottom = flip ? `${window.innerHeight - pos.top + 5}px` : "auto";
      root.style.maxHeight = `${Math.max(90, flip ? pos.top - 16 : below)}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(root);
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !root.contains(e.target) && !trigger.contains(e.target)) dismiss.current();
    };
    const closeAndFocus = () => { dismiss.current(); trigger.focus({ preventScroll: true }); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeAndFocus(); return; }
      if (!["Tab", "ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      const el = document.activeElement;
      if (e.key !== "Tab" && el?.matches("input,textarea,select,[role=tab]")) return;
      const targets = Array.from(root.querySelectorAll<HTMLElement>(focusable)).filter(node => node.getClientRects().length);
      if (!targets.length) return;
      const index = targets.findIndex(node => node === el);
      const next = e.key === "Home" ? 0 : e.key === "End" ? targets.length - 1
        : index + (e.shiftKey || e.key === "ArrowUp" ? -1 : 1);
      e.preventDefault();
      targets[(next + targets.length) % targets.length]?.focus();
    };
    root.focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", place);
    };
  }, [align, anchor]);
  return createPortal(<div tabIndex={-1} ref={ref} className="fs-popup" data-forma-portal="" data-wide={wide}
    role="dialog" aria-label={label}>{children}</div>, document.body);
}
