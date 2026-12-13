import { PLOT_B, PLOT_T, projectionPaths } from "./projectionMath";
import { niceTickValue, pointAtFraction, type LiquidFrame } from "./projectionLiquid";
import { compactAmount } from "./projectionFormat";

export interface ProjectionDomRefs {
  primaryPath: SVGPathElement | null;
  primaryGlowPath: SVGPathElement | null;
  basePath: SVGPathElement | null;
  areaPath: SVGPathElement | null;
  posBand: SVGPathElement | null;
  negBand: SVGPathElement | null;
  targetLine: SVGLineElement | null;
  targetHitGroup: SVGGElement | null;
  targetHitLine: SVGLineElement | null;
  zeroLine: SVGLineElement | null;
  breakEvenGroup: SVGGElement | null;
  breakEvenLine: SVGLineElement | null;
  endDot: SVGEllipseElement | null;
  endHalo: SVGEllipseElement | null;
  cursorLine: SVGLineElement | null;
  cursorDot: SVGEllipseElement | null;
  cursorHalo: SVGEllipseElement | null;
  baseCursorDot: SVGEllipseElement | null;
  walkedClipRect: SVGRectElement | null;
  tickLines: Array<SVGLineElement | null>;
  tickTexts: Array<SVGTextElement | null>;
}

export interface ProjectionPaintMeta {
  symbol: string;
  textSize: number;
  ratio: number;
  scrubFrac: number | null;
  hasBaseline: boolean;
}

export function createEmptyProjectionDomRefs(): ProjectionDomRefs {
  return {
    primaryPath: null,
    primaryGlowPath: null,
    basePath: null,
    areaPath: null,
    posBand: null,
    negBand: null,
    targetLine: null,
    targetHitGroup: null,
    targetHitLine: null,
    zeroLine: null,
    breakEvenGroup: null,
    breakEvenLine: null,
    endDot: null,
    endHalo: null,
    cursorLine: null,
    cursorDot: null,
    cursorHalo: null,
    baseCursorDot: null,
    walkedClipRect: null,
    tickLines: [],
    tickTexts: [],
  };
}

/**
 * Bare-metal imperative SVG paint for one rAF liquid morph frame.
 * Mutates existing SVG DOM attributes directly — ZERO React re-renders per frame.
 */
export function paintLiquidFrame(
  refs: ProjectionDomRefs,
  frame: LiquidFrame,
  meta: ProjectionPaintMeta,
): void {
  const paths = projectionPaths(frame.primary, frame.basePts);
  if (refs.primaryGlowPath && paths.primaryPath) refs.primaryGlowPath.setAttribute("d", paths.primaryPath);
  if (refs.primaryPath && paths.primaryPath) refs.primaryPath.setAttribute("d", paths.primaryPath);
  if (refs.basePath && paths.basePath) refs.basePath.setAttribute("d", paths.basePath);
  if (refs.areaPath && paths.areaPath) refs.areaPath.setAttribute("d", paths.areaPath);
  if (refs.posBand) refs.posBand.setAttribute("d", paths.positiveBandPath);
  if (refs.negBand) refs.negBand.setAttribute("d", paths.negativeBandPath);

  const intervals = Math.max(1, frame.tickFracs.length - 1);
  const span = frame.max - frame.min;
  for (let i = 0; i < frame.tickFracs.length; i += 1) {
    const frac = frame.tickFracs[i]!;
    const gy = PLOT_T + (1 - frac) * (PLOT_B - PLOT_T);
    const line = refs.tickLines[i];
    if (line) {
      line.setAttribute("y1", String(gy));
      line.setAttribute("y2", String(gy));
    }
    const text = refs.tickTexts[i];
    if (text) {
      const val = niceTickValue(frame.min + frac * span, span, intervals);
      text.setAttribute("y", String(gy / meta.ratio + meta.textSize / 3));
      text.textContent = `${val < 0 ? "-" : ""}${meta.symbol}${compactAmount(val, 1)}`;
    }
  }

  if (frame.targetY !== null && refs.targetLine) {
    refs.targetLine.setAttribute("y1", String(frame.targetY));
    refs.targetLine.setAttribute("y2", String(frame.targetY));
  }

  if (frame.zeroY !== null && refs.zeroLine) {
    refs.zeroLine.setAttribute("y1", String(frame.zeroY));
    refs.zeroLine.setAttribute("y2", String(frame.zeroY));
  }

  if (frame.breakEven && refs.breakEvenGroup) {
    const be = frame.breakEven;
    refs.breakEvenGroup.style.transform = `translate(${be.x}px, ${be.y}px)`;
    if (refs.breakEvenLine) refs.breakEvenLine.setAttribute("y2", String(PLOT_B - be.y));
  }

  if (frame.targetHit && refs.targetHitGroup) {
    const hit = frame.targetHit;
    refs.targetHitGroup.style.transform = `translate(${hit.x}px, ${hit.y}px)`;
    if (refs.targetHitLine) refs.targetHitLine.setAttribute("y2", String(PLOT_B - hit.y));
  }

  const end = frame.primary.length > 0 ? frame.primary[frame.primary.length - 1] : null;
  if (end) {
    if (refs.endDot) {
      refs.endDot.setAttribute("cx", String(end.x));
      refs.endDot.setAttribute("cy", String(end.y));
    }
    if (refs.endHalo) {
      refs.endHalo.setAttribute("cx", String(end.x));
      refs.endHalo.setAttribute("cy", String(end.y));
    }
  }

  if (meta.scrubFrac !== null) {
    const cur = pointAtFraction(frame.primary, meta.scrubFrac);
    if (cur) {
      if (refs.cursorLine) {
        refs.cursorLine.setAttribute("x1", String(cur.x));
        refs.cursorLine.setAttribute("x2", String(cur.x));
      }
      if (refs.cursorDot) {
        refs.cursorDot.setAttribute("cx", String(cur.x));
        refs.cursorDot.setAttribute("cy", String(cur.y));
      }
      if (refs.cursorHalo) {
        refs.cursorHalo.setAttribute("cx", String(cur.x));
        refs.cursorHalo.setAttribute("cy", String(cur.y));
      }
      if (refs.walkedClipRect) refs.walkedClipRect.setAttribute("width", String(cur.x));
    }
    if (meta.hasBaseline && refs.baseCursorDot) {
      const baseCur = pointAtFraction(frame.basePts, meta.scrubFrac);
      if (baseCur) {
        refs.baseCursorDot.setAttribute("cx", String(baseCur.x));
        refs.baseCursorDot.setAttribute("cy", String(baseCur.y));
      }
    }
  }
}
