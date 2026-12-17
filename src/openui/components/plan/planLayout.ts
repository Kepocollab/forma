import type { PlanSchedule, ScheduledTask } from "@/plan/planTypes";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Column (fractional) and lane of every task in the dependency graph. */
export interface GraphSlot {
  col: number;
  lane: number;
  alone: boolean;
}

export interface GraphLayout {
  slots: Map<string, GraphSlot>;
  depth: number;
  lanes: number;
}

/**
 * Column = forward depth placed between its longest upstream and downstream chains
 * (x = Lf + (D − Lf − Lb) · Lf / (Lf + Lb)), so a parallel branch sits between the
 * steps it runs beside. Lanes are assigned greedily by column overlap.
 */
export function graphLayout(schedule: PlanSchedule): GraphLayout {
  const tasks = schedule.tasks;
  const forward = new Map<string, number>();
  for (const id of schedule.topo) {
    const task = schedule.byId.get(id) as ScheduledTask;
    forward.set(id, task.after.reduce((max, dep) => Math.max(max, (forward.get(dep) ?? 0) + 1), 0));
  }
  const successors = new Map<string, string[]>();
  for (const task of tasks) for (const dep of task.after) successors.set(dep, [...(successors.get(dep) ?? []), task.id]);
  const backward = new Map<string, number>();
  for (const id of [...schedule.topo].reverse()) {
    backward.set(id, (successors.get(id) ?? []).reduce((max, next) => Math.max(max, (backward.get(next) ?? 0) + 1), 0));
  }
  const depth = Math.max(1, ...tasks.map((task) => (forward.get(task.id) ?? 0) + (backward.get(task.id) ?? 0)));
  const cols = new Map<string, number>();
  for (const task of tasks) {
    const lf = forward.get(task.id) ?? 0;
    const lb = backward.get(task.id) ?? 0;
    cols.set(task.id, lf + lb === 0 ? 0 : lf + ((depth - lf - lb) * lf) / (lf + lb));
  }
  const order = [...tasks].sort((a, b) => (cols.get(a.id) ?? 0) - (cols.get(b.id) ?? 0));
  const laneEnds: number[] = [];
  const slots = new Map<string, GraphSlot>();
  for (const task of order) {
    const col = cols.get(task.id) ?? 0;
    const overlaps = tasks.some((other) => other.id !== task.id && Math.abs((cols.get(other.id) ?? 0) - col) < 1 - 1e-9);
    if (!overlaps) {
      slots.set(task.id, { col, lane: 0, alone: true });
      continue;
    }
    let lane = laneEnds.findIndex((end) => end <= col + 1e-9);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(0);
    }
    laneEnds[lane] = col + 1;
    slots.set(task.id, { col, lane, alone: false });
  }
  return { slots, depth, lanes: Math.max(1, laneEnds.length) };
}

export function laneFactor(slot: GraphSlot, lanes: number): number {
  if (slot.alone || lanes <= 1) return 0.5;
  return slot.lane / (lanes - 1);
}

export const DESKTOP_STAGE = 308;
export const MOBILE_STAGE = 388;

/** Scene height grows cleanly with longer content (more lanes, rows or steps). */
export function stageHeight(view: "diagram" | "planning" | "blocks" | "kanban", layout: GraphLayout, count: number, mobile: boolean): number {
  if (count <= 3 && view !== "kanban") {
    if (view === "planning") return Math.max(152, 40 + count * (mobile ? 52 : 48));
    if (view === "blocks") return mobile ? 276 : 268;
    return mobile ? Math.max(220, Math.ceil(84 + layout.depth * 84))
      : Math.max(220, 44 + layout.lanes * 108 + (layout.lanes - 1) * 16);
  }
  if (mobile) {
    if (view === "diagram") return Math.max(MOBILE_STAGE, Math.ceil(84 + layout.depth * 88));
    if (view === "planning") return Math.max(MOBILE_STAGE, 40 + count * 52);
    if (view === "kanban") return Math.max(MOBILE_STAGE, 3 * 54 + count * 62);
    return 332;
  }
  if (view === "diagram") return Math.max(DESKTOP_STAGE, 44 + layout.lanes * 110 + (layout.lanes - 1) * 16);
  if (view === "planning") return Math.max(DESKTOP_STAGE, 40 + count * 48);
  if (view === "kanban") return Math.max(DESKTOP_STAGE, 64 + count * 88);
  return DESKTOP_STAGE;
}

