import { useCallback, useLayoutEffect, type RefObject } from "react";

export type ScrollEdges = { top: number; bottom: number };

/** Prefer the whole form, but never lose the focused control to show a tall form. */
export function tableFieldScrollDelta(area: ScrollEdges, panel: ScrollEdges, active: ScrollEdges): number {
  const height = area.bottom - area.top;
  if (height <= 0) return 0;
  const target = panel.bottom - panel.top <= height ? panel : active;
  if (target.top < area.top) return target.top - area.top;
  return target.bottom > area.bottom ? target.bottom - area.bottom : 0;
}

/** The app scroller ends above the dock; the keyboard can reduce its visible portion further. */
export function useTableEditorVisibility(form: RefObject<HTMLFormElement | null>) {
  const reveal = useCallback(() => {
    const panel = form.current;
    if (!panel) return;
    const stage = panel.closest<HTMLElement>(".forma-arrive-stage");
    const section = panel.closest<HTMLElement>(".table-data-scroller");
    const viewport = window.visualViewport;
    if (!stage) { panel.scrollIntoView({ block: "nearest", inline: "nearest" }); return; }
    const bounds = stage.getBoundingClientRect();
    const visualTop = viewport?.offsetTop ?? 0;
    const visualBottom = visualTop + (viewport?.height ?? window.innerHeight);
    const frame = panel.getBoundingClientRect();
    const toast = document.querySelector<HTMLElement>('[data-testid="forma-toast"]')?.getBoundingClientRect();
    const covered = toast && toast.width > 0 && toast.height > 0 && toast.bottom > visualTop &&
      toast.top < Math.min(visualBottom, bounds.bottom) && toast.left < frame.right && toast.right > frame.left;
    const usableBottom = covered ? Math.min(visualBottom, toast.top - 4) : visualBottom;
    const clipped = Math.ceil(bounds.bottom - usableBottom);
    const keyboard = (viewport?.scale ?? 1) <= 1.05 && bounds.bottom - visualBottom > 96;
    const padding = keyboard || covered ? Math.max(0, clipped) + 14 : 0;
    if (section?.style.getPropertyValue("--table-keyboard-end") !== padding + "px") {
      section?.style.setProperty("--table-keyboard-end", padding + "px");
    }
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !panel.contains(active)) return;
    const area = { top: Math.max(bounds.top, visualTop) + 10, bottom: Math.min(bounds.bottom, usableBottom) - 12 };
    stage.scrollTop += tableFieldScrollDelta(area, frame, active.getBoundingClientRect());
  }, [form]);

  useLayoutEffect(() => {
    const panel = form.current;
    const section = panel?.closest<HTMLElement>(".table-data-scroller");
    const viewport = window.visualViewport;
    let frame = 0;
    const queue = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; reveal(); }); };
    viewport?.addEventListener("resize", queue);
    viewport?.addEventListener("scroll", queue);
    panel?.addEventListener("focusin", queue);
    return () => {
      viewport?.removeEventListener("resize", queue);
      viewport?.removeEventListener("scroll", queue);
      panel?.removeEventListener("focusin", queue);
      if (frame) cancelAnimationFrame(frame);
      section?.style.removeProperty("--table-keyboard-end");
    };
  }, [form, reveal]);
  return reveal;
}
