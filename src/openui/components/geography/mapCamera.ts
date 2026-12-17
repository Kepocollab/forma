export interface Position { x: number; y: number }
export interface Size { width: number; height: number }
export interface Box { x: number; y: number; w: number; h: number }
export type Zoom = 1 | 2 | 4 | 8 | 16;
export interface CameraFrame { cx: number; cy: number; zoom: number }

export const ZOOM_STEPS: readonly Zoom[] = [1, 2, 4, 8, 16];
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 16;
const REST_EPSILON_PX = 0.05;
const MAX_DT_MS = 50;
const CAMERA_DAMPING = 14;
export const MIN_LEG_BADGE_LEN_PX = 76;

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function clampZoom(zoom: number): number {
  return Number.isFinite(zoom) ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)) : MIN_ZOOM;
}

export function snapPersistZoom(zoom: number): Zoom {
  const clamped = clampZoom(zoom);
  let best: Zoom = 1;
  let bestDiff = Infinity;
  for (const step of ZOOM_STEPS) {
    const diff = Math.abs(step - clamped);
    if (diff < bestDiff) { bestDiff = diff; best = step; }
  }
  return best;
}

export function nextZoomStep(currentZoom: number, dir: 1 | -1): Zoom {
  const z = clampZoom(currentZoom);
  if (dir > 0) {
    for (const step of ZOOM_STEPS) if (step > z + 0.05) return step;
    return MAX_ZOOM;
  }
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i -= 1) {
    if (ZOOM_STEPS[i]! < z - 0.05) return ZOOM_STEPS[i]!;
  }
  return MIN_ZOOM;
}

export function clipOffset(zoom: number, size: Size, x: number, y: number): Position {
  const maxX = Math.max(0, size.width * (zoom - 1));
  const maxY = Math.max(0, size.height * (zoom - 1));
  return { x: Math.max(0, Math.min(maxX, x)), y: Math.max(0, Math.min(maxY, y)) };
}

export function cameraFromOffset(offset: Position, zoom: number, size: Size): CameraFrame {
  const z = clampZoom(zoom);
  if (z <= 1.0001 || size.width <= 0 || size.height <= 0) {
    return { cx: size.width / 2, cy: size.height / 2, zoom: 1 };
  }
  return { cx: (offset.x + size.width / 2) / z, cy: (offset.y + size.height / 2) / z, zoom: z };
}

export function offsetFromCamera(cam: CameraFrame, size: Size): Position {
  if (cam.zoom <= 1.0001) return { x: 0, y: 0 };
  return clipOffset(cam.zoom, size, cam.cx * cam.zoom - size.width / 2, cam.cy * cam.zoom - size.height / 2);
}

export function zoomAroundPoint(cam: CameraFrame, nextZoom: number, focal: Position, size: Size): CameraFrame {
  const clamped = clampZoom(nextZoom);
  if (clamped <= 1.01) return { cx: size.width / 2, cy: size.height / 2, zoom: 1 };
  const curOffset = offsetFromCamera(cam, size);
  const bx = (focal.x + curOffset.x) / cam.zoom;
  const by = (focal.y + curOffset.y) / cam.zoom;
  const nextOffset = clipOffset(clamped, size, bx * clamped - focal.x, by * clamped - focal.y);
  return cameraFromOffset(nextOffset, clamped, size);
}

export function cameraErrorPx(a: CameraFrame, b: CameraFrame, size: Size): number {
  const oa = offsetFromCamera(a, size);
  const ob = offsetFromCamera(b, size);
  const zoomPx = Math.abs(a.zoom - b.zoom) * Math.max(size.width, size.height, 1);
  return Math.max(Math.abs(oa.x - ob.x), Math.abs(oa.y - ob.y), zoomPx);
}

/** Advance camera `(cx, cy, zoom)` by exponential damping `1 - exp(-dt * 14)`, halting at `< 0.05px`. */
export function stepCamera(cur: CameraFrame, target: CameraFrame, dtMs: number, size: Size): boolean {
  const factor = 1 - Math.exp(-(Math.min(Math.max(dtMs, 0), MAX_DT_MS) / 1000) * CAMERA_DAMPING);
  cur.cx += (target.cx - cur.cx) * factor;
  cur.cy += (target.cy - cur.cy) * factor;
  cur.zoom += (target.zoom - cur.zoom) * factor;
  if (cameraErrorPx(cur, target, size) < REST_EPSILON_PX) {
    cur.cx = target.cx;
    cur.cy = target.cy;
    cur.zoom = target.zoom;
    return true;
  }
  return false;
}

