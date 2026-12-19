import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { clamp } from "../../format";
import { FormaRangeVisual } from "./FormaRangeVisual";
import { createThumbStretch, watchRangePointer } from "./formaRangePointer";
import type { RangeTransaction } from "./formaRangeTransaction";
import { applyMagneticDetent, computeFineRatio, normalizeRangeMarks, snapRatioToDomain, type FormaRangeMark } from "./formaRangeMath";

export type { FormaRangeMark, FormaRangeMarkKind } from "./formaRangeMath";

export interface FormaRangeProps {
  min: number; max: number; step: number; value: number;
  ariaLabel: string; ariaValuetext?: string; disabled?: boolean;
  defaultValue?: number; showOriginMark?: boolean; marks?: readonly FormaRangeMark[];
  previewValue?: number | null; marksDimmed?: boolean;
  onChange: (value: number) => void;
  beginGesture?: (invalidated: (value: number | null) => void) => RangeTransaction | null;
}

const SETTLE_CLEAR_MS = 160;
const TRANSACTION_SETTLE_MS = 280;
interface HeldPointer {
  transaction: RangeTransaction | null;
  before: number;
  value: number;
  offset: number;
  stop: () => void;
}

/**
 * Hold-to-Lens pro-instrument slider: unified 120Hz pointer-capture engine for both
 * transactional and direct sliders, Shift-drag 5x fine-tuning, double-click / Alt+click
 * baseline reset, and zero-reset commit semantics on release/lostpointercapture/blur.
 */
