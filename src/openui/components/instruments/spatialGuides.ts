import { pieceHalfExtents, siblings, type Pieces } from "./spatialModel";

export type GuideLine = { axis: "x" | "y"; pos: number; from: number; to: number; kind: "center" | "edge" };
export type ClearanceTick = {
  side: "left" | "right" | "top" | "bottom";
  x1: number; y1: number; x2: number; y2: number; distance: number; label: string;
};
export type SnapResult = { x: number; y: number; guides: GuideLine[] };
type Target = { pos: number; from: number; to: number; kind: "center" | "edge" };

const clamp = (n: number, min: number, max: number) =>
  min > max ? (min + max) / 2 : Math.max(min, Math.min(max, n));

function groupBounds(pieces: Pieces, id: string, width: number, height: number) {
  const origin = pieces[id]!;
  const group = siblings(pieces, id).map((k) => pieces[k]!);
  return {
    minX: origin.x + Math.max(...group.map((q) => pieceHalfExtents(q).hw - q.x)),
    maxX: origin.x + Math.min(...group.map((q) => width - pieceHalfExtents(q).hw - q.x)),
    minY: origin.y + Math.max(...group.map((q) => pieceHalfExtents(q).hh - q.y)),
    maxY: origin.y + Math.min(...group.map((q) => height - pieceHalfExtents(q).hh - q.y)),
  };
}

function solveAxis(
  raw: number, min: number, max: number, offsets: number[], targets: Target[], threshold: number,
): { value: number; snapped: boolean } {
  let bestScore = Infinity, bestPos = raw, snapped = false;
  for (const offset of offsets) {
    for (const target of targets) {
      const dist = Math.abs(raw + offset - target.pos);
      if (dist > threshold) continue;
      const cand = target.pos - offset;
      if (cand < min - 1e-6 || cand > max + 1e-6) continue;
      const score = dist - (target.kind === "center" && offset === 0 ? 0.005 : 0);
      if (score < bestScore) { bestScore = score; bestPos = clamp(cand, min, max); snapped = true; }
    }
  }
  return { value: snapped ? bestPos : clamp(raw, min, max), snapped };
}

function collectGuides(
  axis: "x" | "y", pos: number, offsets: number[], targets: Target[], dragFrom: number, dragTo: number,
): GuideLine[] {
  const byPos: GuideLine[] = [];
  for (const target of targets) {
    if (!offsets.some((off) => Math.abs(pos + off - target.pos) <= 1e-4)) continue;
    const from = Math.min(target.from, dragFrom), to = Math.max(target.to, dragTo);
    const existing = byPos.find((g) => Math.abs(g.pos - target.pos) <= 1e-4);
    if (existing) {
      existing.from = Math.min(existing.from, from);
      existing.to = Math.max(existing.to, to);
      if (target.kind === "center") existing.kind = "center";
    } else byPos.push({ axis, pos: target.pos, from, to, kind: target.kind });
  }
  return byPos;
}

function pushAxisTargets(out: Target[], center: number, half: number, from: number, to: number) {
  out.push({ pos: center, from, to, kind: "center" });
  if (half > 0) out.push({ pos: center - half, from, to, kind: "edge" }, { pos: center + half, from, to, kind: "edge" });
}

