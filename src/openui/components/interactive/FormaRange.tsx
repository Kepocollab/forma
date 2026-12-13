import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { clamp } from "../../format";
import { FormaRangeVisual } from "./FormaRangeVisual";
import { createThumbStretch, rangeTouchBlocked, watchRangePointer } from "./formaRangePointer";
import type { RangeTransaction } from "./formaRangeTransaction";
import { applyMagneticDetent, computeFineRatio, normalizeRangeMarks, snapRatioToDomain, type FormaRangeMark } from "./formaRangeMath";

export type { FormaRangeMark, FormaRangeMarkKind } from "./formaRangeMath";

export interface FormaRangeProps {
  min: number; max: number; step: number; value: number;
  ariaLabel: string; ariaValuetext?: string; disabled?: boolean;
  defaultValue?: number; marks?: readonly FormaRangeMark[];
  previewValue?: number | null; marksDimmed?: boolean;
  onChange: (value: number) => void;
  beginGesture?: (invalidated: (value: number | null) => void) => RangeTransaction | null;
}

const SETTLE_CLEAR_MS = 160;
const TRANSACTION_SETTLE_MS = 280;
interface HeldPointer {
  transaction: RangeTransaction;
  before: number;
  value: number;
  offset: number;
  stop: () => void;
}

/**
 * Hold-to-Lens pro-instrument slider: 240Hz coalesced direct-DOM tracking (zero
 * setState/layout reads per move), Shift-drag 5x fine-tuning, double-click / Alt+click
 * baseline reset, and scented track detents (origin, target, tipping points).
 */