export function diagramBoxes(schedule: PlanSchedule, layout: GraphLayout, W: number, H: number, mobile: boolean): Map<string, Box> {
  const out = new Map<string, Box>();
  const D = layout.depth;
  if (mobile) {
    const L = Math.max(2, layout.lanes);
    const w = Math.min(160, Math.floor((W - 22) / L));
    const h = 76;
    const mid = (W - w) / 2;
    const left = Math.round((W - w * 2 - Math.min(55, W - 2 * w)) / 2);
    const span = W - w - 2 * left;
    const unit = (H - h - 20) / D;
    for (const task of schedule.tasks) {
      const slot = layout.slots.get(task.id) as GraphSlot;
      const x = slot.alone || layout.lanes <= 1 ? mid : left + (span * slot.lane) / (layout.lanes - 1);
      out.set(task.id, { x, y: 10 + slot.col * unit, w, h });
    }
    return out;
  }
  const unitGuess = (W - Math.min(200, Math.floor(W * 0.24)) - 12) / D;
  const w = Math.min(212, Math.floor(W * 0.25), Math.floor(unitGuess * 0.86));
  const h = W < 530 ? 94 : 108;
  const unit = (W - w - 12) / D;
  for (const task of schedule.tasks) {
    const slot = layout.slots.get(task.id) as GraphSlot;
    out.set(task.id, { x: 6 + unit * slot.col, y: 18 + (H - h - 36) * laneFactor(slot, layout.lanes), w, h });
  }
  return out;
}

export interface PlanningGrid {
  left: number;
  unit: number;
  limit: number;
  row: number;
  step: number;
}

export function planningGrid(releaseDay: number, W: number, H: number, count: number, manual = false): PlanningGrid {
  const left = W < 300 ? 92 : W < 500 ? 128 : Math.min(220, Math.round(W * 0.24));
  const limit = manual && releaseDay <= 7 ? 7 : Math.max(manual ? 8 : 16, Math.ceil(releaseDay / 4) * 4);
  const unit = Math.max(0, W - left) / limit;
  return { left, unit, limit, row: (H - 40) / Math.max(1, count), step: unit < 15 ? 4 : unit < 28 ? 3 : 2 };
}

export function planningBoxes(schedule: PlanSchedule, grid: PlanningGrid, mobile: boolean): Map<string, Box> {
  const out = new Map<string, Box>();
  const bh = mobile ? 34 : 32;
  const maxSpan = grid.limit * grid.unit;
  schedule.tasks.forEach((task, i) => {
    const cy = 27 + grid.row * (i + 0.5);
    const w = Math.min(maxSpan, Math.max(8, task.days * grid.unit - 3));
    const x = grid.left + Math.max(0, Math.min((task.startDay - 1) * grid.unit, maxSpan - w));
    out.set(task.id, { x, y: cy - bh / 2, w, h: bh });
  });
  return out;
}

/** Pixel snap so card edges land on device pixels even when the scene sits on a fractional offset. */
export function snapBox(box: Box, offsetX: number, offsetY: number, ratio = 1): Box {
  const snap = (offset: number, value: number) => Math.round((offset + value) * ratio) / ratio - offset;
  return { ...box, x: snap(offsetX, box.x), y: snap(offsetY, box.y) };
}

export function linkPath(from: Box, to: Box, vertical: boolean, shiftFrom = 0, shiftTo = 0): string {
  if (vertical) {
    const x = from.x + from.w / 2 + shiftFrom;
    const y = from.y + from.h;
    const xx = to.x + to.w / 2 + shiftTo;
    const yy = to.y;
    return `M ${x} ${y} C ${x} ${y + (yy - y) * 0.51} ${xx} ${yy - (yy - y) * 0.51} ${xx} ${yy}`;
  }
  const x = from.x + from.w + shiftFrom;
  const y = from.y + from.h / 2;
  const xx = to.x + shiftTo;
  const yy = to.y + to.h / 2;
  return `M ${x} ${y} C ${x + (xx - x) * 0.47} ${y} ${xx - (xx - x) * 0.47} ${yy} ${xx} ${yy}`;
}
