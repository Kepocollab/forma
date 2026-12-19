import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

const focusable = 'button:not(:disabled),input:not(:disabled):not([type=hidden]),textarea:not(:disabled),a[href],select:not(:disabled)';

export function usePanelPresence(open: boolean, delay = 200) {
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
  const prevHeightRef = useRef<number>(0);
  const heightAnimRef = useRef<Animation | null>(null);
  const pageAnimRef = useRef<Animation | null>(null);
  const prevPageRef = useRef(page);
  const dismiss = useRef(close);
  dismiss.current = close;
  const present = usePanelPresence(open, 200);
  useLayoutEffect(() => {
    const root = ref.current;
    const trigger = anchor.current;
    if (!open || !root || !trigger) return;
    const viewport = window.visualViewport;
    let frame = 0;
    const place = () => {
      frame = 0;
      const bounds = trigger.getBoundingClientRect();
      const x = viewport?.offsetLeft ?? 0, y = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth, height = viewport?.height ?? window.innerHeight;
      if (bounds.bottom < y || bounds.top > y + height || bounds.right < x || bounds.left > x + width) {
        dismiss.current(); return;
      }
      root.style.maxWidth = Math.max(1,width - 20) + "px";
      const pos = popupPosition(new DOMRect(bounds.left - x, bounds.top - y, bounds.width, bounds.height),
        { width: root.offsetWidth, height: root.scrollHeight },
        { width, height }, align);
      root.dataset.side = pos.up ? "above" : "below";
      root.style.left = Math.round(pos.left + x) + "px";
      root.style.top = pos.up ? "auto" : Math.round(pos.edge + y) + "px";
      root.style.bottom = pos.up ? Math.round(window.innerHeight - bounds.top + 6) + "px" : "auto";
      root.style.maxHeight = Math.round(pos.max) + "px";
    };
    place();
    const requestPlace = (event?: Event) => {
      if (frame || (event?.target instanceof Node && root.contains(event.target))) return;
      frame = requestAnimationFrame(place);
    };
    const observer = new ResizeObserver(() => requestPlace());
    observer.observe(root); observer.observe(trigger);
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !root.contains(e.target) && !trigger.contains(e.target)) dismiss.current();
    };
    const closeAndFocus = () => { dismiss.current(); trigger.focus({ preventScroll: true }); };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const el = document.activeElement;
      if (!root.contains(el) && el !== trigger && !(el === document.body && e.key === "Escape")) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeAndFocus(); return; }
      if (kind === "menu" && e.key === "Tab") { closeAndFocus(); return; }
      if (!["Tab", "ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      if (e.key !== "Tab" && el?.matches("input,textarea,select,[role=tab]")) return;
      const targets = Array.from(root.querySelectorAll<HTMLElement>(focusable)).filter(node => node.getClientRects().length);
      if (!targets.length) return;
      const index = targets.findIndex(node => node === el);
      if (e.key === "Tab" && (e.shiftKey ? index <= 0 : index === targets.length - 1)) {
        closeAndFocus(); return;
      }
      const next = e.key === "Home" ? 0 : e.key === "End" ? targets.length - 1
        : index < 0 && (e.shiftKey || e.key === "ArrowUp") ? targets.length - 1 : index + (e.shiftKey || e.key === "ArrowUp" ? -1 : 1);
      e.preventDefault();
      targets[(next + targets.length) % targets.length]?.focus();
    };
    (kind === "menu" ? root.querySelector<HTMLElement>("[aria-checked=true]") ?? root : root).focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", requestPlace);
    window.addEventListener("scroll", requestPlace, true);
    viewport?.addEventListener("resize", requestPlace);
    viewport?.addEventListener("scroll", requestPlace);
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", requestPlace);
      window.removeEventListener("scroll", requestPlace, true);
      viewport?.removeEventListener("resize", requestPlace);
      viewport?.removeEventListener("scroll", requestPlace);
      if (frame) cancelAnimationFrame(frame);
      if (trigger.isConnected && root.contains(document.activeElement)) trigger.focus({ preventScroll: true });
    };
  }, [align, anchor, kind, open]);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!open || !root) { prevHeightRef.current = 0; return; }
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (page) {
      root.scrollTop = 0;
      if (!root.contains(document.activeElement)) {
        (root.querySelector<HTMLElement>("button.fs-back") ?? root).focus({ preventScroll: true });
      }
    }
    heightAnimRef.current?.cancel();
    heightAnimRef.current = null;
    const nextHeight = root.getBoundingClientRect().height;
    const prevHeight = prevHeightRef.current;
    prevHeightRef.current = nextHeight;
    if (!reduced && prevHeight > 0 && Math.abs(nextHeight - prevHeight) >= 4 && typeof root.animate === "function") {
      heightAnimRef.current = root.animate(
        [{ height: `${prevHeight}px`, overflow: "clip" }, { height: `${nextHeight}px`, overflow: "clip" }],
        { duration: 240, easing: "cubic-bezier(0.45, 0, 0.15, 1)" },
      );
    }
  }, [open, page]);
  useLayoutEffect(() => {
    const root = ref.current;
    const previous = prevPageRef.current;
    prevPageRef.current = page;
    pageAnimRef.current?.cancel();
    pageAnimRef.current = null;
    if (!open || !root || previous === page || typeof root.animate !== "function") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const content = root.querySelector<HTMLElement>(".fs-menu-page");
    if (!content) return;
    const depth: Record<string, number> = { main: 0, advanced: 1, export: 1, settings: 1, note: 1, history: 1, models: 2, delete: 2, reset: 2 };
    const nextDepth = page ? depth[page] ?? 1 : 1;
    const previousDepth = previous ? depth[previous] ?? 1 : 1;
    const direction = nextDepth >= previousDepth ? 1 : -1;
    pageAnimRef.current = content.animate(
      [{ opacity: 0, transform: `translate3d(${direction * 10}px, 0, 0)` }, { opacity: 1, transform: "translate3d(0, 0, 0)" }],
      { duration: 220, easing: "cubic-bezier(0.45, 0, 0.15, 1)" },
    );
    return () => { pageAnimRef.current?.cancel(); pageAnimRef.current = null; };
  }, [open, page]);
  if (!present || typeof document === "undefined") return null;
  return createPortal(<div id={id} tabIndex={-1} ref={ref} className={variant === "plan" ? "fs-popup fp-view-menu" : "fs-popup"} data-forma-portal="" data-wide={wide}
    data-closing={!open || undefined} inert={!open} data-testid={testId} role={kind} aria-label={label}>
    {children}
  </div>, document.body);
}
