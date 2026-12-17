import {
  movePiece,
  pieceHalfExtents,
  piecesOverlap,
  rotatePiece,
  siblings,
  type Piece,
  type Pieces,
} from "./spatialModel";
import { snapPieceToGuides } from "./spatialGuides";

export type DoorSide = "north" | "south" | "east" | "west";
export type RectBox = { minX: number; maxX: number; minY: number; maxY: number };

const NOMINAL_UNMEASURED_SIZE = 0.6;
const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, min: number, max: number) => (min > max ? (min + max) / 2 : Math.max(min, Math.min(max, n)));

/** Shared door jamb, swing leaf, SVG arc path, and clearance box for SpatialFloor and spatialRefine. */
export function doorGeometry(side: string, width: number, height: number): {
  jamb: string; leaf: string; arc: string; box: RectBox;
} | null {
  const span = Math.min(0.95, Math.min(width, height) * 0.24, Math.max(width, height) * 0.2);
  if (span <= 0.05) return null;
  if (side === "south") {
    const x1 = width / 2 - span / 2, x2 = width / 2 + span / 2;
    return {
      jamb: `M${x1} ${height}H${x2}`, leaf: `M${x1} ${height}V${height - span}`,
      arc: `M${x1} ${height - span}A${span} ${span} 0 0 1 ${x2} ${height}`,
      box: { minX: x1, maxX: x2, minY: height - span, maxY: height },
    };
  }
  if (side === "north") {
    const cx = width * 0.2, x1 = Math.max(0.05, cx - span / 2), x2 = Math.min(width - 0.05, x1 + span), r = x2 - x1;
    return {
      jamb: `M${x1} 0H${x2}`, leaf: `M${x1} 0V${r}`,
      arc: `M${x1} ${r}A${r} ${r} 0 0 0 ${x2} 0`,
      box: { minX: x1, maxX: x2, minY: 0, maxY: r },
    };
  }
  if (side === "east") {
    const y1 = height / 2 - span / 2, y2 = height / 2 + span / 2;
    return {
      jamb: `M${width} ${y1}V${y2}`, leaf: `M${width} ${y1}H${width - span}`,
      arc: `M${width - span} ${y1}A${span} ${span} 0 0 0 ${width} ${y2}`,
      box: { minX: width - span, maxX: width, minY: y1, maxY: y2 },
    };
  }
  if (side === "west") {
    const y1 = height / 2 - span / 2, y2 = height / 2 + span / 2;
    return {
      jamb: `M0 ${y1}V${y2}`, leaf: `M0 ${y1}H${span}`,
      arc: `M${span} ${y1}A${span} ${span} 0 0 1 0 ${y2}`,
      box: { minX: 0, maxX: span, minY: y1, maxY: y2 },
    };
  }
  return null;
}

/** Clearance box reserved for door swing arc, matching SpatialFloor geometry. */
export function doorSwingBox(doorKind: string | undefined, width: number, height: number): RectBox | null {
  if (!doorKind?.startsWith("door-")) return null;
  return doorGeometry(doorKind.slice(5), width, height)?.box ?? null;
}

export function boxesOverlap(a: RectBox, b: RectBox, pad = 0): boolean {
  return (
    a.minX < b.maxX + pad - 1e-6 &&
    a.maxX + pad > b.minX + 1e-6 &&
    a.minY < b.maxY + pad - 1e-6 &&
    a.maxY + pad > b.minY + 1e-6
  );
}

function asComparablePiece(piece: Piece, nominalIfUnmeasured = false): Piece {
  if (piece.w !== null && piece.h !== null) return piece;
  if (!nominalIfUnmeasured) return piece;
  return { ...piece, w: piece.w ?? NOMINAL_UNMEASURED_SIZE, h: piece.h ?? NOMINAL_UNMEASURED_SIZE };
}

function effectiveBox(piece: Piece, nominalIfUnmeasured = false): RectBox {
  const sized = asComparablePiece(piece, nominalIfUnmeasured);
  const { hw, hh } = pieceHalfExtents(sized);
  return { minX: piece.x - hw, maxX: piece.x + hw, minY: piece.y - hh, maxY: piece.y + hh };
}

function clampTargets(pieces: Pieces, id: string, width: number, height: number) {
  const origin = pieces[id]!;
  const group = siblings(pieces, id).map((k) => pieces[k]!);
  return {
    minX: origin.x + Math.max(...group.map((q) => pieceHalfExtents(q).hw - q.x)),
    maxX: origin.x + Math.min(...group.map((q) => width - pieceHalfExtents(q).hw - q.x)),
    minY: origin.y + Math.max(...group.map((q) => pieceHalfExtents(q).hh - q.y)),
    maxY: origin.y + Math.min(...group.map((q) => height - pieceHalfExtents(q).hh - q.y)),
  };
}

