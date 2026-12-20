import { useEffect, useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { matrixLabels, type MatrixLanguage } from "./matrixLabels";
import { useWeightedMatrix, type WeightedCriterion } from "./weightedContext";

/**
 * Distinct Encres palette across criteria so stacked segments and legend
 * swatches stay immediately distinguishable on both light and dark stages
 * (all five tokens clear >= 4.5:1 text / >= 3:1 graphics in both themes).
 */
export const SEGMENT_INK_TOKENS = [
  "var(--ink-steel)",
  "var(--ink-amber)",
  "var(--ink-teal)",
  "var(--ink-iris)",
  "var(--ink-coral)",
] as const;

export function segmentInkToken(index: number): string {
  return SEGMENT_INK_TOKENS[Math.abs(index) % SEGMENT_INK_TOKENS.length] ?? "var(--ink-steel)";
}

/**
 * Stepped ink floor preserved for backwards compatibility with callers/tests.
 */
export const SEGMENT_MIN_MIX = 46;

/** Mix percentages, most saturated first. */
export function segmentMixLadder(count: number): number[] {
  if (count <= 1) return [100];
  return Array.from(
    { length: count },
    (_, index) => SEGMENT_MIN_MIX + ((100 - SEGMENT_MIN_MIX) * (count - 1 - index)) / (count - 1),
  );
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * rAF exponential damping (`1 - e^(-dt·18)`) over a flat list of numbers.
 * `paint` mutates the DOM directly, so a pointer drag never re-renders React and
 * the loop stops itself once every value is within 0.02 of its target.
 */
export function useDampedValues(
  stateKey: string,
  target: readonly number[],
  paint: (values: readonly number[]) => void,
  epsilon = 0.02,
): void {
  const targetRef = useRef(target);
  targetRef.current = target;
  const paintRef = useRef(paint);
  paintRef.current = paint;
  const epsilonRef = useRef(epsilon);
  epsilonRef.current = epsilon;
  const shownRef = useRef<number[] | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const next = targetRef.current;
    const shown = shownRef.current;
    if (!shown || shown.length !== next.length || prefersReducedMotion()) {
      shownRef.current = next.slice();
      lastRef.current = null;
      paintRef.current(next);
      return;
    }
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    const tick = (timestamp: number) => {
      rafRef.current = null;
      const now = shownRef.current;
      if (!now) return;
      const dt = lastRef.current === null ? 16.7 : Math.min(48, Math.max(0, timestamp - lastRef.current));
      lastRef.current = timestamp;
      const factor = 1 - Math.exp(-(dt / 1000) * 18);
      let maxDelta = 0;
      for (let index = 0; index < now.length; index += 1) {
        const from = now[index] ?? 0;
        const to = next[index] ?? 0;
        const value = from + (to - from) * factor;
        now[index] = value;
        maxDelta = Math.max(maxDelta, Math.abs(to - value));
      }
      const settled = maxDelta < epsilonRef.current;
      if (settled) for (let index = 0; index < now.length; index += 1) now[index] = next[index] ?? 0;
      paintRef.current(now);
      if (settled) {
        lastRef.current = null;
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [stateKey]);

  useLayoutEffect(() => () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    lastRef.current = null;
  }, []);
}

/**
 * Rank reorder FLIP shared with the matrix row list: one READ pass, then WAAPI
 * writes only (no forced reflow), 460 ms morph curve, instant under reduced motion.
 */
export function useRankFlip(listRef: RefObject<HTMLElement | null>, orderKey: string): void {
  const prevTops = useRef(new Map<string, number>());
  const animations = useRef(new Map<string, Animation>());
  useEffect(() => () => {
    animations.current.forEach((animation) => animation.cancel());
    animations.current.clear();
  }, []);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const reduce = prefersReducedMotion();
    const rows = list.querySelectorAll<HTMLElement>("[data-candidate-id]");
    const moved: { row: HTMLElement; dy: number; id: string }[] = [];
    const nextTops = new Map<string, number>();
    for (const row of rows) {
      const id = row.dataset.candidateId;
      if (!id) continue;
      const top = row.offsetTop;
      nextTops.set(id, top);
      if (reduce) continue;
      const previous = prevTops.current.get(id);
      if (previous === undefined) continue;
      const dy = previous - top;
      if (Math.abs(dy) >= 2) moved.push({ row, dy, id });
    }
    prevTops.current = nextTops;
    if (reduce) return;
    for (const { row, dy, id } of moved) {
      if (typeof row.animate !== "function") continue;
      // Cancel this row's previous FLIP so rapid re-ranks restart from the fresh delta.
      animations.current.get(id)?.cancel();
      animations.current.set(id, row.animate(
        [{ transform: `translate3d(0, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
        { duration: 460, easing: "cubic-bezier(0.45, 0, 0.15, 1)" },
      ));
    }
  }, [orderKey, listRef]);
}

export interface SegmentRun {
  start: number;
  end: number;
}

/** Cumulative contribution runs, in score points out of 100. */
export function segmentRuns(parts: readonly number[]): SegmentRun[] {
  let cursor = 0;
  return parts.map((part) => {
    const start = cursor;
    cursor += Math.max(0, part);
    return { start, end: Math.min(100, cursor) };
  });
}

/** Clip one run, leaving a 1px `--surface` separator before the next segment. */
export function segmentClip(run: SegmentRun, last: boolean): string {
  const right = `calc(${(100 - Math.min(100, run.end)).toFixed(3)}%${last ? "" : " + 1px"})`;
  return `inset(0 ${right} 0 ${Math.max(0, run.start).toFixed(3)}%)`;
}

const restClip = (used: number): string => `inset(0 0 0 ${Math.min(100, Math.max(0, used)).toFixed(3)}%)`;

export interface MatrixContributionBarProps {
  parts: readonly number[];
  activeCriterion: number | null;
}

/**
 * The stacked contribution bar carried by one ranking row: one clipped segment
 * per criterion, damped in place. Decorative — the row's label carries the score.
 */
export function MatrixContributionBar({ parts, activeCriterion }: MatrixContributionBarProps) {
  const hostRef = useRef<HTMLSpanElement | null>(null);
  const mandatory = parts.map((part) => Math.max(0, Number.isFinite(part) ? part : 0));
  const mixes = segmentMixLadder(mandatory.length);
  const runs = segmentRuns(mandatory);
  const used = runs.length > 0 ? runs[runs.length - 1]?.end ?? 0 : 0;
  const stateKey = mandatory.map((part) => part.toFixed(2)).join(",");

  const paint = (values: readonly number[]) => {
    const host = hostRef.current;
    if (!host) return;
    const segments = host.querySelectorAll<HTMLElement>("[data-segment]");
    let cursor = 0;
    for (let index = 0; index < mandatory.length; index += 1) {
      const start = cursor;
      cursor += Math.max(0, values[index] ?? 0);
      const segment = segments[index];
      if (segment) {
        segment.style.clipPath = segmentClip(
          { start, end: Math.min(100, cursor) },
          index === mandatory.length - 1,
        );
      }
    }
    const rest = host.querySelector<HTMLElement>("[data-contribution-rest]");
    if (rest) rest.style.clipPath = restClip(cursor);
  };
  useDampedValues(stateKey, mandatory, paint);

  if (mandatory.length === 0) return null;

  return (
    <span ref={hostRef} aria-hidden="true" className="matrix-row-stack">
      {mandatory.map((_, index) => {
        const last = index === mandatory.length - 1;
        return (
          <span
            key={index}
            data-segment=""
            data-active={activeCriterion === index ? "true" : "false"}
            data-muted={activeCriterion !== null && activeCriterion !== index ? "true" : "false"}
            className="matrix-segment"
            style={{
              "--segment-color": segmentInkToken(index),
              "--segment-mix": `${(mixes[index] ?? 100).toFixed(1)}%`,
              clipPath: segmentClip(runs[index] ?? { start: 0, end: 0 }, last),
            } as CSSProperties}
          />
        );
      })}
      <span data-contribution-rest="" className="matrix-stack-rest" style={{ clipPath: restClip(used) }} />
    </span>
  );
}

/** One legend for the whole ranking; also the anchor the live gates look for. */
export function MatrixContributionLegend({
  criteria, lang,
}: { criteria: readonly WeightedCriterion[]; lang: MatrixLanguage }) {
  const ctx = useWeightedMatrix();
  const roving = useRovingHighlight(".matrix-legend-item");
  const labels = matrixLabels[lang];
  const mixes = segmentMixLadder(criteria.length);
  if (criteria.length < 2) return null;
  const activeIdx = ctx?.hoveredCriterionIndex ?? null;
  const clearIf = (index: number) => { if (ctx?.hoveredCriterionIndex === index) ctx.setHoveredCriterionIndex(null); };
  return (
    <div ref={roving.containerRef} data-testid="matrix-contribution" role="group" aria-label={labels.contribution}
      className="matrix-legend forma-roving-host"
      onPointerMove={roving.onPointerMove}
      onPointerLeave={(e) => { roving.onPointerLeave(e); ctx?.setHoveredCriterionIndex(null); }}
      onFocusCapture={roving.onFocusCapture} onBlurCapture={roving.onBlurCapture}>
      <RovingPill style={roving.pillStyle} className="matrix-legend-roving" />
      {criteria.map((criterion, index) => (
        <button key={criterion.id} type="button"
          className="matrix-legend-item forma-press forma-focus-glow relative z-10"
          data-active={activeIdx === index ? "true" : "false"}
          data-muted={activeIdx !== null && activeIdx !== index ? "true" : "false"}
          onPointerEnter={() => ctx?.setHoveredCriterionIndex(index)} onPointerLeave={() => clearIf(index)}
          onFocus={() => ctx?.setHoveredCriterionIndex(index)} onBlur={() => clearIf(index)}
          onClick={() => ctx?.setHoveredCriterionIndex(activeIdx === index ? null : index)}>
          <span aria-hidden="true" className="matrix-legend-swatch"
            style={{ "--segment-color": segmentInkToken(index), "--segment-mix": `${(mixes[index] ?? 100).toFixed(1)}%` } as CSSProperties} />
          <span className="matrix-legend-name">{criterion.label}</span>
        </button>
      ))}
    </div>
  );
}
