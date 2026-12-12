import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

const focusable = 'button:not(:disabled),input:not(:disabled):not([type=hidden]),textarea:not(:disabled),a[href],select:not(:disabled)';

export function usePanelPresence(open: boolean, delay = 165) {
  const [present, setPresent] = useState(open);
  useLayoutEffect(() => {
    if (open) { setPresent(true); return; }
    if (!present) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) { setPresent(false); return; }
    const stop = () => { if (reduced.matches) setPresent(false); };
    const timeout = window.setTimeout(() => setPresent(false), delay);
    reduced.addEventListener("change", stop);
    return () => { window.clearTimeout(timeout); reduced.removeEventListener("change", stop); };
  }, [open, present, delay]);
  return open || present;
}

export function popupPosition(bounds: DOMRect, panel: { width: number; height: number }, viewport: { width: number; height: number }, align: "start" | "end") {
  const x = align === "end" ? bounds.right - panel.width : bounds.left;
  const left = Math.max(10, Math.min(x, viewport.width - panel.width - 10));
  const below = viewport.height - bounds.bottom - 15, above = bounds.top - 15;
  const up = below < panel.height && above > below;
  return { left, up, edge: up ? viewport.height - bounds.top + 6 : bounds.bottom + 6, max: Math.max(40, up ? above : below) };
}

export function Popup({ anchor, close, children, align = "end", label, wide = false, open = true, kind = "dialog", testId, id, variant, page }: {
  anchor: RefObject<HTMLButtonElement | null>; close: () => void; children: ReactNode;
  align?: "start" | "end"; label: string; wide?: boolean; open?: boolean; kind?: "dialog" | "menu"; testId?: string; id?: string; variant?: "plan"; page?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const highlight = useRef<HTMLSpanElement>(null);
  const dismiss = useRef(close);
  dismiss.current = close;
  const present = usePanelPresence(open);
  useLayoutEffect(() => {
    const root = ref.current;
    const trigger = anchor.current;
    if (!open || !root || !trigger) return;
    const place = () => {
      const pos = popupPosition(trigger.getBoundingClientRect(), { width: root.offsetWidth, height: root.scrollHeight },
        { width: window.innerWidth, height: window.innerHeight }, align);
      root.dataset.side = pos.up ? "above" : "below";
      root.style.left = pos.left + "px";
      root.style.top = pos.up ? "auto" : pos.edge + "px";
      root.style.bottom = pos.up ? pos.edge + "px" : "auto";
      root.style.maxHeight = pos.max + "px";
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(root); observer.observe(trigger);
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !root.contains(e.target) && !trigger.contains(e.target)) dismiss.current();
    };
    const closeAndFocus = () => { dismiss.current(); trigger.focus({ preventScroll: true }); };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const el = document.activeElement;
      if (!root.contains(el) && el !== trigger && !(el === document.body && e.key === "Escape")) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeAndFocus(); return; }
      if (kind === "menu" && e.key === "Tab") { closeAndFocus(); return; }
      if (!["Tab", "ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      if (e.key !== "Tab" && el?.matches("input,textarea,select,[role=tab]")) return;
      const targets = Array.from(root.querySelectorAll<HTMLElement>(focusable)).filter(node => node.getClientRects().length);
      if (!targets.length) return;
      const index = targets.findIndex(node => node === el);
      const next = e.key === "Home" ? 0 : e.key === "End" ? targets.length - 1
        : index < 0 && (e.shiftKey || e.key === "ArrowUp") ? targets.length - 1 : index + (e.shiftKey || e.key === "ArrowUp" ? -1 : 1);
      e.preventDefault();
      targets[(next + targets.length) % targets.length]?.focus();
    };
    let former: HTMLElement | null = null;
    const track = (event: Event) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(".fs-item:enabled") : null;
      const cursor = highlight.current;
      if (!cursor || target === former) return;
      former = target;
      if (!target) { cursor.removeAttribute("data-visible"); return; }
      const rect = target.getBoundingClientRect();
      cursor.style.height = rect.height / Math.max(.94, root.getBoundingClientRect().height / root.offsetHeight) + "px";
      cursor.style.transform = "translate3d(0," + (target.offsetTop) + "px,0)";
      cursor.setAttribute("data-visible", "");
    };
    (kind === "menu" ? root.querySelector<HTMLElement>("[aria-checked=true]") ?? root : root).focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", onKey, true);
    root.addEventListener("pointerover", track);
    root.addEventListener("focusin", track);
    root.addEventListener("pointerleave", track);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", onKey, true);
      root.removeEventListener("pointerover", track);
      root.removeEventListener("focusin", track);
      root.removeEventListener("pointerleave", track);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [align, anchor, kind, open]);
  useLayoutEffect(() => {
    const root = ref.current;
    if (open && root && page && !root.contains(document.activeElement)) {
      (root.querySelector<HTMLElement>("button.fs-back") ?? root).focus({ preventScroll: true });
    }
  }, [open, page]);
  if (!present || typeof document === "undefined") return null;
  return createPortal(<div id={id} tabIndex={-1} ref={ref} className={variant === "plan" ? "fs-popup fp-view-menu" : "fs-popup"} data-forma-portal="" data-wide={wide}
    data-closing={!open || undefined} inert={!open} data-testid={testId} role={kind} aria-label={label}>
    <span ref={highlight} aria-hidden="true" className="fs-popup-lens"/>
    {children}
  </div>, document.body);
}