export function wallTarget(
  wall: DoorSide,
  piece: Pick<Piece, "w" | "h" | "rot">,
  width: number,
  height: number,
  gap = 0,
  keepX?: number,
  keepY?: number,
): { x: number; y: number; lockAxis: "x" | "y" } {
  const { hw, hh } = pieceHalfExtents(piece);
  const cx = keepX ?? width / 2;
  const cy = keepY ?? height / 2;
  if (wall === "north") return { x: clamp(cx, hw, width - hw), y: clamp(hh + gap, hh, height - hh), lockAxis: "y" };
  if (wall === "south") return { x: clamp(cx, hw, width - hw), y: clamp(height - hh - gap, hh, height - hh), lockAxis: "y" };
  if (wall === "west") return { x: clamp(hw + gap, hw, width - hw), y: clamp(cy, hh, height - hh), lockAxis: "x" };
  return { x: clamp(width - hw - gap, hw, width - hw), y: clamp(cy, hh, height - hh), lockAxis: "x" };
}

export function cornerTarget(
  ny: "north" | "south",
  nx: "west" | "east",
  piece: Pick<Piece, "w" | "h" | "rot">,
  width: number,
  height: number,
  gap = 0,
): { x: number; y: number } {
  const { hw, hh } = pieceHalfExtents(piece);
  return {
    x: nx === "west" ? clamp(hw + gap, hw, width - hw) : clamp(width - hw - gap, hw, width - hw),
    y: ny === "north" ? clamp(hh + gap, hh, height - hh) : clamp(height - hh - gap, hh, height - hh),
  };
}

/** Rank interior-facing positions next to a placed anchor piece or edge fixture. */
export function nearAnchorCandidates(
  anchor: Piece,
  subject: Pick<Piece, "w" | "h" | "rot">,
  width: number,
  height: number,
  gap = 0.25,
): Array<{ x: number; y: number }> {
  const ah = pieceHalfExtents(asComparablePiece(anchor, true));
  const sh = pieceHalfExtents(asComparablePiece({ ...subject, x: 0, y: 0, placed: true }, true));
  const distNorth = anchor.y - ah.hh;
  const distSouth = height - (anchor.y + ah.hh);
  const distWest = anchor.x - ah.hw;
  const distEast = width - (anchor.x + ah.hw);

  const candidates: Array<{ x: number; y: number; weight: number }> = [
    { x: anchor.x, y: anchor.y + ah.hh + sh.hh + gap, weight: distNorth < 0.35 ? -2 : 0 },
    { x: anchor.x, y: anchor.y - ah.hh - sh.hh - gap, weight: distSouth < 0.35 ? -2 : 0 },
    { x: anchor.x + ah.hw + sh.hw + gap, y: anchor.y, weight: distWest < 0.35 ? -2 : 0 },
    { x: anchor.x - ah.hw - sh.hw - gap, y: anchor.y, weight: distEast < 0.35 ? -2 : 0 },
  ];

  // Prefer the spot closest to room center among interior options, then valid edges.
  candidates.sort((a, b) => {
    if (a.weight !== b.weight) return a.weight - b.weight;
    const da = Math.hypot(a.x - width / 2, a.y - height / 2);
    const db = Math.hypot(b.x - width / 2, b.y - height / 2);
    return da - db;
  });

  return candidates.map(({ x, y }) => ({ x, y }));
}

export type PlacementSolution = {
  pieces: Pieces;
  x: number;
  y: number;
  collisionFree: boolean;
  shifted: boolean;
};

/**
 * Find the nearest collision-free and door-clear position for `id` starting from `(idealX, idealY)`.
 * Preserves all sibling group offsets and treats unmeasured placed pieces with nominal clearance.
 */
