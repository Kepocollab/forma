import { useEffect, useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import { countText, matrixLabels, type MatrixLanguage } from "./matrixLabels";
import type { ContributionRow } from "./matrixTipping";
import type { WeightedCriterion } from "./weightedContext";

/** Lightest stacked segment; never below .4 so the ink family stays legible. */
export const SEGMENT_FLOOR = 0.4;

/** Stepped single-ink opacities, lightest last. */
export function segmentOpacities(count: number): number[] {
  if (count <= 1) return [1];
  return Array.from(
    { length: count },
    (_, index) => SEGMENT_FLOOR + ((1 - SEGMENT_FLOOR) * (count - 1 - index)) / (count - 1),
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
): void {
  const targetRef = useRef(target);
  targetRef.current = target;
  const paintRef = useRef(paint);
  paintRef.current = paint;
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
      const settled = maxDelta < 0.02;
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

export interface ContributionBarsProps {
  rows: readonly ContributionRow[];
  criteria: readonly WeightedCriterion[];
  selectedId: string;
  activeCriterion: number | null;
  lang: MatrixLanguage;
  hidden?: number;
  hiddenNames?: readonly string[];
}

/** Stacked contribution bars: one bar per option, one segment per criterion. */
export function ContributionBars({
  rows, criteria, selectedId, activeCriterion, lang, hidden = 0, hiddenNames = [],
}: ContributionBarsProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const labels = matrixLabels[lang];
  const opacities = segmentOpacities(criteria.length);
  const flat = rows.flatMap((row) => row.parts);
  const stateKey = flat.map((part) => part.toFixed(2)).join(",");

  const paint = (values: readonly number[]) => {
    const host = hostRef.current;
    if (!host) return;
    host.querySelectorAll<HTMLElement>("[data-contribution-row]").forEach((node, rowIndex) => {
      const offset = rowIndex * criteria.length;
      const segments = node.querySelectorAll<HTMLElement>("[data-segment]");
      let cursor = 0;
      for (let index = 0; index < criteria.length; index += 1) {
        const start = cursor;
        cursor += Math.max(0, values[offset + index] ?? 0);
        const segment = segments[index];
        if (segment) {
          segment.style.clipPath = segmentClip(
            { start, end: Math.min(100, cursor) },
            index === criteria.length - 1,
          );
        }
      }
      const rest = node.querySelector<HTMLElement>("[data-contribution-rest]");
      if (rest) rest.style.clipPath = restClip(cursor);
    });
  };
  useDampedValues(stateKey, flat, paint);

  if (rows.length === 0 || criteria.length < 2) return null;

  return (
    <div
      data-testid="matrix-contribution"
      role="group"
      aria-label={labels.contribution}
      className="flex min-w-0 flex-col gap-2"
    >
      <div className="matrix-legend" aria-hidden="true">
        {criteria.map((criterion, index) => (
          <span key={criterion.id} className="matrix-legend-item">
            <span
              className="matrix-legend-swatch"
              style={{ background: "var(--ink-data, var(--signal))", opacity: opacities[index] ?? 1 }}
            />
            <span className="matrix-legend-name">{criterion.label}</span>
          </span>
        ))}
      </div>
      <div ref={hostRef} className="flex min-w-0 flex-col gap-2">
        {rows.map((row, rowIndex) => {
          const runs = segmentRuns(row.parts);
          const used = runs.length > 0 ? runs[runs.length - 1]?.end ?? 0 : 0;
          const parts = criteria
            .map((criterion, index) => labels.part(criterion.label, row.parts[index] ?? 0))
            .join(", ");
          return (
            <div
              key={row.id}
              data-contribution-row={rowIndex}
              data-selected={row.id === selectedId ? "true" : "false"}
              className="matrix-contribution-row"
            >
              <span title={row.name} className="matrix-contribution-name">{row.name}</span>
              <span className="matrix-contribution-score">
                <span className="matrix-score-value">{countText(row.score, lang)}</span>
                <span className="matrix-score-unit">/100</span>
              </span>
              <div
                className="matrix-stack"
                role="img"
                aria-label={labels.contributionRow(row.name, row.score, parts)}
              >
                {criteria.map((criterion, index) => (
                  <span
                    key={criterion.id}
                    data-segment=""
                    data-active={activeCriterion === index ? "true" : "false"}
                    data-muted={activeCriterion !== null && activeCriterion !== index ? "true" : "false"}
                    className="matrix-segment"
                    style={{
                      "--segment-opacity": String(opacities[index] ?? 1),
                      clipPath: segmentClip(runs[index] ?? { start: 0, end: 0 }, index === criteria.length - 1),
                    } as CSSProperties}
                  />
                ))}
                <span
                  data-contribution-rest=""
                  className="matrix-stack-rest"
                  style={{ clipPath: restClip(used) }}
                />
              </div>
            </div>
          );
        })}
        {hidden > 0 ? (
          <p className="matrix-more" title={hiddenNames.join(" · ")}>{labels.moreOptions(hidden)}</p>
        ) : null}
      </div>
    </div>
  );
}
