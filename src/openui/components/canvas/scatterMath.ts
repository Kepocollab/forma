/**
 * Pure Pareto-frontier solver, coordinate mapper, and intent picker for `ScatterPlot`.
 */

export interface CleanScatterPoint {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly group?: string;
  readonly note?: string;
}

export interface MappedScatterPoint extends CleanScatterPoint {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly isPareto: boolean;
}

export interface ScatterLayout {
  readonly mapped: readonly MappedScatterPoint[];
  readonly paretoPath: string;
  readonly idealRect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

export const SCATTER_W = 400;
export const SCATTER_H = 232;
export const SCATTER_PAD = { l: 48, r: 24, t: 28, b: 40 } as const;

export interface ScatterLabelPos {
  readonly x: number;
  readonly y: number;
  readonly anchor: "start" | "middle" | "end";
}

/** Computes Pareto-optimal point IDs strictly respecting `(xBetter, yBetter)` directions. */
export function computeParetoIds(
  points: readonly CleanScatterPoint[],
  xBetter: "low" | "high",
  yBetter: "low" | "high",
): Set<string> {
  const frontier = new Set<string>();
  const xGood = (a: number, b: number) => (xBetter === "low" ? a <= b : a >= b);
  const yGood = (a: number, b: number) => (yBetter === "low" ? a <= b : a >= b);
  const xStrict = (a: number, b: number) => (xBetter === "low" ? a < b : a > b);
  const yStrict = (a: number, b: number) => (yBetter === "low" ? a < b : a > b);
  for (const p of points) {
    const dominated = points.some((o) =>
      o.id !== p.id && xGood(o.x, p.x) && yGood(o.y, p.y) && (xStrict(o.x, p.x) || yStrict(o.y, p.y)),
    );
    if (!dominated) frontier.add(p.id);
  }
  return frontier;
}

/** Projects data points into SVG viewBox coordinates, Pareto path, and ideal corner rect. */
export function computeScatterLayout(
  points: readonly CleanScatterPoint[],
  paretoIds: ReadonlySet<string>,
  xBetter: "low" | "high",
  yBetter: "low" | "high",
): ScatterLayout {
  if (points.length === 0) {
    return { mapped: [], paretoPath: "", idealRect: { x: SCATTER_PAD.l, y: SCATTER_PAD.t, w: 110, h: 68 }, xMin: 0, xMax: 0, yMin: 0, yMax: 0 };
  }
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y), sizes = points.map((p) => p.size).filter((s) => s > 0);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const yMin = Math.min(...ys), yMax = Math.max(...ys);
  const xSpan = xMax > xMin ? xMax - xMin : Math.max(1, Math.abs(xMin) || 1);
  const ySpan = yMax > yMin ? yMax - yMin : Math.max(1, Math.abs(yMin) || 1);
  const loX = xMin - xSpan * 0.14, hiX = xMax + xSpan * 0.14;
  const loY = yMin - ySpan * 0.14, hiY = yMax + ySpan * 0.14;
  const sMin = sizes.length ? Math.min(...sizes) : 0, sMax = sizes.length ? Math.max(...sizes) : 0;
  const pw = SCATTER_W - SCATTER_PAD.l - SCATTER_PAD.r, ph = SCATTER_H - SCATTER_PAD.t - SCATTER_PAD.b;

  const mapped: MappedScatterPoint[] = points.map((p) => {
    const cx = SCATTER_PAD.l + ((p.x - loX) / (hiX - loX)) * pw;
    const rawCy = SCATTER_PAD.t + (1 - (p.y - loY) / (hiY - loY)) * ph;
    const r = p.size > 0 && sizes.length >= 2 && sMax > sMin ? 6 + ((p.size - sMin) / (sMax - sMin)) * 5.5 : 8;
    const maxR = Math.min(13, r + 1.5);
    const cy = Math.max(22 + maxR, Math.min(SCATTER_H - SCATTER_PAD.b - maxR, rawCy));
    return { ...p, cx, cy, r, isPareto: paretoIds.has(p.id) };
  });
  const front = mapped.filter((m) => m.isPareto).sort((a, b) => a.cx - b.cx);
  const paretoPath = front.length >= 2
    ? front.map((p, i) => `${i === 0 ? "M" : "L"} ${p.cx.toFixed(1)} ${p.cy.toFixed(1)}`).join(" ")
    : "";
  const idealW = Math.round(pw * 0.36), idealH = Math.round(ph * 0.36);
  const idealRect = {
    x: xBetter === "low" ? SCATTER_PAD.l : SCATTER_W - SCATTER_PAD.r - idealW,
    y: yBetter === "high" ? SCATTER_PAD.t : SCATTER_H - SCATTER_PAD.b - idealH,
    w: idealW,
    h: idealH,
  };
  return { mapped, paretoPath, idealRect, xMin, xMax, yMin, yMax };
}

