/* Zero-reflow 120 Hz Before/After curtain for GitHubDiffLens (0 clientWidth read & 0 setState while dragging). */
import { useCallback, useEffect, useLayoutEffect, useRef, type MutableRefObject } from "react";
import { anim, clamp, EASE } from "../cadre";
import type { DiffFileModel } from "./githubShared";

export interface DiffCurtainProps {
  readonly file: DiffFileModel;
  readonly fr: boolean;
  readonly splitPct: number;
  readonly splitRef: MutableRefObject<number>;
  readonly onCommitPct: (pct: number, fromDrag: boolean) => void;
  readonly pctIdleRef: MutableRefObject<HTMLSpanElement | null>;
  readonly pctDragRef: MutableRefObject<HTMLSpanElement | null>;
  readonly handleOutRef?: MutableRefObject<HTMLDivElement | null>;
}

const fmtCurtainPct = (pct: number, fr: boolean): string =>
  fr ? `${pct} % après` : `${pct}% after`;

export function DiffCurtain({
  file,
  fr,
  splitPct,
  splitRef,
  onCommitPct,
  pctIdleRef,
  pctDragRef,
  handleOutRef,
}: DiffCurtainProps) {
  const curtRef = useRef<HTMLDivElement | null>(null);
  const afterRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLDivElement | null>(null);
  const curtWidthRef = useRef<number>(432);
  const dragRef = useRef<{ rect: DOMRect; pid: number } | null>(null);
  const rafRef = useRef(0);
  const pendingURef = useRef<number | null>(null);

  const setHandleNode = useCallback((node: HTMLDivElement | null) => {
    handleRef.current = node;
    if (handleOutRef) handleOutRef.current = node;
  }, [handleOutRef]);

  const paintCurtainDom = useCallback((u: number, wPx?: number): number => {
    const s = clamp(u, 0.08, 0.92);
    splitRef.current = s;
    const w = wPx || dragRef.current?.rect.width || curtWidthRef.current || 432;
    const hx = clamp(s * w - 1, 16, Math.max(16, w - 18));
    const clipPct = clamp(((hx + 1) / Math.max(1, w)) * 100, 0, 100);
    if (afterRef.current) afterRef.current.style.clipPath = `inset(0 0 0 ${clipPct.toFixed(2)}%)`;
    if (handleRef.current) handleRef.current.style.transform = `translate3d(${hx.toFixed(1)}px, 0, 0)`;
    const nextPct = Math.round((1 - s) * 100);
    curtRef.current?.setAttribute("aria-valuenow", String(nextPct));
    if (dragRef.current && pctDragRef.current) {
      pctDragRef.current.textContent = fmtCurtainPct(nextPct, fr);
    }
    return nextPct;
  }, [fr, pctDragRef, splitRef]);

  const scheduleCurtain = useCallback((u: number) => {
    pendingURef.current = u;
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      if (pendingURef.current === null) return;
      const next = pendingURef.current;
      pendingURef.current = null;
      paintCurtainDom(next, dragRef.current?.rect.width);
    });
  }, [paintCurtainDom]);

  useLayoutEffect(() => {
    if (curtRef.current?.clientWidth) curtWidthRef.current = curtRef.current.clientWidth;
    paintCurtainDom(splitRef.current, curtWidthRef.current);
  }, [file.id, paintCurtainDom, splitRef]);

  const endDrag = useCallback((el?: HTMLElement | null) => {
    if (!dragRef.current) return;
    const { pid, rect } = dragRef.current;
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = 0; }
    if (pendingURef.current !== null) {
      const lastU = pendingURef.current;
      pendingURef.current = null;
      paintCurtainDom(lastU, rect.width);
    }
    dragRef.current = null;
    try { (el ?? curtRef.current)?.releasePointerCapture(pid); } catch { /* ignore */ }
    if (pctDragRef.current) { pctDragRef.current.textContent = ""; pctDragRef.current.hidden = true; }
    if (pctIdleRef.current) pctIdleRef.current.hidden = false;
    onCommitPct(Math.round((1 - splitRef.current) * 100), true);
  }, [onCommitPct, paintCurtainDom, pctDragRef, pctIdleRef, splitRef]);

  useEffect(() => {
    const onWinEnd = () => endDrag();
    let roRaf = 0;
    const syncSize = () => {
      if (roRaf) return;
      roRaf = requestAnimationFrame(() => {
        roRaf = 0;
        if (dragRef.current) return;
        const w = curtRef.current?.clientWidth;
        if (w) curtWidthRef.current = w;
        paintCurtainDom(splitRef.current, curtWidthRef.current);
      });
    };
    const el = curtRef.current;
    const ro = typeof ResizeObserver === "function" && el ? new ResizeObserver(syncSize) : null;
    if (el) ro?.observe(el);
    window.addEventListener("pointerup", onWinEnd);
    window.addEventListener("pointercancel", onWinEnd);
    window.addEventListener("blur", onWinEnd);
    window.addEventListener("resize", syncSize);
    return () => {
      ro?.disconnect();
      if (roRaf) cancelAnimationFrame(roRaf);
      if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = 0; }
      if (dragRef.current) {
        const pid = dragRef.current.pid;
        dragRef.current = null;
        pendingURef.current = null;
        try { el?.releasePointerCapture(pid); } catch { /* ignore */ }
        if (pctDragRef.current) { pctDragRef.current.textContent = ""; pctDragRef.current.hidden = true; }
        if (pctIdleRef.current) pctIdleRef.current.hidden = false;
      }
      window.removeEventListener("pointerup", onWinEnd);
      window.removeEventListener("pointercancel", onWinEnd);
      window.removeEventListener("blur", onWinEnd);
      window.removeEventListener("resize", syncSize);
    };
  }, [endDrag, file.id, paintCurtainDom, pctDragRef, pctIdleRef, splitRef]);

  useEffect(() => {
    anim(handleRef.current, [{ opacity: 0.55 }, { opacity: 1 }], { duration: 220, easing: EASE.settle });
  }, [file.id]);

  return (
    <div
      ref={curtRef}
      className="gdf-curt"
      data-no-drag=""
      tabIndex={0}
      role="slider"
      aria-label={fr ? "Rideau avant après" : "Before and after curtain"}
      aria-valuemin={8}
      aria-valuemax={92}
      aria-valuenow={splitPct}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.1 : 0.04;
        const next =
          e.key === "ArrowLeft" ? splitRef.current - step
            : e.key === "ArrowRight" ? splitRef.current + step
              : e.key === "Home" ? 0.08
                : e.key === "End" ? 0.92
                  : null;
        if (next !== null) {
          e.preventDefault();
          e.stopPropagation();
          onCommitPct(paintCurtainDom(next, curtWidthRef.current), false);
        }
      }}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        curtWidthRef.current = rect.width;
        dragRef.current = { rect, pid: e.pointerId };
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        if (pctIdleRef.current) pctIdleRef.current.hidden = true;
        if (pctDragRef.current) pctDragRef.current.hidden = false;
        paintCurtainDom((e.clientX - rect.left) / Math.max(1, rect.width), rect.width);
      }}
      onPointerMove={(e) => {
        if (!dragRef.current) return;
        const r = dragRef.current.rect;
        scheduleCurtain((e.clientX - r.left) / Math.max(1, r.width));
      }}
      onPointerUp={(e) => endDrag(e.currentTarget)}
      onPointerCancel={(e) => endDrag(e.currentTarget)}
    >
      <div className="gdf-pane gdf-before">
        <div className="gdf-ptop">
          <span className="sec" style={{ color: "var(--verm)" }}>{fr ? "Avant" : "Before"}</span>
          <span className="text-[12px] text-[var(--fg-muted)] truncate">{file.beforeNote}</span>
        </div>
        <div className="gdf-pcard">
          <strong className="text-[13px] truncate">{file.beforeTitle}</strong>
          <pre className="gdf-pcode">{file.before}</pre>
          <span className="gdf-ppill is-old">{fr ? "Avant modif" : "Before edit"}</span>
        </div>
      </div>
      <div ref={afterRef} className="gdf-pane gdf-after">
        <div className="gdf-ptop">
          <span className="text-[12px] text-[var(--fg-muted)] truncate">{file.afterNote}</span>
          <span className="sec" style={{ color: "var(--forest)" }}>{fr ? "Après" : "After"}</span>
        </div>
        <div className="gdf-pcard">
          <strong className="text-[13px] truncate" style={{ color: "var(--forest)" }}>{file.afterTitle}</strong>
          <pre className="gdf-pcode">{file.after}</pre>
          <span className="gdf-ppill is-new">{fr ? "Après modif ✓" : "After edit ✓"}</span>
        </div>
      </div>
      <div ref={setHandleNode} className="gdf-handle" />
    </div>
  );
}