export function findCollisionFreeSpot(
  pieces: Pieces,
  id: string,
  idealX: number,
  idealY: number,
  width: number,
  height: number,
  options?: {
    rot?: number;
    doorKind?: string;
    step?: number;
    lockAxis?: "x" | "y";
    lockValue?: number;
    avoidDoor?: boolean;
  },
): PlacementSolution {
  const work = options?.rot !== undefined ? rotatePiece(pieces, id, options.rot, width, height) : pieces;
  const origin = work[id];
  if (!origin) return { pieces: work, x: idealX, y: idealY, collisionFree: false, shifted: false };

  const bounds = clampTargets(work, id, width, height);
  const targetX = clamp(options?.lockAxis === "x" && options.lockValue !== undefined ? options.lockValue : idealX, bounds.minX, bounds.maxX);
  const targetY = clamp(options?.lockAxis === "y" && options.lockValue !== undefined ? options.lockValue : idealY, bounds.minY, bounds.maxY);

  const doorBox = options?.avoidDoor === false ? null : doorSwingBox(options?.doorKind, width, height);
  const groupIds = new Set(siblings(work, id));
  const others = Object.entries(work)
    .filter(([k, q]) => !groupIds.has(k) && q.placed)
    .map(([, q]) => asComparablePiece(q, true));

  const isValidCandidate = (cx: number, cy: number): boolean => {
    const moved = movePiece(work, id, cx, cy, width, height);
    for (const gid of groupIds) {
      const gp = asComparablePiece(moved[gid]!, true);
      for (const other of others) {
        if (piecesOverlap(gp, other)) return false;
      }
      if (doorBox && boxesOverlap(effectiveBox(moved[gid]!, true), doorBox)) return false;
    }
    return true;
  };

  if (isValidCandidate(targetX, targetY)) {
    const moved = movePiece(work, id, round2(targetX), round2(targetY), width, height);
    const p = moved[id]!;
    return { pieces: moved, x: p.x, y: p.y, collisionFree: true, shifted: false };
  }

  // Try guide-aligned candidate near ideal coordinates if free.
  const snapped = snapPieceToGuides(work, id, targetX, targetY, width, height, { threshold: 0.14 });
  if ((snapped.x !== targetX || snapped.y !== targetY) && isValidCandidate(snapped.x, snapped.y)) {
    const moved = movePiece(work, id, round2(snapped.x), round2(snapped.y), width, height);
    const p = moved[id]!;
    return { pieces: moved, x: p.x, y: p.y, collisionFree: true, shifted: true };
  }

  const step = options?.step ?? 0.15;
  const candidates: Array<{ x: number; y: number; dist: number; locked: boolean }> = [];

  if (options?.lockAxis === "y") {
    const maxOffset = Math.max(Math.abs(targetX - bounds.minX), Math.abs(bounds.maxX - targetX));
    for (let d = step; d <= maxOffset + step; d += step) {
      for (const sign of [-1, 1]) {
        const cx = clamp(targetX + sign * d, bounds.minX, bounds.maxX);
        candidates.push({ x: cx, y: targetY, dist: Math.abs(cx - targetX), locked: true });
      }
    }
  } else if (options?.lockAxis === "x") {
    const maxOffset = Math.max(Math.abs(targetY - bounds.minY), Math.abs(bounds.maxY - targetY));
    for (let d = step; d <= maxOffset + step; d += step) {
      for (const sign of [-1, 1]) {
        const cy = clamp(targetY + sign * d, bounds.minY, bounds.maxY);
        candidates.push({ x: targetX, y: cy, dist: Math.abs(cy - targetY), locked: true });
      }
    }
  }

  const maxR = Math.hypot(width, height);
  for (let r = step; r <= maxR; r += step) {
    const count = Math.max(8, Math.round((2 * Math.PI * r) / step));
    for (let i = 0; i < count; i++) {
      const a = (i * 2 * Math.PI) / count;
      const cx = clamp(targetX + r * Math.cos(a), bounds.minX, bounds.maxX);
      const cy = clamp(targetY + r * Math.sin(a), bounds.minY, bounds.maxY);
      const dist = Math.hypot(cx - targetX, cy - targetY);
      candidates.push({ x: cx, y: cy, dist, locked: false });
    }
  }

  candidates.sort((a, b) => (a.locked !== b.locked ? (a.locked ? -1 : 1) : a.dist - b.dist));

  for (const cand of candidates) {
    if (isValidCandidate(cand.x, cand.y)) {
      const moved = movePiece(work, id, round2(cand.x), round2(cand.y), width, height);
      const p = moved[id]!;
      return { pieces: moved, x: p.x, y: p.y, collisionFree: true, shifted: true };
    }
  }

  // Fallback when room is physically saturated: still respect wall clamping honestly.
  const moved = movePiece(work, id, round2(targetX), round2(targetY), width, height);
  const p = moved[id]!;
  return { pieces: moved, x: p.x, y: p.y, collisionFree: false, shifted: false };
}
