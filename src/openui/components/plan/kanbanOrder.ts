import type { ScheduledTask, TaskStatus } from "@/plan/planTypes";

/** Tickets of one lane in the persisted order. */
export function laneTickets(tasks: readonly ScheduledTask[], order: readonly string[], status: TaskStatus): ScheduledTask[] {
  const rank = new Map(order.map((id, index) => [id, index]));
  return tasks.filter((task) => task.status === status).sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
}

/**
 * Global order after dropping `id` at `index` among the other tickets of the target lane
 * (works for an empty lane and for a move inside the same lane).
 */
export function reorder(order: readonly string[], laneIds: readonly string[], id: string, index: number): string[] {
  const without = order.filter((item) => item !== id);
  const siblings = laneIds.filter((item) => item !== id);
  const clamped = Math.max(0, Math.min(siblings.length, index));
  if (siblings.length === 0) return [...without, id];
  const anchor = siblings[clamped];
  if (anchor !== undefined) {
    const at = without.indexOf(anchor);
    return [...without.slice(0, at), id, ...without.slice(at)];
  }
  const at = without.indexOf(siblings[siblings.length - 1] ?? "") + 1;
  return [...without.slice(0, at), id, ...without.slice(at)];
}

/** Drop index from the pointer against the vertical midpoints of the other tickets. */
export function dropIndex(pointerY: number, rects: ReadonlyArray<{ id: string; top: number; height: number }>, id: string): number {
  const others = rects.filter((rect) => rect.id !== id);
  const at = others.findIndex((rect) => pointerY < rect.top + rect.height / 2);
  return at < 0 ? others.length : at;
}
