import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { clamp, formatNumber } from "../../format";
import { useFormaHost } from "../../hostContext";
import { clampPairSplit, sliceColorForIndex, type SliceStore } from "./budgetContext";

function allocationStatus(sumPct: number, lang: "fr" | "en"): { label: string; settled: boolean } {
  const fr = lang === "fr";
  const gap = Math.abs(sumPct - 100);
  if (gap < 0.15) return { label: fr ? "100\u202f% alloué" : "100% allocated", settled: true };
  const amount = formatNumber(gap, Number.isInteger(gap) ? 0 : 1);
  if (fr) return { label: sumPct < 100 ? `Reste ${amount}\u202f%` : `Dépassement de ${amount}\u202f%`, settled: false };
  return { label: `${sumPct < 100 ? "Under" : "Over"} by ${amount}%`, settled: false };
}

interface DividerDrag {
  index: number; pointerId: number; startX: number; startLeftPct: number;
  startRightPct: number; barWidth: number; barTotal: number; lastLeft: number; lastRight: number;
}

function useExitPresence(open: boolean, ms = 190): boolean {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) { setMounted(true); return; }
    const id = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(id);
  }, [open, ms]);
  return open || mounted;
}

function pillX(posPct: number, width: number): number {
  const edgePad = Math.min(54, width / 2);
  return width > 0 ? clamp((posPct / 100) * width, edgePad, width - edgePad) : 0;
}

function formatPillLabel(leftPct: number, rightPct: number, fr: boolean): string {
  return fr
    ? `${Math.round(leftPct)}\u202f% · ${Math.round(rightPct)}\u202f%`
    : `${Math.round(leftPct)}% · ${Math.round(rightPct)}%`;
}