/** Magnetically snap a piece's center or effective outer edges to room centerlines and placed items. */
export function snapPieceToGuides(
  pieces: Pieces, id: string, rawX: number, rawY: number, width: number, height: number,
  options?: { threshold?: number; disabled?: boolean },
): SnapResult {
  const origin = pieces[id];
  if (!origin || !Number.isFinite(rawX) || !Number.isFinite(rawY)) return { x: rawX, y: rawY, guides: [] };
  const b = groupBounds(pieces, id, width, height);
  if (options?.disabled) return { x: clamp(rawX, b.minX, b.maxX), y: clamp(rawY, b.minY, b.maxY), guides: [] };

  const threshold = options?.threshold ?? 0.12;
  const groupIds = new Set(siblings(pieces, id));
  const xTargets: Target[] = [{ pos: width / 2, from: 0, to: height, kind: "center" }];
  const yTargets: Target[] = [{ pos: height / 2, from: 0, to: width, kind: "center" }];
  for (const [k, other] of Object.entries(pieces)) {
    if (groupIds.has(k) || !other.placed) continue;
    const { hw: ohw, hh: ohh } = pieceHalfExtents(other);
    pushAxisTargets(xTargets, other.x, ohw, other.y - ohh, other.y + ohh);
    pushAxisTargets(yTargets, other.y, ohh, other.x - ohw, other.x + ohw);
  }

  const { hw, hh } = pieceHalfExtents(origin);
  const xOff = hw > 0 ? [0, -hw, hw] : [0], yOff = hh > 0 ? [0, -hh, hh] : [0];
  const sx = solveAxis(rawX, b.minX, b.maxX, xOff, xTargets, threshold);
  const sy = solveAxis(rawY, b.minY, b.maxY, yOff, yTargets, threshold);
  return {
    x: sx.value, y: sy.value,
    guides: [
      ...(sx.snapped ? collectGuides("x", sx.value, xOff, xTargets, sy.value - hh, sy.value + hh) : []),
      ...(sy.snapped ? collectGuides("y", sy.value, yOff, yTargets, sx.value - hw, sx.value + hw) : []),
    ],
  };
}

const bandOverlaps = (aMin: number, aMax: number, aMid: number, bMin: number, bMax: number, bMid: number) =>
  aMax > aMin && bMax > bMin ? Math.min(aMax, bMax) - Math.max(aMin, bMin) > 1e-4
    : bMax > bMin ? aMid >= bMin - 1e-4 && aMid <= bMax + 1e-4
    : aMax > aMin ? bMid >= aMin - 1e-4 && bMid <= aMax + 1e-4
    : Math.abs(aMid - bMid) <= 0.15;

/** Measure nearest metric distances (> 0.02 m) from effective outer edges to walls or placed items. */
export function measureClearances(pieces: Pieces, id: string, width: number, height: number, fr: boolean): ClearanceTick[] {
  const p = pieces[id];
  if (!p) return [];
  const groupIds = new Set(siblings(pieces, id));
  const others = Object.entries(pieces).filter(([k, q]) => !groupIds.has(k) && q.placed).map(([, q]) => q);
  const { hw, hh } = pieceHalfExtents(p);
  const left = p.x - hw, right = p.x + hw, top = p.y - hh, bottom = p.y + hh;
  const fmt = (d: number) => `${(Math.round(d * 100) / 100).toLocaleString(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 2 })} m`;
  const ticks: ClearanceTick[] = [];

  let lx = 0, ly = p.y, rx = width, ry = p.y, ty = 0, tx = p.x, by = height, bx = p.x;
  for (const q of others) {
    const { hw: qhw, hh: qhh } = pieceHalfExtents(q);
    const ql = q.x - qhw, qr = q.x + qhw, qt = q.y - qhh, qb = q.y + qhh;
    if (bandOverlaps(top, bottom, p.y, qt, qb, q.y)) {
      const midY = hh > 0 && qhh > 0 ? (Math.max(top, qt) + Math.min(bottom, qb)) / 2 : p.y;
      if (qr <= left + 1e-4 && qr > lx) { lx = qr; ly = midY; }
      if (ql >= right - 1e-4 && ql < rx) { rx = ql; ry = midY; }
    }
    if (bandOverlaps(left, right, p.x, ql, qr, q.x)) {
      const midX = hw > 0 && qhw > 0 ? (Math.max(left, ql) + Math.min(right, qr)) / 2 : p.x;
      if (qb <= top + 1e-4 && qb > ty) { ty = qb; tx = midX; }
      if (qt >= bottom - 1e-4 && qt < by) { by = qt; bx = midX; }
    }
  }
  const add = (side: ClearanceTick["side"], x1: number, y1: number, x2: number, y2: number, distance: number) => {
    if (distance > 0.02) ticks.push({ side, x1, y1, x2, y2, distance, label: fmt(distance) });
  };
  add("left", lx, ly, left, ly, left - lx);
  add("right", right, ry, rx, ry, rx - right);
  add("top", tx, ty, tx, top, top - ty);
  add("bottom", bx, bottom, bx, by, by - bottom);
  return ticks;
}
