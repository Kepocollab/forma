/**
 * Anchored organic SVG loops (`pathLength={1}`) & Double Lasso dashed connecting wire.
 * Zero `getPointAtLength()` calls — pure analytic paths from `lassoGeometry.ts`.
 */
import { useMemo, type JSX } from "react";
import { doubleLassoWirePath, organicOvalPath } from "./lassoGeometry";
import type { LassoPoint, LassoRegionCapture } from "./lassoTypes";

export interface LassoAnchoredSvgProps {
  readonly regions: readonly LassoRegionCapture[];
  readonly viewportW: number;
  readonly crossMode?: boolean;
  readonly closing?: boolean;
  readonly busy?: boolean;
}

const MAX_SVG_POINTS = 44;
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Converts an actual hand-drawn stroke (`>= 6` points) into a smooth closed quadratic midpoint SVG path. */
export function handDrawnLoopPath(points: readonly LassoPoint[]): string {
  const valid = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (valid.length < 6) return "";
  const sampled: LassoPoint[] = [];
  if (valid.length <= MAX_SVG_POINTS) {
    sampled.push(...valid);
  } else {
    const step = (valid.length - 1) / (MAX_SVG_POINTS - 1);
    for (let i = 0; i < MAX_SVG_POINTS; i += 1) sampled.push(valid[Math.round(i * step)]!);
  }
  const last = sampled[sampled.length - 1]!, first = sampled[0]!;
  if (sampled.length > 6 && Math.hypot(last.x - first.x, last.y - first.y) < 4) sampled.pop();
  const n = sampled.length;
  const mid = (a: LassoPoint, b: LassoPoint) => `${round1((a.x + b.x) * 0.5)} ${round1((a.y + b.y) * 0.5)}`;
  const start = mid(sampled[n - 1]!, sampled[0]!);
  const segs: string[] = [`M ${start}`];
  for (let i = 0; i < n; i += 1) {
    const cur = sampled[i]!, next = sampled[(i + 1) % n]!;
    segs.push(`Q ${round1(cur.x)} ${round1(cur.y)} ${mid(cur, next)}`);
  }
  segs.push("Z");
  return segs.join(" ");
}

export function LassoAnchoredSvg({
  regions,
  viewportW,
  crossMode = false,
  closing = false,
  busy = false,
}: LassoAnchoredSvgProps): JSX.Element | null {
  const geometry = useMemo(() => {
    if (regions.length === 0) return null;
    const loops = regions.slice(0, 2).map((region, idx) => {
      const hand = region.points.length >= 6 ? handDrawnLoopPath(region.points) : "";
      return {
        id: region.id,
        index: idx + 1,
        px: Math.max(14, Math.round(region.rect.x - 4)),
        py: Math.max(14, Math.round(region.rect.y - 4)),
        d: hand || organicOvalPath(region.rect, 6),
        isHand: Boolean(hand),
      };
    });
    const wire =
      regions.length === 2
        ? doubleLassoWirePath(regions[0]!.rect, regions[1]!.rect, viewportW)
        : null;
    return { loops, wire };
  }, [regions, viewportW]);

  if (!geometry) return null;
  const isCross = crossMode || regions.length === 2;

  return (
    <svg
      className="lasso-anchored-svg"
      aria-hidden="true"
      data-lasso-chrome="true"
      data-cross={isCross ? "true" : undefined}
      data-closing={closing ? "true" : undefined}
      data-busy={busy ? "true" : undefined}
      width="100%"
      height="100%"
    >
      {geometry.loops.map((loop) => (
        <path
          key={loop.id}
          className="lasso-loop"
          data-hand={loop.isHand ? "true" : undefined}
          pathLength={1}
          d={loop.d}
        />
      ))}
      {geometry.wire ? (
        <path
          className="lasso-wire"
          d={geometry.wire}
        />
      ) : null}
      {isCross ? geometry.loops.map((loop) => (
        <g key={`pin-${loop.id}`}>
          <circle className="lasso-loop-pin" cx={loop.px} cy={loop.py} r={10} />
          <text className="lasso-loop-pin-text" x={loop.px} y={loop.py + 0.5} textAnchor="middle" dominantBaseline="central">
            {loop.index}
          </text>
        </g>
      )) : null}
    </svg>
  );
}