/** Slice-store subscriber: GPU transform bar + draggable carriers with zero per-tick layout thrash. */
export const BudgetStatusBar = memo(function BudgetStatusBar({
  store, lang, readOnly: readOnlyProp,
}: { store: SliceStore; lang: "fr" | "en"; readOnly?: boolean }) {
  const fr = lang === "fr";
  const hostReadOnly = Boolean(useFormaHost()?.readOnly);
  const readOnly = readOnlyProp ?? hostReadOnly;
  useEffect(() => { store.setReadOnly(readOnly); }, [store, readOnly]);
  const slices = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const hoveredId = useSyncExternalStore(store.subscribeHover, store.getHovered, () => null);
  const sumPct = slices.reduce((sum, slice) => sum + clamp(slice.pct, 0, 100), 0);
  const barTotal = Math.max(sumPct, 100);
  const status = allocationStatus(sumPct, lang);
  const animateBar = store.shouldAnimateBar();

  const barRef = useRef<HTMLDivElement | null>(null);
  const barWidthRef = useRef(0);
  const dragRef = useRef<DividerDrag | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [dragBarWidth, setDragBarWidth] = useState(0);
  const [lastPill, setLastPill] = useState<{ xPx: number; label: string } | null>(null);

  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const sync = () => { barWidthRef.current = Math.max(1, el.clientWidth - 4); };
    sync();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);

  let segOffsetPct = 0;
  const segments = slices.map((slice, index) => {
    const pct = clamp(slice.pct, 0, 100);
    const startFrac = barTotal > 0 ? segOffsetPct / barTotal : 0;
    const widthFrac = barTotal > 0 ? pct / barTotal : 0;
    segOffsetPct += pct;
    return { slice, index, pct, startFrac, widthFrac, endPct: barTotal > 0 ? (segOffsetPct / barTotal) * 100 : 0 };
  });

  let cumPct = 0;
  const boundaries = !readOnly && barTotal > 0 && slices.length > 1
    ? slices.slice(0, -1).map((left, index) => {
        const right = slices[index + 1]!, leftPct = clamp(left.pct, 0, 100), rightPct = clamp(right.pct, 0, 100);
        cumPct += leftPct;
        return { index, left, right, leftPct, rightPct, posPct: (cumPct / barTotal) * 100 };
      })
    : [];

  const transitionCls = draggingIdx === null && animateBar
    ? "transition-[transform,opacity] duration-[220ms] ease-[var(--ease-morph)] motion-reduce:transition-none"
    : "transition-none";
  const activeDragBoundary = draggingIdx !== null ? boundaries[draggingIdx] : undefined;
  const activePill = activeDragBoundary
    ? {
        xPx: pillX(activeDragBoundary.posPct, dragBarWidth),
        label: formatPillLabel(activeDragBoundary.leftPct, activeDragBoundary.rightPct, fr),
      }
    : null;
  const displayedPill = activePill ?? lastPill ?? { xPx: 0, label: "" };
  const showBalance = !readOnly && !status.settled && sumPct > 0;
  const balanceMounted = useExitPresence(showBalance);
  const showPresets = !readOnly && slices.length > 1;
  const presetsMounted = useExitPresence(showPresets);
  const show503020 = slices.length === 3;
  const preset503020Mounted = useExitPresence(show503020);
  const exitCls = "transition-[opacity,transform] duration-[180ms] ease-[var(--ease-tactile)] motion-reduce:transition-none";
  const pillHit = "group forma-press forma-focus-glow inline-flex min-h-[28px] min-w-[24px] [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:min-w-[44px] cursor-pointer items-center justify-center rounded-full outline-none";

  return (
    <>
      <div className={`flex min-h-7 [@media(pointer:coarse)]:min-h-11 flex-wrap items-center justify-between gap-2 transition-opacity duration-[180ms] ease-[var(--ease-tactile)] motion-reduce:transition-none ${draggingIdx !== null ? "pointer-events-none invisible opacity-0" : "opacity-100"}`}>
        <span data-testid="budget-status"
          className={`inline-flex items-baseline gap-1.5 text-[13px] font-semibold leading-5 tabular-nums ${status.settled ? "text-[var(--positive)]" : "text-[var(--warning)]"}`}>
          {status.label}
        </span>
        {balanceMounted ? (
          <button type="button" data-testid="budget-balance" data-state={showBalance ? "open" : "closed"} disabled={readOnly || !showBalance}
            tabIndex={showBalance ? 0 : -1} aria-hidden={!showBalance} onClick={() => store.balance()}
            className={`${pillHit} ${exitCls} ${showBalance ? "opacity-100 scale-100" : "pointer-events-none opacity-0 scale-95"}`}>
            <span className="inline-flex items-center rounded-full border border-[color:var(--line-strong)] bg-[var(--surface-alt)] px-3 py-1 text-[12px] font-semibold leading-4 tabular-nums text-[var(--fg)] transition-colors duration-150 motion-reduce:transition-none [@media(hover:hover)]:group-hover:border-[color:var(--control-edge)] [@media(hover:hover)]:group-hover:bg-[var(--surface-hover)]">
              {fr ? "Équilibrer à 100\u202f%" : "Auto-balance 100%"}
            </span>
          </button>
        ) : null}
      </div>

      <div className="relative" style={{ contain: "layout style" }}>
        <div
          ref={barRef}
          style={{ contain: "layout style paint" }}
          className="relative h-4 w-full overflow-hidden rounded-full border border-[color:var(--line-strong)] bg-[var(--bg-canvas)] p-[2px]"
        >
          <div className="relative h-full w-full overflow-hidden rounded-full">
            {segments.map(({ slice, index, pct, startFrac, widthFrac }) => {
              const color = sliceColorForIndex(index);
              const active = hoveredId === slice.id, dimmed = hoveredId !== null && hoveredId !== slice.id;
              const visibleFrac = pct > 0 ? Math.max(widthFrac, 0.008) : 0;
              return (
                <span
                  key={slice.id}
                  title={`${slice.label}: ${formatNumber(pct, Math.abs(pct - Math.round(pct)) < 0.05 ? 0 : 1)}${fr ? "\u202f%" : "%"}`}
                  onPointerEnter={(event) => { if (event.pointerType === "mouse") store.setHovered(slice.id); }}
                  onPointerLeave={(event) => { if (event.pointerType === "mouse" && store.getHovered() === slice.id) store.setHovered(null); }}
                  className={`absolute inset-y-0 left-0 w-full origin-left ${transitionCls} motion-reduce:transition-none ${active ? "brightness-110" : ""}`}
                  style={{
                    backgroundColor: color,
                    opacity: pct <= 0 ? 0 : dimmed ? 0.52 : 1,
                    transform: `translate3d(${startFrac * 100}%, 0, 0) scaleX(${visibleFrac})`,
                  }}
                />
              );
            })}
            {segments.slice(0, -1).map((seg, idx) => {
              const next = segments[idx + 1];
              if (!next || seg.pct <= 0 || next.pct <= 0 || seg.endPct <= 0.5 || seg.endPct >= 99.5) return null;
              return (
                <span key={`sep-${seg.slice.id}`} aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 z-[5] ${transitionCls}`}
                  style={{ transform: `translate3d(${seg.endPct}%, 0, 0)` }}>
                  <span className="block h-full w-[2px] -translate-x-1/2 bg-[var(--bg-canvas)]" />
                </span>
              );
            })}
            <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-[6] h-px bg-[var(--rim-top)] opacity-45" />
          </div>
        </div>

        <div aria-hidden="true" className="pointer-events-none absolute inset-x-[2px] bottom-[calc(100%+8px)] z-20 h-0">
          <div
            className="pointer-events-none absolute bottom-0 left-0"
            style={{ transform: `translate3d(${displayedPill.xPx}px, 0, 0)` }}
          >
            <div
              data-testid="budget-bar-drag-pill"
              data-state={activePill ? "open" : "closed"}
              className={`pointer-events-none absolute bottom-0 left-0 w-max whitespace-nowrap rounded-full border border-[color:var(--line-strong)] bg-[var(--glass-modal)] px-2.5 py-1 text-[12px] font-semibold leading-4 tabular-nums text-[var(--fg)] shadow-[var(--shadow-z2)] transition-[opacity,transform] duration-[180ms] ease-[var(--ease-tactile)] motion-reduce:transition-none ${activePill ? "opacity-100 will-change-[transform,opacity]" : "opacity-0"}`}
              style={{
                transform: activePill
                  ? "translate3d(-50%, 0, 0) scale(1)"
                  : "translate3d(-50%, 6px, 0) scale(0.95)",
              }}
            >
              {displayedPill.label}
            </div>
          </div>
        </div>

        {boundaries.length > 0 ? (
          <div className="pointer-events-none absolute inset-x-[2px] inset-y-0">
            {boundaries.map(({ index, left, right, leftPct, rightPct, posPct }) => {
              const { lo, hi } = clampPairSplit(leftPct, rightPct, leftPct);
              const isDragging = draggingIdx === index;
              const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
                const drag = dragRef.current;
                if (!drag || drag.pointerId !== event.pointerId || drag.index !== index) return;
                const finalSnap = store.getSnapshot();
                let finalCum = 0;
                for (let i = 0; i <= drag.index; i++) {
                  const s = finalSnap[i];
                  if (s) finalCum += clamp(s.pct, 0, 100);
                }
                const finalSum = finalSnap.reduce((sum, slice) => sum + clamp(slice.pct, 0, 100), 0);
                const finalTotal = Math.max(finalSum, 100);
                const finalPosPct = finalTotal > 0 ? (finalCum / finalTotal) * 100 : posPct;
                setLastPill({ xPx: pillX(finalPosPct, drag.barWidth), label: formatPillLabel(drag.lastLeft, drag.lastRight, fr) });
                dragRef.current = null;
                setDraggingIdx(null);
                if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
              };
              const onMove = (event: React.PointerEvent<HTMLDivElement>) => {
                const drag = dragRef.current;
                if (!drag || drag.pointerId !== event.pointerId || drag.index !== index) return;
                const coalesced = event.nativeEvent.getCoalescedEvents?.();
                const clientX = coalesced?.length ? coalesced[coalesced.length - 1]!.clientX : event.clientX;
                const { left: nextLeft, right: nextRight } = clampPairSplit(drag.startLeftPct, drag.startRightPct, drag.startLeftPct + ((clientX - drag.startX) / drag.barWidth) * drag.barTotal);
                if (nextLeft === drag.lastLeft && nextRight === drag.lastRight) return;
                drag.lastLeft = nextLeft; drag.lastRight = nextRight;
                store.rebalancePair(left.id, right.id, nextLeft, nextRight, false);
              };
              return (
                <div key={`${left.id}-${right.id}`} className="pointer-events-none absolute inset-0" style={{ transform: `translate3d(${posPct}%, 0, 0)` }}>
                  <div
                    data-testid={`budget-bar-handle-${index}`} role="separator" aria-orientation="vertical"
                    aria-controls={`${store.domIdFor(left.id)} ${store.domIdFor(right.id)}`}
                    aria-label={fr ? `Ajuster la répartition ${left.label} / ${right.label}` : `Adjust ${left.label} / ${right.label} split`}
                    aria-valuemin={lo} aria-valuemax={hi} aria-valuenow={Math.round(leftPct)}
                    aria-valuetext={`${left.label} ${Math.round(leftPct)}%, ${right.label} ${Math.round(rightPct)}%`}
                    tabIndex={0}
                    className={`group forma-focus-glow pointer-events-auto absolute left-0 top-1/2 flex h-7 w-6 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center rounded-full outline-none ${isDragging ? "z-20" : "z-10"}`}
                    onPointerDown={(event) => {
                      if (readOnly || event.button !== 0 || (event.pointerType === "touch" && !event.isPrimary)) return;
                      const measured = barRef.current ? Math.max(1, barRef.current.getBoundingClientRect().width - 4) : barWidthRef.current;
                      if (measured <= 0) return;
                      barWidthRef.current = measured;
                      event.preventDefault();
                      event.currentTarget.setPointerCapture(event.pointerId);
                      dragRef.current = { index, pointerId: event.pointerId, startX: event.clientX, startLeftPct: leftPct, startRightPct: rightPct, barWidth: measured, barTotal, lastLeft: Math.round(leftPct), lastRight: Math.round(rightPct) };
                      setDragBarWidth(measured);
                      setDraggingIdx(index);
                      event.currentTarget.focus({ preventScroll: true });
                    }}
                    onPointerMove={onMove} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
                    onKeyDown={(event) => {
                      if (readOnly) return;
                      const step = event.shiftKey ? 5 : 1;
                      let candidate: number | null = null;
                      if (event.key === "ArrowLeft" || event.key === "ArrowDown") candidate = Math.round(leftPct) - step;
                      else if (event.key === "ArrowRight" || event.key === "ArrowUp") candidate = Math.round(leftPct) + step;
                      else if (event.key === "Home") candidate = lo;
                      else if (event.key === "End") candidate = hi;
                      if (candidate === null) return;
                      event.preventDefault();
                      const { left: nextLeft, right: nextRight } = clampPairSplit(leftPct, rightPct, candidate);
                      if (nextLeft !== Math.round(leftPct) || nextRight !== Math.round(rightPct)) store.rebalancePair(left.id, right.id, nextLeft, nextRight, true);
                    }}
                  >
                    <span aria-hidden="true" className={`pointer-events-none h-3 w-[3px] rounded-full transition-[transform,background-color,box-shadow] duration-150 ease-[var(--ease-tactile)] motion-reduce:transition-none ${isDragging ? "scale-x-[1.6] scale-y-[1.15] bg-[var(--surface)] ring-1 ring-[var(--focus-ring-edge)] shadow-[var(--shadow-thumb)]" : "bg-[var(--surface)]/90 ring-1 ring-[var(--line-strong)] [@media(hover:hover)]:group-hover:scale-x-[1.4] [@media(hover:hover)]:group-hover:scale-y-[1.1] [@media(hover:hover)]:group-hover:bg-[var(--surface)] [@media(hover:hover)]:group-hover:shadow-[var(--shadow-thumb)] group-focus-visible:scale-x-[1.4] group-focus-visible:scale-y-[1.1] group-focus-visible:bg-[var(--surface)] group-focus-visible:ring-[var(--focus-ring-edge)]"}`} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      {presetsMounted ? (
        <div data-state={showPresets ? "open" : "closed"}
          className={`flex flex-wrap items-center gap-1.5 ${exitCls} ${showPresets ? "opacity-100 scale-100" : "pointer-events-none opacity-0 scale-95"}`}>
          <button type="button" data-testid="budget-preset-equal" disabled={readOnly || !showPresets} tabIndex={showPresets ? 0 : -1}
            onClick={() => store.applyPreset("equal")} className={pillHit}>
            <span className="inline-flex items-center rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] px-2.5 py-1 text-[12px] font-medium leading-4 text-[var(--fg-muted)] transition-colors duration-150 motion-reduce:transition-none [@media(hover:hover)]:group-hover:border-[color:var(--line-strong)] [@media(hover:hover)]:group-hover:text-[var(--fg)]">
              {fr ? "Égal" : "Equal"}
            </span>
          </button>
          {preset503020Mounted ? (
            <button type="button" data-testid="budget-preset-503020" data-state={show503020 ? "open" : "closed"}
              disabled={readOnly || !show503020 || !showPresets} tabIndex={show503020 && showPresets ? 0 : -1} aria-hidden={!show503020}
              onClick={() => store.applyPreset("50-30-20")}
              className={`${pillHit} ${exitCls} ${show503020 ? "opacity-100 scale-100" : "pointer-events-none opacity-0 scale-95"}`}>
              <span className="inline-flex items-center rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] px-2.5 py-1 text-[12px] font-medium leading-4 text-[var(--fg-muted)] transition-colors duration-150 motion-reduce:transition-none [@media(hover:hover)]:group-hover:border-[color:var(--line-strong)] [@media(hover:hover)]:group-hover:text-[var(--fg)]">
                50/30/20
              </span>
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
});
