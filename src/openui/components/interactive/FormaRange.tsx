import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { clamp } from "../../format";

export interface FormaRangeProps {
  min: number;
  max: number;
  step: number;
  value: number;
  ariaLabel: string;
  ariaValuetext?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

/** Settle transition is 140ms; keep data-settling this long before clearing. */
const SETTLE_CLEAR_MS = 160;

/**
 * Hold-to-Lens slider: the thumb morphs into a rim-lit glass capsule while
 * held. During a drag the visual (carrier translate3d + fill scaleX) tracks
 * the CONTINUOUS pointer ratio from a rect cached on pointerdown — direct
 * DOM writes only, zero setState per move, zero layout reads per move —
 * while the native input keeps emitting the step-snapped business value.
 * On release / click / keyboard steps the visual glides 140ms to the exact
 * snapped position (data-settling), so coarse steps never teleport.
 */
export const FormaRange = memo(function FormaRange({
  min,
  max,
  step,
  value,
  ariaLabel,
  ariaValuetext,
  disabled,
  onChange,
}: FormaRangeProps) {
  const [dragging, setDragging] = useState(false);
  const [settling, setSettling] = useState(false);
  const ratio = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;

  const inputRef = useRef<HTMLInputElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const carrierRef = useRef<HTMLDivElement | null>(null);
  const rectRef = useRef<{ left: number; width: number } | null>(null);
  const continuousRef = useRef<number | null>(null);
  const settleTargetRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const settlingRef = useRef(false);
  const ratioRef = useRef(ratio);
  ratioRef.current = ratio;
  const minRef = useRef(min);
  minRef.current = min;
  const maxRef = useRef(max);
  maxRef.current = max;
  const disabledRef = useRef(disabled ?? false);
  disabledRef.current = disabled ?? false;

  const writeVisual = (visualRatio: number) => {
    if (fillRef.current) {
      fillRef.current.style.transform = `scaleX(${visualRatio})`;
    }
    if (carrierRef.current) {
      carrierRef.current.style.transform = `translate3d(${visualRatio * 100}%, 0, 0)`;
    }
  };

  const clearSettleTimer = () => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  };

  const enableSettling = () => {
    settlingRef.current = true;
    setSettling(true);
  };

  /** Exact snapped ratio from the native input, authoritative at release. */
  const snappedRatioFromInput = (): number => {
    const lo = minRef.current;
    const hi = maxRef.current;
    if (hi <= lo) return 0;
    const raw = inputRef.current ? Number(inputRef.current.value) : Number.NaN;
    const base = Number.isFinite(raw) ? raw : lo + ratioRef.current * (hi - lo);
    return clamp((base - lo) / (hi - lo), 0, 1);
  };

  const endDrag = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    settleTargetRef.current = snappedRatioFromInput();
    enableSettling();
    setDragging(false);
  };

  const handlePointerMove = (clientX: number) => {
    if (!draggingRef.current || disabledRef.current) return;
    const rect = rectRef.current;
    if (!rect || rect.width <= 0) return;
    // First movement = a drag (not a click): drop the settle transition so
    // tracking stays at 0ms lag from here on. One state toggle per drag.
    if (settlingRef.current) {
      settlingRef.current = false;
      setSettling(false);
    }
    const pointerRatio = clamp((clientX - rect.left) / rect.width, 0, 1);
    continuousRef.current = pointerRatio;
    writeVisual(pointerRatio);
  };

  const handlePointerDown = () => {
    if (disabledRef.current) return;
    clearSettleTimer();
    // Rail box (inset 9px like the native thumb travel), not the full-width
    // track/fill box, so the finger ratio maps 1:1 onto the carrier %.
    const source = carrierRef.current?.parentElement ?? trackRef.current ?? inputRef.current;
    if (source) {
      const rect = source.getBoundingClientRect();
      rectRef.current = { left: rect.left, width: rect.width };
    }
    continuousRef.current = null;
    settleTargetRef.current = null;
    draggingRef.current = true;
    setDragging(true);
    // Pre-arm the glide so a direct track click (no move) animates instead
    // of teleporting; removed on the first pointermove of a real drag.
    enableSettling();
  };

