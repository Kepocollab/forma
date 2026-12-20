/* Pure squarified treemap math, tree pruning helpers, and GPU WAAPI FLIP transition for DiskMap. */
import type { DiskNode, DiskStatus } from "@/engine/systemBridgeClient";
import { parseJsonObject } from "../monid/monidShared";
import { EASE, prefersReduced } from "../cadre/outilKit";

export interface TreemapRect {
  readonly node: DiskNode;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function worstAspect(row: readonly number[], side: number): number {
  if (row.length === 0 || side <= 0) return Infinity;
  const sum = row.reduce((a, b) => a + b, 0);
  if (sum <= 0) return Infinity;
  const max = Math.max(...row);
  const min = Math.min(...row);
  const s2 = side * side;
  const sum2 = sum * sum;
  return Math.max((s2 * max) / sum2, sum2 / Math.max(1e-6, s2 * min));
}

/** True Bruls–Huizing–van Wijk squarified treemap layout (zero aspect-ratio slivers). */
export function squarifyNodes(nodes: readonly DiskNode[], width: number, height: number, gap = 4): TreemapRect[] {
  const valid = nodes.filter((n) => n.gb > 0).sort((a, b) => b.gb - a.gb);
  if (valid.length === 0 || width <= 4 || height <= 4) return [];
  const rawTotal = valid.reduce((s, n) => s + n.gb, 0);
  if (rawTotal <= 0) return [];
  // Floor tiny categories at 11% visual area and cap a dominant single tile at <=52% share when 4+ tiles exist
  // so secondary tiles keep ~160px+ width without mid-word clipping while displaying exact honest node.gb figures.
  const floor = rawTotal * 0.11;
  const weights = valid.map((node) => ({ node, weight: Math.max(node.gb, floor) }));
  if (weights.length >= 4) {
    const restWeight = weights.slice(1).reduce((s, item) => s + item.weight, 0);
    const maxFirst = restWeight * (0.52 / 0.48);
    if (restWeight > 0 && weights[0]!.weight > maxFirst) {
      weights[0]!.weight = maxFirst;
    }
  }
  const totalWeight = weights.reduce((s, item) => s + item.weight, 0);
  const totalArea = width * height;
  const scaled = weights.map(({ node, weight }) => ({ node, area: (weight / totalWeight) * totalArea }));

  const out: TreemapRect[] = [];
  let x = 0, y = 0, w = width, h = height;
  let idx = 0;

  while (idx < scaled.length) {
    const horizontal = w >= h && (w >= 240 || h < 72);
    const shortSide = horizontal ? h : w;
    const row: Array<{ node: DiskNode; area: number }> = [scaled[idx]!];
    const rowAreas: number[] = [scaled[idx]!.area];
    idx += 1;

    while (idx < scaled.length) {
      const next = scaled[idx]!;
      const curWorst = worstAspect(rowAreas, shortSide);
      const nextAreas = [...rowAreas, next.area];
      const nextWorst = worstAspect(nextAreas, shortSide);
      const nextSum = nextAreas.reduce((a, b) => a + b, 0);
      const minNextArea = Math.min(...nextAreas);
      const tooNarrow = !horizontal && w >= 120 && (minNextArea / Math.max(1, nextSum / Math.max(1, w))) < 118;
      const tooShort = horizontal && h >= 80 && (minNextArea / Math.max(1, nextSum / Math.max(1, h))) < 38;
      if (nextWorst <= curWorst && !tooNarrow && !tooShort) {
        row.push(next);
        rowAreas.push(next.area);
        idx += 1;
      } else {
        break;
      }
    }

    const rowSum = rowAreas.reduce((a, b) => a + b, 0);
    if (horizontal) {
      const stripW = rowSum / Math.max(1, h);
      let cy = y;
      for (const item of row) {
        const rh = item.area / Math.max(1, stripW);
        out.push({
          node: item.node,
          x: x + gap / 2,
          y: cy + gap / 2,
          w: Math.max(0, stripW - gap),
          h: Math.max(0, rh - gap),
        });
        cy += rh;
      }
      x += stripW;
      w = Math.max(0, w - stripW);
    } else {
      const stripH = rowSum / Math.max(1, w);
      let cx = x;
      for (const item of row) {
        const rw = item.area / Math.max(1, stripH);
        out.push({
          node: item.node,
          x: cx + gap / 2,
          y: y + gap / 2,
          w: Math.max(0, rw - gap),
          h: Math.max(0, stripH - gap),
        });
        cx += rw;
      }
      y += stripH;
      h = Math.max(0, h - stripH);
    }
  }
  return out;
}

/** Removes purged target IDs from the disk tree and recalculates parent GB totals accurately. */
export function pruneDiskTree(node: DiskNode, purgedIds: ReadonlySet<string>): DiskNode {
  if (!node.children || node.children.length === 0) return node;
  const kept: DiskNode[] = [];
  let removedGb = 0;
  for (const child of node.children) {
    if (purgedIds.has(child.id) || (child.purgeId && purgedIds.has(child.purgeId))) {
      removedGb += child.gb;
      continue;
    }
    const nextChild = pruneDiskTree(child, purgedIds);
    removedGb += Math.max(0, child.gb - nextChild.gb);
    if (nextChild.gb > 0.01) kept.push(nextChild);
  }
  return {
    ...node,
    gb: Math.max(0, Math.round((node.gb - removedGb) * 100) / 100),
    children: kept,
  };
}

export function findPathNodes(root: DiskNode, pathIds: readonly string[]): DiskNode[] {
  const trail: DiskNode[] = [root];
  let cur = root;
  for (const id of pathIds) {
    const next = cur.children?.find((c) => c.id === id);
    if (!next) break;
    trail.push(next);
    cur = next;
  }
  return trail;
}

export function formatDiskGb(gb: number, fr: boolean): string {
  if (gb > 0 && gb < 0.095) {
    const mb = Math.max(1, Math.round(gb * 1024));
    return fr ? `${mb} Mo` : `${mb} MB`;
  }
  const txt = gb >= 100 ? String(Math.round(gb)) : gb.toFixed(1);
  return fr ? `${txt.replace(".", ",")} Go` : `${txt} GB`;
}

/** Captures tile bounding boxes for GPU WAAPI FLIP transitions (zero CSS left/top/width/height transition!). */
export function captureTileBoxes(container: HTMLElement | null): Map<string, DOMRect> {
  const map = new Map<string, DOMRect>();
  if (!container) return map;
  for (const el of Array.from(container.querySelectorAll<HTMLElement>("[data-tile-id]"))) {
    const id = el.dataset.tileId;
    if (id) map.set(id, el.getBoundingClientRect());
  }
  return map;
}

export function readSavedStrings(raw: unknown, key: string): string[] | null {
  const obj = parseJsonObject(raw);
  const arr = obj?.[key];
  return Array.isArray(arr) ? arr.filter((s): s is string => typeof s === "string" && s.length > 0) : null;
}

export function resolveInitialDiskPath(fieldValue: unknown, propFocus: string | undefined, lastState: unknown): string[] {
  const fromField = readSavedStrings(fieldValue, "pathIds");
  if (fromField !== null) return fromField;
  if (typeof propFocus === "string" && propFocus.trim().length > 0) {
    const clean = propFocus.trim();
    return clean !== "root" ? [clean] : [];
  }
  return readSavedStrings(lastState, "pathIds") ?? [];
}

export function shouldShowDiskTccNotice(disk: Pick<DiskStatus, "mode" | "tccLocked"> | null): boolean {
  return Boolean(disk && disk.mode === "native" && disk.tccLocked);
}

export function prunePendingMap(prev: Record<string, boolean>, pending: ReadonlySet<string>): Record<string, boolean> {
  const keys = Object.keys(prev);
  if (keys.length === 0) return prev;
  const next: Record<string, boolean> = {};
  for (const id of keys) if (pending.has(id)) next[id] = true;
  return Object.keys(next).length === keys.length ? prev : next;
}

export function playTileFlip(container: HTMLElement | null, prevBoxes: ReadonlyMap<string, DOMRect>): void {
  if (!container || prefersReduced()) return;
  for (const el of Array.from(container.querySelectorAll<HTMLElement>("[data-tile-id]"))) {
    const id = el.dataset.tileId;
    if (!id || typeof el.animate !== "function") continue;
    const prev = prevBoxes.get(id);
    const next = el.getBoundingClientRect();
    if (!prev || next.width < 4 || next.height < 4) {
      el.animate(
        [{ opacity: 0, transform: "scale(0.94)" }, { opacity: 1, transform: "scale(1)" }],
        { duration: 240, easing: EASE.morph },
      );
      continue;
    }
    const dx = prev.left - next.left;
    const dy = prev.top - next.top;
    const sx = prev.width / next.width;
    const sy = prev.height / next.height;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.02 && Math.abs(sy - 1) < 0.02) continue;
    el.style.transformOrigin = "top left";
    el.animate(
      [
        { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})` },
        { transform: "translate3d(0, 0, 0) scale(1, 1)" },
      ],
      { duration: 280, easing: EASE.morph },
    );
  }
}