/** Picks best-X, balanced Pareto, and best-Y quick-intent presets. */
export function pickScatterIntents(
  points: readonly CleanScatterPoint[],
  paretoIds: ReadonlySet<string>,
  xBetter: "low" | "high",
  yBetter: "low" | "high",
): { readonly bestX: CleanScatterPoint | null; readonly balanced: CleanScatterPoint | null; readonly bestY: CleanScatterPoint | null } {
  if (points.length === 0) return { bestX: null, balanced: null, bestY: null };
  const bestX = [...points].sort((a, b) => (xBetter === "low" ? a.x - b.x : b.x - a.x))[0]!;
  const bestY = [...points].sort((a, b) => (yBetter === "low" ? a.y - b.y : b.y - a.y))[0]!;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const xSpan = Math.max(1e-6, Math.max(...xs) - Math.min(...xs)), ySpan = Math.max(1e-6, Math.max(...ys) - Math.min(...ys));
  const xMin = Math.min(...xs), yMin = Math.min(...ys);
  const score = (p: CleanScatterPoint) => {
    const nx = (p.x - xMin) / xSpan, ny = (p.y - yMin) / ySpan;
    return (xBetter === "low" ? 1 - nx : nx) + (yBetter === "low" ? 1 - ny : ny);
  };
  const pool = points.filter((p) => paretoIds.has(p.id));
  const balanced = [...(pool.length ? pool : points)].sort((a, b) => score(b) - score(a))[0]!;
  return { bestX, balanced, bestY };
}

/** Places the "Zone idéale" / "Sweet spot" label safely inside `idealRect` away from `yLabel ↑` (`y=15`). */
export function idealLabelPlacement(
  idealRect: ScatterLayout["idealRect"],
  xBetter: "low" | "high",
  yBetter: "low" | "high",
): ScatterLabelPos {
  return {
    x: xBetter === "high" ? idealRect.x + idealRect.w - 6 : idealRect.x + 7,
    y: yBetter === "high" ? idealRect.y + idealRect.h - 6 : idealRect.y + 16,
    anchor: xBetter === "high" ? "end" : "start",
  };
}

interface LabelBox { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }
const boxArea = (a: LabelBox, b: LabelBox): number =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

function makeLabelBox(ax: number, ay: number, anchor: "start" | "middle" | "end", w: number, h = 14): LabelBox {
  const x0 = anchor === "start" ? ax : anchor === "end" ? ax - w : ax - w / 2;
  return { x0, y0: ay - h + 3, x1: x0 + w, y1: ay + 3 };
}

/** Staggers point labels across multiple offsets to prevent collisions with sibling labels, `yLabel`, and ideal tag. */
export function placeScatterLabels(
  mapped: readonly MappedScatterPoint[],
  idealLabel: ScatterLabelPos,
  idealText: string,
): ScatterLabelPos[] {
  const obstacles: LabelBox[] = [
    { x0: SCATTER_PAD.l, y0: 2, x1: SCATTER_PAD.l + 150, y1: 21 },
    makeLabelBox(idealLabel.x, idealLabel.y, idealLabel.anchor, Math.max(66, idealText.length * 7.2), 14),
  ];
  const minX = SCATTER_PAD.l + 2, maxX = SCATTER_W - 6, minY = 22, maxY = SCATTER_H - SCATTER_PAD.b - 2;
  const dotBoxes: readonly LabelBox[] = mapped.map((p) => {
    const cr = Math.min(13, p.r + 1.5) + 2;
    return { x0: p.cx - cr, y0: p.cy - cr, x1: p.cx + cr, y1: p.cy + cr };
  });

  return mapped.map((pt, ptIdx) => {
    const r = Math.min(13, pt.r + 1.5);
    const lw = Math.max(24, pt.label.length * 7.2);
    const rightFirst = pt.cx <= SCATTER_W - 92;
    const primary: ScatterLabelPos = rightFirst ? { x: r + 5, y: 4, anchor: "start" } : { x: -r - 5, y: 4, anchor: "end" };
    const flip: ScatterLabelPos = rightFirst ? { x: -r - 5, y: 4, anchor: "end" } : { x: r + 5, y: 4, anchor: "start" };
    const cands: readonly ScatterLabelPos[] = [
      primary,
      flip,
      { x: 0, y: -r - 6, anchor: "middle" },
      { x: 0, y: r + 14, anchor: "middle" },
      { x: r + 5, y: -r - 4, anchor: "start" },
      { x: r + 5, y: r + 13, anchor: "start" },
      { x: -r - 5, y: -r - 4, anchor: "end" },
      { x: -r - 5, y: r + 13, anchor: "end" },
      { x: 0, y: -r - 20, anchor: "middle" },
      { x: 0, y: r + 28, anchor: "middle" },
    ];
    let best = cands[0]!;
    let bestBox = makeLabelBox(pt.cx + best.x, pt.cy + best.y, best.anchor, lw);
    let bestPenalty = Infinity;
    for (const c of cands) {
      const box = makeLabelBox(pt.cx + c.x, pt.cy + c.y, c.anchor, lw);
      const outPenalty =
        Math.max(0, minX - box.x0) * 60 + Math.max(0, box.x1 - maxX) * 60
        + Math.max(0, minY - box.y0) * 80 + Math.max(0, box.y1 - maxY) * 80;
      const hitPenalty = obstacles.reduce((sum, ob) => sum + boxArea(box, ob), 0)
        + dotBoxes.reduce((sum, db, j) => (j === ptIdx ? sum : sum + boxArea(box, db) * 1.4), 0);
      const penalty = outPenalty + hitPenalty;
      if (penalty < bestPenalty) {
        best = c;
        bestBox = box;
        bestPenalty = penalty;
        if (penalty === 0) break;
      }
    }
    obstacles.push(bestBox);
    return best;
  });
}
