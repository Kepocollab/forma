/**
 * Precomputed burn geometry (plan + sampled field grid) reused between warm-up
 * and ignition, so the native click never runs field sampling on the main thread.
 * A single-entry cache is enough: the overlay has one viewport-sized reveal.
 */
import { BURN_TAIL, planBurn, type BurnPlan } from "./burnPlan";
import { sampleField, sampleFieldMax, type FieldGrid } from "./burnField";

export interface BurnGeometryRequest {
  x: number;
  y: number;
  width: number;
  height: number;
  twin: boolean;
  clipActive: boolean;
  cell: number;
  seed?: number;
}

export interface BurnGeometry {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  twin: boolean;
  clipActive: boolean;
  cell: number;
  plan: BurnPlan;
  grid: FieldGrid | null;
  to: number;
}

export function geometryKey(req: BurnGeometryRequest): string {
  return `${req.width}x${req.height}:${req.x},${req.y}:${req.twin ? 1 : 0}:${req.clipActive ? 1 : 0}:${req.cell}`;
}

let cached: BurnGeometry | null = null;

export function cachedGeometry(req: BurnGeometryRequest): BurnGeometry | null {
  return cached && cached.key === geometryKey(req) ? cached : null;
}

/** Builds a geometry without touching the cache; `withGrid` skips field sampling when false. */
export function computeGeometry(req: BurnGeometryRequest, withGrid: boolean): BurnGeometry {
  const width = Math.max(1, req.width);
  const height = Math.max(1, req.height);
  const plan = planBurn(req.x, req.y, width, height, req.seed, { twin: req.twin });
  const grid = withGrid ? sampleField(plan, width, height, req.cell) : null;
  const to = (grid ? grid.max : sampleFieldMax(plan, width, height)) + BURN_TAIL;
  return {
    key: geometryKey(req), x: req.x, y: req.y, width, height, twin: req.twin,
    clipActive: req.clipActive, cell: req.cell, plan, grid, to,
  };
}

/** Computes and caches the geometry for the next ignition; identical requests reuse the same objects. */
export function prepareGeometry(req: BurnGeometryRequest): BurnGeometry {
  const hit = cachedGeometry(req);
  if (hit) return hit;
  cached = computeGeometry(req, true);
  return cached;
}

export function clearGeometryCache(): void {
  cached = null;
}