export const FormaRange = memo(function FormaRange({
  min, max, step, value, ariaLabel, ariaValuetext, disabled, defaultValue, marks, previewValue, marksDimmed = false, onChange, beginGesture,
}: FormaRangeProps) {
  const transactional = Boolean(beginGesture);
  const [dragging, setDragging] = useState(false);
  const [settling, setSettling] = useState(false);
  const [fineActive, setFineActive] = useState(false);
  const [detentActive, setDetentActive] = useState(false);
  const ratio = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;
  const previewRatio =
    typeof previewValue === "number" && Number.isFinite(previewValue) && max > min && Math.abs(previewValue - value) >= Math.max(step * 0.4, 1)
      ? clamp((previewValue - min) / (max - min), 0, 1)
      : null;
  const normalizedMarks = useMemo(
    () => normalizeRangeMarks(min, max, marks, defaultValue, value, step),
    [min, max, marks, defaultValue, value, step],
  );

  const inputRef = useRef<HTMLInputElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const carrierRef = useRef<HTMLDivElement | null>(null);
  const rectRef = useRef<{ left: number; width: number } | null>(null);
  const continuousRef = useRef<number | null>(null);
  const settleTargetRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const held = useRef<HeldPointer | null>(null);
  const settlingRef = useRef(false);
  const fineAnchorRef = useRef<{ clientX: number; ratio: number } | null>(null);
  const suppressNativeRef = useRef(false);
  const stretchRef = useRef<ReturnType<typeof createThumbStretch> | null>(null);
  const stretch = (stretchRef.current ??= createThumbStretch());
  const lastEmittedRef = useRef(value);
  lastEmittedRef.current = value;

  const live = useRef({ min, max, step, ratio, disabled: disabled ?? false, defaultValue, marks: normalizedMarks, onChange });
  live.current = { min, max, step, ratio, disabled: disabled ?? false, defaultValue, marks: normalizedMarks, onChange };

  const writeVisual = (r: number) => {
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${r})`;
    if (carrierRef.current) carrierRef.current.style.transform = `translate3d(${r * 100}%, 0, 0)`;
  };
  const clearSettleTimer = () => {
    if (settleTimerRef.current !== null) { window.clearTimeout(settleTimerRef.current); settleTimerRef.current = null; }
  };
  const enableSettling = () => { settlingRef.current = true; setSettling(true); };
  const emitDomain = (next: number) => {
    if (next === lastEmittedRef.current) return;
    lastEmittedRef.current = next;
    if (held.current) {
      held.current.value = next;
      held.current.transaction.preview(next);
    } else live.current.onChange(next);
  };

  const snappedRatioFromInput = (): number => {
    const { min: lo, max: hi, ratio: curRatio } = live.current;
    if (hi <= lo) return 0;
    if (suppressNativeRef.current) return clamp((lastEmittedRef.current - lo) / (hi - lo), 0, 1);
    const raw = inputRef.current ? Number(inputRef.current.value) : Number.NaN;
    const base = Number.isFinite(raw) ? raw : lo + curRatio * (hi - lo);
    return clamp((base - lo) / (hi - lo), 0, 1);
  };

  const endDrag = (target?: number) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    stretch.reset(carrierRef.current);
    fineAnchorRef.current = null;
    setFineActive(false);
    setDetentActive(false);
    settleTargetRef.current = target ?? snappedRatioFromInput();
    suppressNativeRef.current = false;
    enableSettling();
    setDragging(false);
  };

  const finishPointer = (kind: "release" | "cancel" | "external", replacement: number | null = null) => {
    const active = held.current;
    if (!active) return;
    held.current = null;
    active.stop();
    if (kind === "release") active.transaction.commit();
    else if (kind === "cancel") active.transaction.cancel();
    const { min: lo, max: hi, ratio: current } = live.current;
    const exact = kind === "release" ? active.value : kind === "cancel" ? active.before : replacement;
    const next = exact !== null && hi > lo ? clamp((exact - lo) / (hi - lo), 0, 1) : current;
    endDrag(next);
  };

  const resetToDefault = () => {
    const { disabled: off, defaultValue: origin, min: lo, max: hi } = live.current;
    if (off || origin === undefined || !Number.isFinite(origin)) return;
    const clamped = clamp(origin, lo, hi);
    clearSettleTimer();
    continuousRef.current = null;
    settleTargetRef.current = hi > lo ? (clamped - lo) / (hi - lo) : 0;
    enableSettling();
    emitDomain(clamped);
  };

  const processPointer = (clientX: number, shiftKey: boolean) => {
    const { disabled: off, min: lo, max: hi, step: st, ratio: curRatio, marks: activeMarks } = live.current;
    if (!draggingRef.current || off) return;
    const rect = rectRef.current;
    if (!rect || rect.width <= 0) return;
    if (settlingRef.current) { settlingRef.current = false; setSettling(false); }
    if (shiftKey) {
      if (!fineAnchorRef.current) {
        fineAnchorRef.current = { clientX, ratio: continuousRef.current ?? curRatio };
        suppressNativeRef.current = true;
        setFineActive(true);
      }
      const nextRatio = computeFineRatio(fineAnchorRef.current.ratio, fineAnchorRef.current.clientX, clientX, rect.width);
      continuousRef.current = nextRatio;
      writeVisual(nextRatio);
      emitDomain(snapRatioToDomain(nextRatio, lo, hi, st, true));
      return;
    }
    if (fineAnchorRef.current) { fineAnchorRef.current = null; suppressNativeRef.current = false; setFineActive(false); }
    const rawRatio = clamp((clientX - (held.current?.offset ?? 0) - rect.left) / rect.width, 0, 1);
    const detented = applyMagneticDetent(rawRatio, activeMarks);
    continuousRef.current = detented.ratio;
    stretch.sample(carrierRef.current, clientX);
    writeVisual(detented.ratio);
    if (detented.snappedMark) {
      if (!detentActive) setDetentActive(true);
      suppressNativeRef.current = true;
      emitDomain(snapRatioToDomain(detented.ratio, lo, hi, st, false));
    } else {
      if (detentActive) setDetentActive(false);
      suppressNativeRef.current = false;
      if (held.current) emitDomain(snapRatioToDomain(detented.ratio, lo, hi, st));
    }
  };

  const handlePointerEvent = (event: PointerEvent | React.PointerEvent<HTMLInputElement>) => {
    const native = "nativeEvent" in event ? event.nativeEvent : event;
    const coalesced = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : null;
    const latest = coalesced && coalesced.length > 0 ? coalesced[coalesced.length - 1]! : native;
    processPointer(latest.clientX, latest.shiftKey);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLInputElement>) => {
    if (live.current.disabled) return;
    if (beginGesture && (event.button !== 0 || held.current || event.pointerType === "touch" && (!event.isPrimary || rangeTouchBlocked(event.currentTarget)))) {
      event.preventDefault(); return;
    }
    if (event.altKey && live.current.defaultValue !== undefined) { event.preventDefault(); resetToDefault(); return; }
    clearSettleTimer();
    const source = carrierRef.current?.parentElement ?? trackRef.current ?? inputRef.current;
    if (source) { const rect = source.getBoundingClientRect(); rectRef.current = { left: rect.left, width: rect.width }; }
    let jumpToTrack = false;
    if (beginGesture) {
      // Keep native keyboard input, but prevent a native drag from continuing after Escape.
      event.preventDefault();
      const rect = rectRef.current;
      if (!rect || rect.width <= 0) return;
      const token = beginGesture(next => finishPointer("external", next));
      if (!token) return;
      const before = lastEmittedRef.current;
      const distance = event.clientX - (rect.left + rect.width * live.current.ratio);
      jumpToTrack = Math.abs(distance) > 9;
      held.current = {
        transaction: token, before, value: before, offset: jumpToTrack ? 0 : distance,
        stop: watchRangePointer(event.currentTarget, event.nativeEvent, handlePointerEvent, finishPointer),
      };
    }
    continuousRef.current = null; settleTargetRef.current = null; fineAnchorRef.current = null; suppressNativeRef.current = false;
    draggingRef.current = true; setDragging(true); enableSettling();
    if (held.current) {
      event.currentTarget.focus({ preventScroll: true });
      if (jumpToTrack && held.current) handlePointerEvent(event);
    }
  };

  const handleKeyDown = (key: string) => {
    if (live.current.disabled) return;
    const isArrow = key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";
    if (!isArrow && key !== "Home" && key !== "End" && key !== "PageUp" && key !== "PageDown") return;
    if (held.current) finishPointer("cancel");
    clearSettleTimer(); continuousRef.current = null; settleTargetRef.current = null;
    if (isArrow) { draggingRef.current = true; setDragging(true); }
    enableSettling();
  };

  useEffect(() => {
    if (!dragging || transactional) return;
    const onMove = (event: PointerEvent) => handlePointerEvent(event);
    window.addEventListener("pointermove", onMove);
    const finish = () => endDrag();
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", finish);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", finish);
    };
  }, [dragging, transactional]);

  useLayoutEffect(() => {
    if (dragging && !settlingRef.current && continuousRef.current !== null) writeVisual(continuousRef.current);
  });

  useLayoutEffect(() => {
    if (dragging || !settling) return;
    if (settleTargetRef.current !== null) { writeVisual(settleTargetRef.current); settleTargetRef.current = null; }
    continuousRef.current = null;
    clearSettleTimer();
    settleTimerRef.current = window.setTimeout(() => { settleTimerRef.current = null; settlingRef.current = false; setSettling(false); }, transactional ? TRANSACTION_SETTLE_MS : SETTLE_CLEAR_MS);
    return () => { clearSettleTimer(); };
  }, [dragging, settling, transactional]);

  const prevValueRef = useRef(value);
  useEffect(() => {
    const prev = prevValueRef.current;
    prevValueRef.current = value;
    if (prev === value || draggingRef.current || settlingRef.current) return;
    clearSettleTimer(); continuousRef.current = null; settleTargetRef.current = null; enableSettling();
  }, [value]);

  useEffect(() => () => {
    clearSettleTimer();
    const active = held.current;
    held.current = null;
    active?.stop();
    active?.transaction.cancel();
  }, []);

  useLayoutEffect(() => { if (held.current && (!beginGesture || disabled)) finishPointer("cancel"); });

  return (
    <div
      className="forma-range-wrap"
      data-dragging={dragging ? "true" : "false"}
      data-settling={settling ? "true" : "false"}
      data-fine={fineActive ? "true" : "false"}
      data-detent={detentActive ? "true" : "false"}
      data-disabled={disabled ? "true" : "false"}
      data-testid="forma-range"
    >
      <input
        ref={inputRef}
        type="range" min={min} max={max} step={step} value={value} disabled={disabled}
        aria-label={ariaLabel} aria-valuetext={ariaValuetext}
        onPointerDown={handlePointerDown} onPointerMove={beginGesture ? undefined : handlePointerEvent}
        onPointerUp={beginGesture ? undefined : () => endDrag()} onPointerCancel={beginGesture ? undefined : () => endDrag()}
        onDoubleClick={resetToDefault}
        onKeyDown={(event) => handleKeyDown(event.key)}
        onKeyUp={() => { if (!held.current) endDrag(); }}
        onBlur={() => { if (held.current) finishPointer("cancel"); else endDrag(); }}
        onChange={(event) => {
          if (transactional && rangeTouchBlocked(event.currentTarget)) {
            event.currentTarget.value = String(lastEmittedRef.current);
          } else if (!suppressNativeRef.current && !held.current) emitDomain(Number(event.currentTarget.value));
        }}
        style={beginGesture ? { touchAction: "pan-y pinch-zoom" } : undefined}
        className="forma-range-input"
      />
      <FormaRangeVisual ratio={ratio} preview={previewRatio} marks={normalizedMarks} dimmed={marksDimmed}
        track={trackRef} fill={fillRef} carrier={carrierRef} />
    </div>
  );
});