/** Reveal a focused 44px target and its outline without changing map scale. */
export function revealMapPin(point: Position, zoom: number, size: Size, offset: Position): Position {
  const reveal = (at: number, origin: number, span: number) => {
    const pad = Math.min(24, span / 2);
    return Math.min(Math.max(origin, at * zoom - span + pad), at * zoom - pad);
  };
  const next = clipOffset(zoom, size, reveal(point.x, offset.x, size.width), reveal(point.y, offset.y, size.height));
  return next.x === offset.x && next.y === offset.y ? offset : next;
}

function hitsSegment(b: Box, a: Position, c: Position): boolean {
  let t0 = 0, t1 = 1;
  const dx = c.x - a.x, dy = c.y - a.y;
  const edges: [number, number][] = [
    [-dx, a.x - (b.x - 3)], [dx, b.x + b.w + 3 - a.x],
    [-dy, a.y - (b.y - 3)], [dy, b.y + b.h + 3 - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) { if (q < 0) return false; }
    else {
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
  }
  return t0 <= t1;
}

export function placeLegBadge(
  a: Position, b: Position, label: string, points: readonly Position[], size: Size,
): (Box & { cx: number; cy: number; label: string }) | null {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  if (len < MIN_LEG_BADGE_LEN_PX) return null;
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  if (mx < -8 || mx > size.width + 8 || my < -8 || my > size.height + 8) return null;
  const nx = -dy / len, ny = dx / len;
  const w = Math.min(size.width - 12, Math.max(54, 18 + label.length * 7.2)), h = 22;
  const pinBoxes = points.filter((p) => p.x >= 0 && p.y >= 0 && p.x <= size.width && p.y <= size.height)
    .map((p) => ({ x: p.x - 22, y: p.y - 22, w: 44, h: 44 }));
  for (const off of [0, 18, -18, 28, -28]) {
    const cx = mx + nx * off, cy = my + ny * off;
    const x = cx - w / 2, y = cy - h / 2;
    if (x < 4 || y < 4 || x + w > size.width - 4 || y + h > size.height - 4) continue;
    if (pinBoxes.some((pb) => pb.x < x + w && pb.x + pb.w > x && pb.y < y + h && pb.y + pb.h > y)) continue;
    return { x, y, w, h, cx, cy, label };
  }
  return null;
}

export function placeLabels(
  points: readonly Position[], pins: readonly { id: string; label: string }[],
  selected: string, size: Size, activeLegToIdx: number, obstacle?: Box | null,
): Map<string, Box> {
  const visible = (p: Position) => p.x >= 0 && p.y >= 0 && p.x <= size.width && p.y <= size.height;
  const pinR = size.width < 390 ? 12 : 22;
  const pinBoxes: Box[] = points.filter(visible).map((p) => ({ x: p.x - pinR, y: p.y - pinR, w: pinR * 2, h: pinR * 2 }));
  const labelBoxes: Box[] = obstacle ? [obstacle] : [];
  const segments: [Position, Position, boolean][] = [];
  for (let i = 1; i < points.length; i += 1) segments.push([points[i - 1]!, points[i]!, i === activeLegToIdx]);
  const labels = new Map<string, Box>();
  const order = pins.map((pin, i) => ({ pin, point: points[i]! })).sort((a, b) => Number(b.pin.id === selected) - Number(a.pin.id === selected));
  for (const { pin, point } of order) {
    if (!visible(point)) continue;
    const w = Math.min(size.width - 12, Math.min(156, Math.max(52, 16 + pin.label.length * 7.6))), h = 23;
    const centre = Math.max(4, Math.min(size.width - w - 4, point.x - w / 2));
    const pad = size.width < 390 ? 15 : 25, diag = size.width < 390 ? 13 : 20, wide = size.width < 390 ? 24 : 34;
    const candidates = [
      { x: point.x + pad, y: point.y - h / 2, bias: 0 }, { x: point.x - w - pad, y: point.y - h / 2, bias: 1 },
      { x: centre, y: point.y + pad, bias: 2 }, { x: centre, y: point.y - h - pad, bias: 3 },
      { x: point.x + diag, y: point.y - h - diag, bias: 5 }, { x: point.x - w - diag, y: point.y - h - diag, bias: 6 },
      { x: point.x + diag, y: point.y + diag, bias: 7 }, { x: point.x - w - diag, y: point.y + diag, bias: 8 },
      { x: point.x + wide, y: point.y - h / 2, bias: 12 }, { x: point.x - w - wide, y: point.y - h / 2, bias: 13 },
      { x: centre, y: point.y + wide, bias: 14 }, { x: centre, y: point.y - h - wide, bias: 15 },
    ];
    let best: { x: number; y: number; score: number } | undefined;
    for (const c of candidates) {
      if (c.x < 4 || c.y < 4 || c.x + w > size.width - 4 || c.y + h > size.height - 4) continue;
      if (pinBoxes.some((b) => b.x < c.x + w && b.x + b.w > c.x && b.y < c.y + h && b.y + b.h > c.y)) continue;
      if (labelBoxes.some((b) => b.x < c.x + w + 4 && b.x + b.w + 4 > c.x && b.y < c.y + h + 4 && b.y + b.h + 4 > c.y)) continue;
      const cross = segments.reduce((n, [a, b, act]) => n + (hitsSegment({ x: c.x, y: c.y, w, h }, a, b) ? (act ? 2000 : 1000) : 0), 0);
      const score = cross + c.bias;
      if (!best || score < best.score) best = { x: c.x, y: c.y, score };
    }
    if (!best) continue;
    const box = { x: best.x, y: best.y, w, h };
    labels.set(pin.id, box);
    labelBoxes.push(box);
  }
  return labels;
}

export interface MapDomRefs {
  layer: HTMLDivElement | null;
  scaleGroup: SVGGElement | null;
  lonLines: Array<SVGLineElement | null>;
  lonTexts: Array<SVGTextElement | null>;
  latLines: Array<SVGLineElement | null>;
  latTexts: Array<SVGTextElement | null>;
  pins: Array<HTMLButtonElement | null>;
  labels: Array<HTMLSpanElement | null>;
  legBadge: HTMLSpanElement | null;
}

export function createEmptyMapDomRefs(): MapDomRefs {
  return { layer: null, scaleGroup: null, lonLines: [], lonTexts: [], latLines: [], latTexts: [], pins: [], labels: [], legBadge: null };
}

export function paintMapCamera(
  refs: MapDomRefs,
  cam: CameraFrame,
  data: {
    size: Size;
    points: readonly Position[];
    pins: readonly { id: string; label: string }[];
    selected: string;
    longitudes: readonly { at: number }[];
    latitudes: readonly { at: number }[];
    activeLeg: { fromIdx: number; toIdx: number; label: string } | null;
  },
): void {
  const { size, points, pins, selected, longitudes, latitudes, activeLeg } = data;
  const z = cam.zoom;
  const off = offsetFromCamera(cam, size);
  if (refs.layer) {
    refs.layer.style.width = `${z * size.width}px`;
    refs.layer.style.height = `${z * size.height}px`;
    refs.layer.style.transform = `translate3d(${-off.x}px, ${-off.y}px, 0)`;
  }
  if (refs.scaleGroup) refs.scaleGroup.setAttribute("transform", `scale(${z})`);
  for (let i = 0; i < longitudes.length; i += 1) {
    const x = longitudes[i]!.at * z;
    refs.lonLines[i]?.setAttribute("x1", String(x));
    refs.lonLines[i]?.setAttribute("x2", String(x));
    refs.lonTexts[i]?.setAttribute("x", String(x));
  }
  for (let i = 0; i < latitudes.length; i += 1) {
    const y = latitudes[i]!.at * z;
    refs.latLines[i]?.setAttribute("y1", String(y));
    refs.latLines[i]?.setAttribute("y2", String(y));
    refs.latTexts[i]?.setAttribute("y", String(y - 5));
  }
  const viewPoints = points.map((p) => ({ x: p.x * z - off.x, y: p.y * z - off.y }));
  for (let i = 0; i < points.length; i += 1) {
    const el = refs.pins[i];
    if (el) el.style.transform = `translate3d(${points[i]!.x * z}px, ${points[i]!.y * z}px, 0) translate(-50%, -50%)`;
  }
  const leg = activeLeg ? placeLegBadge(viewPoints[activeLeg.fromIdx]!, viewPoints[activeLeg.toIdx]!, activeLeg.label, viewPoints, size) : null;
  if (refs.legBadge) {
    if (leg) {
      refs.legBadge.style.transform = `translate3d(${leg.cx}px, ${leg.cy}px, 0) translate(-50%, -50%)`;
      refs.legBadge.style.opacity = "1";
      refs.legBadge.style.visibility = "visible";
    } else {
      refs.legBadge.style.opacity = "0";
      refs.legBadge.style.visibility = "hidden";
    }
  }
  const labels = placeLabels(viewPoints, pins, selected, size, activeLeg?.toIdx ?? -1, leg);
  for (let i = 0; i < pins.length; i += 1) {
    const el = refs.labels[i];
    if (!el) continue;
    const box = labels.get(pins[i]!.id);
    if (box) {
      el.style.transform = `translate3d(${box.x}px, ${box.y}px, 0)`;
      el.style.maxWidth = `${box.w}px`;
      el.style.opacity = "1";
      el.style.visibility = "visible";
    } else {
      el.style.opacity = "0";
      el.style.visibility = "hidden";
    }
  }
}
