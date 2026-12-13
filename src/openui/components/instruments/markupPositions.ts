export type Position = { x: number; y: number };
export type PhotoSize = { width: number; height: number };
export const PIN_TARGET = 44;

export const markPercent = (value: number) => Number.isFinite(value)
  ? Math.min(100, Math.max(0, Math.round(value * 10) / 10)) : 50;

const inside = (value: number, extent: number) => extent < PIN_TARGET
  ? extent / 2 : Math.max(PIN_TARGET / 2, Math.min(extent - PIN_TARGET / 2, value));

/** Offset the control only, not the original point. At an edge the true anchor is drawn separately. */
export function pinGeometry(point: Position, { width, height }: PhotoSize) {
  const anchor = { x: width * point.x / 100, y: height * point.y / 100 };
  const center = { x: inside(anchor.x, width), y: inside(anchor.y, height) };
  return { anchor, center, offset: { x: center.x - anchor.x, y: center.y - anchor.y } };
}

/** Transitive overlap of the actual square touch targets, including their edge adjustment. */
export function overlappingPins(points: readonly Position[], size: PhotoSize): number[][] {
  const measurable = size.width > 0 && size.height > 0;
  const centers = measurable ? points.map(point => pinGeometry(point, size).center) : points;
  const seen = new Set<number>();
  const groups: number[][] = [];
  for (const [i] of centers.entries()) {
    if (seen.has(i)) continue;
    seen.add(i);
    const group = [i];
    for (const current of group) {
      const at = centers[current]!;
      for (const [j, next] of centers.entries()) {
        if (seen.has(j)) continue;
        const dx = Math.abs(next.x - at.x), dy = Math.abs(next.y - at.y);
        if (measurable ? dx >= PIN_TARGET || dy >= PIN_TARGET : dx !== 0 || dy !== 0) continue;
        seen.add(j);
        group.push(j);
      }
    }
    groups.push(group.sort((a, b) => a - b));
  }
  return groups;
}

