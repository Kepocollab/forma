/** Magnetic dock anchors for the Liquid Glass capsule (drag is desktop-only). */

export type DockAnchorId =
  | "bottom-center"
  | "bottom-left"
  | "bottom-right"
  | "top-center"
  | "top-right";

export interface DockSize {
  width: number;
  height: number;
}

export interface DockPoint {
  x: number;
  y: number;
}

export interface DockAnchorMeta {
  id: DockAnchorId;
  label: string;
}

export const DOCK_ANCHORS: readonly DockAnchorMeta[] = [
  { id: "bottom-center", label: "Bottom center" },
  { id: "bottom-left", label: "Bottom left" },
  { id: "bottom-right", label: "Bottom right" },
  { id: "top-center", label: "Top center" },
  { id: "top-right", label: "Top right" },
];

/** Safe inset from every viewport edge, in CSS pixels. */
export const DOCK_ANCHOR_MARGIN = 12;

/** Dragging is enabled only at or above this viewport width. */
export const DOCK_DRAG_MIN_WIDTH = 520;

/** Centre distance (px) within which an anchor magnetically captures the capsule. */
export const DOCK_SNAP_THRESHOLD = 88;

export function isDockDragEnabled(viewportWidth: number): boolean {
  return viewportWidth >= DOCK_DRAG_MIN_WIDTH;
}

function clampNumber(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/** Clamps a top-left point so a box of `size` stays inside the viewport margin. */
export function clampToViewport(
  point: DockPoint,
  size: DockSize,
  viewport: DockSize,
): DockPoint {
  const margin = DOCK_ANCHOR_MARGIN;
  return {
    x: clampNumber(point.x, margin, viewport.width - size.width - margin),
    y: clampNumber(point.y, margin, viewport.height - size.height - margin),
  };
}

/** Centre point of an anchor slot for a capsule of `size` in `viewport`. */
export function anchorCenter(
  anchor: DockAnchorId,
  size: DockSize,
  viewport: DockSize,
): DockPoint {
  const margin = DOCK_ANCHOR_MARGIN;
  switch (anchor) {
    case "bottom-left":
      return { x: margin + size.width / 2, y: viewport.height - margin - size.height / 2 };
    case "bottom-right":
      return { x: viewport.width - margin - size.width / 2, y: viewport.height - margin - size.height / 2 };
    case "top-center":
      return { x: viewport.width / 2, y: margin + size.height / 2 };
    case "top-right":
      return { x: viewport.width - margin - size.width / 2, y: margin + size.height / 2 };
    case "bottom-center":
      return { x: viewport.width / 2, y: viewport.height - margin - size.height / 2 };
  }
}

/** Top-left corner that parks a capsule of `size` exactly on `anchor`. */
export function resolveAnchorTopLeft(
  anchor: DockAnchorId,
  size: DockSize,
  viewport: DockSize,
): DockPoint {
  const center = anchorCenter(anchor, size, viewport);
  return clampToViewport(
    { x: center.x - size.width / 2, y: center.y - size.height / 2 },
    size,
    viewport,
  );
}

/**
 * Nearest anchor whose centre sits within `threshold` px of `center`,
 * or `null` when the capsule should stay in free float.
 */
export function nearestAnchorId(
  center: DockPoint,
  size: DockSize,
  viewport: DockSize,
  threshold: number = DOCK_SNAP_THRESHOLD,
): DockAnchorId | null {
  let nearest: DockAnchorId | null = null;
  let nearestDistance = threshold;
  for (const anchor of DOCK_ANCHORS) {
    const slot = anchorCenter(anchor.id, size, viewport);
    const distance = Math.hypot(center.x - slot.x, center.y - slot.y);
    if (distance <= nearestDistance) {
      nearest = anchor.id;
      nearestDistance = distance;
    }
  }
  return nearest;
}