export const FormaRange = memo(function FormaRange({
  min, max, step, value, ariaLabel, ariaValuetext, disabled, defaultValue, showOriginMark = true, marks, previewValue, marksDimmed = false, onChange, beginGesture,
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
    () => normalizeRangeMarks(min, max, marks, defaultValue, value, step, showOriginMark),
    [min, max, marks, defaultValue, value, step, showOriginMark],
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
  const detentActiveRef = useRef(false);
  const held = useRef<HeldPointer | null>(null);
  const settlingRef = useRef(false);
  const fineAnchorRef = useRef<{ clientX: number; ratio: number } | null>(null);
  const stretchRef = useRef<ReturnType<typeof createThumbStretch> | null>(null);
  const stretch = (stretchRef.current ??= createThumbStretch());
  const lastEmittedRef = useRef(value);
  lastEmittedRef.current = value;

  const live = useRef({ min, max, step, ratio, disabled: disabled ?? false, defaultValue, marks: normalizedMarks, onChange });
  live.current = { min, max, step, ratio, disabled: disabled ?? false, defaultValue, marks: normalizedMarks, onChange };

  const ratioForDomain = (domainValue: number | null): number => {
    const { min: lo, max: hi, ratio: fallback } = live.current;
    if (domainValue === null || !Number.isFinite(domainValue) || hi <= lo) return fallback;
    return clamp((domainValue - lo) / (hi - lo), 0, 1);
  };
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
      if (held.current.transaction) held.current.transaction.preview(next);
      else live.current.onChange(next);
    } else {
      live.current.onChange(next);
    }
  };

  const endDrag = (target?: number) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    stretch.reset(carrierRef.current);
    fineAnchorRef.current = null;
    setFineActive(false);
    detentActiveRef.current = false;
    setDetentActive(false);
    settleTargetRef.current = target ?? ratioForDomain(lastEmittedRef.current);
    enableSettling();
    setDragging(false);
  };

  const finishPointer = (kind: "release" | "cancel" | "external", replacement: number | null = null) => {
    const active = held.current;
    if (!active) return;
    held.current = null;
    active.stop();
    if (kind === "release") {
      active.transaction?.commit();
    } else if (kind === "cancel") {
      if (active.transaction) active.transaction.cancel();
      else if (!Object.is(active.value, active.before)) {
        lastEmittedRef.current = active.before;
        live.current.onChange(active.before);
      }
    }
    const exact = kind === "release" ? active.value : kind === "cancel" ? active.before : replacement;
    endDrag(ratioForDomain(exact));
  };

  const resetToDefault = () => {
    const { disabled: off, defaultValue: origin, min: lo, max: hi } = live.current;
    if (off || origin === undefined || !Number.isFinite(origin)) return;
    const clamped = clamp(origin, lo, hi);
    clearSettleTimer();
    continuousRef.current = null;
    settleTargetRef.current = ratioForDomain(clamped);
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
        setFineActive(true);
      }
      const nextRatio = computeFineRatio(fineAnchorRef.current.ratio, fineAnchorRef.current.clientX, clientX, rect.width);
      continuousRef.current = nextRatio;
      writeVisual(nextRatio);
      emitDomain(snapRatioToDomain(nextRatio, lo, hi, st, true));
      return;
    }
    if (fineAnchorRef.current) { fineAnchorRef.current = null; setFineActive(false); }
    const rawRatio = clamp((clientX - (held.current?.offset ?? 0) - rect.left) / rect.width, 0, 1);
    const detented = applyMagneticDetent(rawRatio, activeMarks);
    continuousRef.current = detented.ratio;
    stretch.sample(carrierRef.current, clientX);
    writeVisual(detented.ratio);
    const snapped = Boolean(detented.snappedMark);
    if (snapped !== detentActiveRef.current) { detentActiveRef.current = snapped; setDetentActive(snapped); }
    emitDomain(snapRatioToDomain(detented.ratio, lo, hi, st, false));
  };

  const handlePointerEvent = (event: PointerEvent | React.PointerEvent<HTMLInputElement>) => {
    const native = "nativeEvent" in event ? event.nativeEvent : event;
    const coalesced = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : null;
    const latest = coalesced && coalesced.length > 0 ? coalesced[coalesced.length - 1]! : native;
    processPointer(latest.clientX, latest.shiftKey);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLInputElement>) => {
    if (live.current.disabled) return;
    if (event.button !== 0 || held.current || (event.pointerType === "touch" && !event.isPrimary)) {
      event.preventDefault();
      return;
    }
    if (event.altKey && live.current.defaultValue !== undefined) {
      event.preventDefault();
      resetToDefault();
      return;
    }
    clearSettleTimer();
    const source = carrierRef.current?.parentElement ?? trackRef.current ?? inputRef.current;
    if (!source) return;
    const rect = source.getBoundingClientRect();
    rectRef.current = { left: rect.left, width: rect.width };
    if (rect.width <= 0) return;

    event.preventDefault();
    const transaction = beginGesture ? beginGesture((next) => finishPointer("external", next)) : null;
    if (beginGesture && !transaction) return;

    const before = lastEmittedRef.current;
    const distance = event.clientX - (rect.left + rect.width * live.current.ratio);
    const jumpToTrack = Math.abs(distance) > 9;
    held.current = {
      transaction,
      before,
      value: before,
      offset: jumpToTrack ? 0 : distance,
      stop: watchRangePointer(event.currentTarget, event.nativeEvent, handlePointerEvent, finishPointer),
    };
    continuousRef.current = null;
    settleTargetRef.current = null;
    fineAnchorRef.current = null;
    draggingRef.current = true;
    setDragging(true);
    enableSettling();
    event.currentTarget.focus({ preventScroll: true });
    if (jumpToTrack && held.current) handlePointerEvent(event);
  };

  const handleKeyDown = (key: string) => {
    if (live.current.disabled) return;
    const isArrow = key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";
    if (!isArrow && key !== "Home" && key !== "End" && key !== "PageUp" && key !== "PageDown") return;
    if (held.current) finishPointer("release");
    clearSettleTimer(); continuousRef.current = null; settleTargetRef.current = null;
    if (isArrow) { draggingRef.current = true; setDragging(true); }
    enableSettling();
  };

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
    active?.transaction?.abandon();
  }, []);

  useLayoutEffect(() => { if (held.current && disabled) finishPointer("release"); });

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
        onPointerDown={handlePointerDown}
        onDoubleClick={resetToDefault}
        onKeyDown={(event) => handleKeyDown(event.key)}
        onKeyUp={() => { if (!held.current) endDrag(); }}
        onBlur={() => { if (held.current) finishPointer("release"); else endDrag(); }}
        onChange={(event) => {
          if (!held.current) emitDomain(Number(event.currentTarget.value));
        }}
        style={{ touchAction: "none" }}
        className="forma-range-input"
      />
      <FormaRangeVisual ratio={ratio} preview={previewRatio} marks={normalizedMarks} dimmed={marksDimmed}
        track={trackRef} fill={fillRef} carrier={carrierRef} />
    </div>
  );
});
