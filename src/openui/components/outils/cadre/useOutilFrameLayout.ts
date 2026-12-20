/* Viewport tracking, unscaled natural-box measurement, GPU scale styles, and FLIP zoom animation. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { EASE, clamp, prefersReduced } from "./outilKit";
import {
  computeEffectiveOutilZoom, computeOutilBudgetBox, createFrameResizeScheduler,
  measureOutilBox, type OutilBudgetBox,
} from "./outilFrameHelpers";
import type { DrawState } from "./traitDrawEngine";

export interface OutilFrameLayout {
  readonly budgetBox: OutilBudgetBox;
  readonly fitScale: number;
  readonly isScaled: boolean;
  readonly sizerStyle: CSSProperties | undefined;
  readonly objStyle: CSSProperties | undefined;
  readonly capturePrevBox: () => void;
}

/** Tracks viewport budget, unscaled natural size, GPU scale transform, and FLIP resize transitions. */
export function useOutilFrameLayout(
  scale: number,
  scaleIdx: number,
  shownCollapsed: boolean,
  drawState: DrawState,
  frameRef: RefObject<HTMLDivElement | null>,
  stageRef: RefObject<HTMLDivElement | null>,
  objRef: RefObject<HTMLDivElement | null>,
): OutilFrameLayout {
  const [viewport, setViewport] = useState(() => (
    typeof window === "undefined" ? { w: 1440, h: 900 } : { w: window.innerWidth, h: window.innerHeight }
  ));
  const [fitScale, setFitScale] = useState(1);
  const [naturalBox, setNaturalBox] = useState<{ w: number; h: number } | null>(null);

  const prevBoxRef = useRef<{ w: number; h: number } | null>(null);
  const flipAnimRef = useRef<Animation | null>(null);
  const fitScaleRef = useRef(fitScale); fitScaleRef.current = fitScale;
  const naturalBoxRef = useRef(naturalBox); naturalBoxRef.current = naturalBox;
  const drawStateRef = useRef(drawState); drawStateRef.current = drawState;

  useEffect(() => () => { flipAnimRef.current?.cancel(); flipAnimRef.current = null; }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const scheduler = createFrameResizeScheduler(() => {
      setViewport((prev) => {
        const w = window.innerWidth, h = window.innerHeight;
        return prev.w === w && prev.h === h ? prev : { w, h };
      });
    });
    window.addEventListener("resize", scheduler.schedule);
    return () => { scheduler.cancel(); window.removeEventListener("resize", scheduler.schedule); };
  }, []);

  const budgetBox = computeOutilBudgetBox(viewport.w, viewport.h, scale);

  useLayoutEffect(() => {
    const stageEl = stageRef.current, objEl = objRef.current;
    if (shownCollapsed || !stageEl || !objEl) return;
    const measureFit = () => {
      if (!stageEl.isConnected || !objEl.isConnected || drawStateRef.current === "drawing") return;
      const { nw, nh, fitScale: nextFit } = measureOutilBox(frameRef.current, stageEl, objEl, budgetBox, viewport.w, scale);
      const prevNat = naturalBoxRef.current;
      if (nw > 0 && nh > 0 && (!prevNat || Math.abs(prevNat.w - nw) > 0.5 || Math.abs(prevNat.h - nh) > 0.5)) {
        setNaturalBox({ w: nw, h: nh });
      }
      const eps = drawStateRef.current === "drawn" ? 0.025 : 0.008;
      if (Math.abs(nextFit - fitScaleRef.current) > eps) {
        const rect = frameRef.current?.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.height > 0 && drawStateRef.current === "drawn") prevBoxRef.current = { w: rect.width, h: rect.height };
        setFitScale(nextFit);
      }
    };
    measureFit();
    if (typeof ResizeObserver === "undefined") return;
    const scheduler = createFrameResizeScheduler(measureFit);
    const ro = new ResizeObserver(scheduler.schedule);
    ro.observe(stageEl); ro.observe(objEl);
    return () => { scheduler.cancel(); ro.disconnect(); };
  }, [shownCollapsed, viewport.w, viewport.h, scale, budgetBox.maxWidth, budgetBox.maxHeight, drawState, frameRef, stageRef, objRef]);

  useLayoutEffect(() => {
    const frameEl = frameRef.current, prev = prevBoxRef.current;
    prevBoxRef.current = null;
    if (!frameEl || !prev || prefersReduced() || typeof frameEl.animate !== "function") return;
    const next = frameEl.getBoundingClientRect();
    if (next.width <= 0 || next.height <= 0) return;
    flipAnimRef.current?.cancel();
    flipAnimRef.current = frameEl.animate(
      [{ transform: `scale(${clamp(prev.w / next.width, 0.5, 1.8).toFixed(4)}, ${clamp(prev.h / next.height, 0.5, 1.8).toFixed(4)})` }, { transform: "scale(1, 1)" }],
      { duration: 240, easing: EASE.morph },
    );
  }, [scaleIdx, fitScale, frameRef]);

  const capturePrevBox = useCallback(() => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) prevBoxRef.current = { w: rect.width, h: rect.height };
  }, [frameRef]);

  const effectiveScale = computeEffectiveOutilZoom(scale, fitScale);
  const isScaled = naturalBox !== null && Math.abs(effectiveScale - 1) > 0.001;
  const sizerStyle: CSSProperties | undefined = isScaled
    ? { width: `${Math.ceil(naturalBox.w * effectiveScale)}px`, height: `${Math.ceil(naturalBox.h * effectiveScale)}px` }
    : undefined;
  const objStyle: CSSProperties | undefined = isScaled
    ? { transform: `scale(${effectiveScale.toFixed(4)})` }
    : undefined;

  return { budgetBox, fitScale, isScaled, sizerStyle, objStyle, capturePrevBox };
}
