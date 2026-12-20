/**
 * Anchored organic SVG loops & Double Lasso curved connecting wire (`pathLength={1}`).
 * Zero `getPointAtLength()` calls — pure analytic paths from `lassoGeometry.ts`.
 */
import { useMemo, type JSX } from "react";
import { doubleLassoWirePath, organicOvalPath } from "./lassoGeometry";
import type { LassoRegionCapture } from "./lassoTypes";

export interface LassoAnchoredSvgProps {
  readonly regions: readonly LassoRegionCapture[];
  readonly viewportW: number;
  readonly closing?: boolean;
}

export function LassoAnchoredSvg({
  regions,
  viewportW,
  closing = false,
}: LassoAnchoredSvgProps): JSX.Element | null {
  const geometry = useMemo(() => {
    if (regions.length === 0) return null;
    const loops = regions.slice(0, 2).map((region) => ({
      id: region.id,
      d: organicOvalPath(region.rect, 6),
    }));
    const wire =
      regions.length === 2
        ? doubleLassoWirePath(regions[0]!.rect, regions[1]!.rect, viewportW)
        : null;
    return { loops, wire };
  }, [regions, viewportW]);

  if (!geometry) return null;

  return (
    <svg
      className="lasso-anchored-svg"
      aria-hidden="true"
      data-lasso-chrome="true"
      data-cross={regions.length === 2 ? "true" : undefined}
      data-closing={closing ? "true" : undefined}
      width="100%"
      height="100%"
    >
      {geometry.loops.map((loop) => (
        <path
          key={loop.id}
          className="lasso-loop"
          pathLength={1}
          d={loop.d}
        />
      ))}
      {geometry.wire ? (
        <path
          className="lasso-wire"
          pathLength={1}
          d={geometry.wire}
        />
      ) : null}
    </svg>
  );
}