  const handleKeyDown = (key: string) => {
    if (disabledRef.current) return;
    const isArrow =
      key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown";
    const isStepKey = isArrow || key === "Home" || key === "End" || key === "PageUp" || key === "PageDown";
    if (!isStepKey) return;
    clearSettleTimer();
    continuousRef.current = null;
    settleTargetRef.current = null;
    if (isArrow) {
      draggingRef.current = true;
      setDragging(true);
    }
    enableSettling();
  };

  // Safety + tracking: while held, follow the pointer even outside the
  // input (cached rect only), and never stick stretched on release-off.
  useEffect(() => {
    if (!dragging) return;
    const onMove = (event: PointerEvent) => handlePointerMove(event.clientX);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    window.addEventListener("blur", endDrag);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("pointercancel", endDrag);
      window.removeEventListener("blur", endDrag);
    };
  }, [dragging]);

  // A render triggered by a snapped step re-styles the snapped ratio;
  // re-apply the continuous visual post-commit (pre-paint) while dragging.
  useLayoutEffect(() => {
    if (dragging && !settlingRef.current && continuousRef.current !== null) {
      writeVisual(continuousRef.current);
    }
  });

  // Released (or keyboard step finished): glide to the exact snapped
  // target under the data-settling transition, then disarm it.
  useLayoutEffect(() => {
    if (dragging || !settling) return;
    if (settleTargetRef.current !== null) {
      writeVisual(settleTargetRef.current);
      settleTargetRef.current = null;
    }
    continuousRef.current = null;
    clearSettleTimer();
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = null;
      settlingRef.current = false;
      setSettling(false);
    }, SETTLE_CLEAR_MS);
    return () => {
      clearSettleTimer();
    };
  }, [dragging, settling]);

  // External value change (Balance 100%, preset, patch): arm the 140ms settle
  // transition so fill + carrier glide instead of teleporting. Own drags and
  // keyboard steps already manage settling themselves (draggingRef guard), and
  // the first post-mount run is a no-op (prev === value), StrictMode-safe.
  const prevValueRef = useRef(value);
  useEffect(() => {
    const prev = prevValueRef.current;
    prevValueRef.current = value;
    if (prev === value || draggingRef.current || settlingRef.current) return;
    clearSettleTimer();
    continuousRef.current = null;
    settleTargetRef.current = null;
    enableSettling();
  }, [value]);

  useEffect(
    () => () => {
      clearSettleTimer();
    },
    [],
  );

  return (
    <div
      className="forma-range-wrap"
      data-dragging={dragging ? "true" : "false"}
      data-settling={settling ? "true" : "false"}
      data-disabled={disabled ? "true" : "false"}
      data-testid="forma-range"
    >
      <input
        ref={inputRef}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-valuetext={ariaValuetext}
        onPointerDown={handlePointerDown}
        onPointerMove={(event) => handlePointerMove(event.clientX)}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={(event) => handleKeyDown(event.key)}
        onKeyUp={endDrag}
        onBlur={endDrag}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        className="forma-range-input"
      />
      <div aria-hidden="true" className="forma-range-visual">
        <div ref={trackRef} className="forma-range-track">
          <div ref={fillRef} className="forma-range-fill" style={{ transform: `scaleX(${ratio})` }} />
        </div>
        <div className="forma-range-rail">
          <div
            ref={carrierRef}
            className="forma-range-carrier"
            style={{ transform: `translate3d(${ratio * 100}%, 0, 0)` }}
          >
            <span data-testid="forma-range-thumb" className="forma-range-thumb" />
          </div>
        </div>
      </div>
    </div>
  );
});
