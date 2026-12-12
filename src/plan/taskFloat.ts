import type { PlanSchedule } from "./planTypes";

/**
 * Extra calendar days for one task without delaying release. One reverse pass,
 * independent of the UI's duration cap. Overlaps can move a start *earlier*
 * when a task grows, so neither critical-path membership nor just the current
 * start tells us how much room is left.
 */
export function taskFloat(schedule: PlanSchedule, taskId: string): number | null {
  const { byId, releaseDay, topo } = schedule;
  const selected = byId.get(taskId);
  if (!selected || selected.fixed) return null;

  // If duration is d, its end is max(latest parent end, offset + d).
  let offset = 0;
  for (const id of selected.after) {
    const parent = byId.get(id);
    if (!parent) return null;
    const overlap = Math.min(selected.overlaps?.[id] ?? 0, parent.days);
    offset = Math.max(offset, parent.endDay - overlap);
  }

  let maxDays = releaseDay - offset;
  const latestEnd = new Map<string, number>();
  for (let i = topo.length - 1; i >= 0; i--) {
    const id = topo[i];
    if (!id || id === taskId) continue;
    const task = byId.get(id);
    if (!task) return null;
    const budget = (latestEnd.get(id) ?? releaseDay) - task.days;
    for (const dep of task.after) {
      const parent = byId.get(dep);
      if (!parent) return null;
      const limit = task.fixed ? 0 : Math.min(task.overlaps?.[dep] ?? 0, task.days);
      if (dep === taskId) {
        // end(d) - min(d, limit) must fit. Only offset + d - limit can
        // get worse as d increases. Other terms already fit the schedule.
        maxDays = Math.min(maxDays, budget + limit - offset);
      } else {
        const deadline = budget + Math.min(limit, parent.days);
        latestEnd.set(dep, Math.min(latestEnd.get(dep) ?? releaseDay, deadline));
      }
    }
  }
  return maxDays >= selected.days ? maxDays - selected.days : null;
}
