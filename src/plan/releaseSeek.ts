import type { PlanSchedule, ScheduledTask } from "./planTypes";
import { criticalPath, schedulePlan } from "./planSchedule";

interface Cut {
  id: string;
  name: string;
  from: number;
  max: number;
  exactCut?: number;
}
interface EarlierOption extends Cut { to: number; gain: number }
interface End { flat: number; down: number; up: number }

/**
 * Vary a single duration by -x days. Every resulting end is the maximum of
 * three affine terms: flat, down - x, up + x. The last term matters if a
 * shrinking task stops overlapping its child. A reverse lookup then costs a
 * filter, not a reschedule of every candidate on every slider tick.
 */
function limitFor(source: PlanSchedule, chosen: ScheduledTask): Cut | null {
  const ends = new Map<string, End>();
  let bound = chosen.days - 1;
  let exactCut: number | undefined;
  let flatEnd = 0;
  let risingEnd = -Infinity;
  for (const id of source.topo) {
    const t = source.byId.get(id);
    if (!t) return null;
    const end = { flat: t.days, down: -Infinity, up: -Infinity };
    if (t === chosen) {
      // Incoming edges clip overlap at the new duration, never before parent end.
      end.flat = 0;
      for (const dep of t.after) end.flat = Math.max(end.flat, source.byId.get(dep)?.endDay ?? 0);
      end.down = t.endDay;
    } else for (const dep of t.after) {
      const parent = source.byId.get(dep);
      const p = ends.get(dep);
      if (!parent || !p) return null;
      const overlap = t.fixed ? 0 : Math.min(t.overlaps?.[dep] ?? 0, parent.days, t.days);
      const distance = t.days - overlap;
      end.flat = Math.max(end.flat, p.flat + distance);
      end.down = Math.max(end.down, p.down + distance);
      end.up = Math.max(end.up, p.up + distance);
      if (parent === chosen) {
        // Subtracting min(overlap, parent.days - x) contributes two more terms.
        end.up = Math.max(end.up, p.flat + t.days - parent.days);
        end.flat = Math.max(end.flat, p.down + t.days - parent.days);
      }
    }
    ends.set(id, end);
    if (t.status !== "todo") {
      // A protected task must keep both dates. If it has no constant support,
      // only a crossing with the rising term can restore the original end.
      const crossing = t.endDay - end.up;
      bound = Math.min(bound, crossing);
      if (end.flat < t.endDay) {
        if (!Number.isFinite(crossing) || (exactCut !== undefined && exactCut !== crossing)) return null;
        exactCut = crossing;
      }
    }
    flatEnd = Math.max(flatEnd, end.flat);
    risingEnd = Math.max(risingEnd, end.up);
  }
  if (bound < 1 || (exactCut !== undefined && exactCut > bound)) return null;
  const room = source.releaseDay - risingEnd;
  const max = Math.min(source.releaseDay - flatEnd, exactCut === undefined
    ? Math.min(bound, Math.floor(room / 2)) : Math.min(exactCut, room - exactCut));
  return max > 0 ? { id: chosen.id, name: chosen.name, from: chosen.days, max, exactCut } : null;
}

export function releaseCuts(source: PlanSchedule): Cut[] {
  const path = criticalPath(source);
  const cuts: Cut[] = [];
  for (const t of source.tasks) {
    if (!path.has(t.id) || t.fixed || t.status !== "todo" || t.days <= 1) continue;
    const cut = limitFor(source, t);
    if (cut) cuts.push(cut);
  }
  return cuts;
}

export function earlierOptions(source: PlanSchedule, gain: number, cuts = releaseCuts(source)): EarlierOption[] {
  if (!Number.isInteger(gain) || gain <= 0 || gain >= source.releaseDay) return [];
  return cuts.filter(c => c.exactCut !== undefined ? gain === c.max : gain <= c.max)
    .map(c => ({ ...c, gain, to: c.from - (c.exactCut ?? gain) }))
    .sort((a, b) => b.to / b.from - a.to / a.from);
}

/** Verify the one selected option against the normal scheduler before showing or applying it. */
export function previewCut(source: PlanSchedule, option?: EarlierOption): PlanSchedule | null {
  if (!option) return null;
  const task = source.byId.get(option.id);
  if (!task || task.fixed || task.status !== "todo" || task.days !== option.from) return null;
  const result = schedulePlan(source.start, source.tasks.map(t => t === task ? { ...t, days: option.to } : t));
  if (!result.ok || result.schedule.releaseDay !== source.releaseDay - option.gain) return null;
  if (source.tasks.some(t => t.status !== "todo" && t.startDay !== result.schedule.byId.get(t.id)?.startDay)) return null;
  return result.schedule;
}

export function shiftedStarts(before: PlanSchedule, after: PlanSchedule) {
  const moves = [];
  for (const id of before.topo) {
    const first = before.byId.get(id);
    const last = after.byId.get(id);
    if (!first || !last || first.start === last.start || (first.fixed && first.id === before.sinkId)) continue;
    moves.push({ name: last.name, from: first.start, to: last.start });
  }
  return moves;
}
