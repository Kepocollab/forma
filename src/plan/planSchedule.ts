import { isoForDay, parseIsoDay } from "./planDates";
import type { PlanIssue, PlanSchedule, PlanTaskSpec, ScheduleResult, ScheduledTask } from "./planTypes";

export const MAX_TASK_DAYS = 365;

export function clampDays(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_TASK_DAYS, Math.max(1, Math.round(value)));
}

/** Validates ids, dependencies and durations before any arithmetic happens. */
export function validatePlan(start: string, tasks: readonly PlanTaskSpec[]): PlanIssue[] {
  const issues: PlanIssue[] = [];
  if (!parseIsoDay(start)) issues.push({ kind: "invalid-date", value: start });
  if (tasks.length === 0) issues.push({ kind: "empty" });
  const seen = new Set<string>();
  for (const task of tasks) {
    if (seen.has(task.id)) issues.push({ kind: "duplicate-id", id: task.id });
    seen.add(task.id);
    if (!Number.isFinite(task.days) || task.days < 1 || task.days > MAX_TASK_DAYS) issues.push({ kind: "invalid-duration", id: task.id });
  }
  for (const task of tasks) {
    for (const dep of task.after) {
      if (!seen.has(dep)) issues.push({ kind: "unknown-dependency", id: task.id, missing: dep });
    }
    if (task.overlaps) {
      for (const [parent, value] of Object.entries(task.overlaps)) {
        if (value === 0) continue;
        const validInt = Number.isInteger(value) && value >= 0;
        const hasParent = task.after.includes(parent);
        if (!validInt || !hasParent || task.fixed) {
          issues.push({ kind: "invalid-overlap", id: task.id, parent });
        }
      }
    }
  }
  return issues;
}

/** Kahn topological order, stable on input order. Returns the ids caught in a cycle when one exists. */
export function topologicalOrder(tasks: readonly PlanTaskSpec[]): { order: string[]; cycle: string[] } {
  const indegree = new Map<string, number>();
  const successors = new Map<string, string[]>();
  for (const task of tasks) {
    indegree.set(task.id, 0);
    successors.set(task.id, []);
  }
  for (const task of tasks) {
    for (const dep of new Set(task.after)) {
      if (!successors.has(dep)) continue;
      successors.get(dep)?.push(task.id);
      indegree.set(task.id, (indegree.get(task.id) ?? 0) + 1);
    }
  }
  const order: string[] = [];
  const ready = tasks.filter((task) => indegree.get(task.id) === 0).map((task) => task.id);
  const position = new Map(tasks.map((task, index) => [task.id, index]));
  while (ready.length > 0) {
    ready.sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0));
    const id = ready.shift() as string;
    order.push(id);
    for (const next of successors.get(id) ?? []) {
      const remaining = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) ready.push(next);
    }
  }
  const cycle = tasks.filter((task) => !order.includes(task.id)).map((task) => task.id);
  return { order, cycle };
}

function edgeBoundedOverlap(parentDays: number, taskDays: number, overlaps: Record<string, number> | undefined, dep: string): number {
  const raw = overlaps?.[dep] ?? 0;
  if (!Number.isInteger(raw) || raw <= 0) return 0;
  return Math.min(raw, Math.min(parentDays, taskDays));
}

/**
 * Forward pass: a task starts at max(1, parent.endDay + 1 - boundedOverlap); end is inclusive.
 * Status never changes a duration. Invalid input returns issues so callers keep their last valid schedule.
 */
export function schedulePlan(start: string, tasks: readonly PlanTaskSpec[]): ScheduleResult {
  const issues = validatePlan(start, tasks);
  if (issues.length > 0) return { ok: false, issues };
  const { order, cycle } = topologicalOrder(tasks);
  if (cycle.length > 0) return { ok: false, issues: [{ kind: "cycle", ids: cycle }] };

  const specs = new Map(tasks.map((task) => [task.id, task]));
  const byId = new Map<string, ScheduledTask>();
  for (const id of order) {
    const spec = specs.get(id) as PlanTaskSpec;
    const days = spec.fixed ? 1 : Math.round(spec.days);
    let startDay = 1;
    let rank = 0;
    for (const dep of spec.after) {
      const parent = byId.get(dep);
      if (!parent) continue;
      const overlap = spec.fixed ? 0 : edgeBoundedOverlap(parent.days, days, spec.overlaps, dep);
      startDay = Math.max(startDay, Math.max(1, parent.endDay + 1 - overlap));
      rank = Math.max(rank, parent.rank + 1);
    }
    const endDay = startDay + days - 1;
    byId.set(id, {
      ...spec,
      days,
      startDay,
      endDay,
      start: isoForDay(start, startDay),
      end: isoForDay(start, endDay),
      rank,
    });
  }
  const scheduled = tasks.map((task) => byId.get(task.id) as ScheduledTask);
  const hasSuccessor = new Set(tasks.flatMap((task) => task.after));
  let sink = scheduled[scheduled.length - 1] as ScheduledTask;
  for (const task of scheduled) {
    if (hasSuccessor.has(task.id)) continue;
    if (hasSuccessor.has(sink.id) || task.endDay >= sink.endDay) sink = task;
  }
  const releaseDay = scheduled.reduce((max, task) => Math.max(max, task.endDay), 0);
  const schedule: PlanSchedule = {
    start,
    tasks: scheduled,
    byId,
    topo: order,
    sinkId: sink.id,
    releaseDay,
    release: isoForDay(start, releaseDay),
  };
  return { ok: true, schedule };
}

/** Ids on the longest path into the sink (ties keep every tied predecessor). */
export function criticalPath(schedule: PlanSchedule): Set<string> {
  const critical = new Set<string>();
  const visit = (id: string) => {
    if (critical.has(id)) return;
    critical.add(id);
    const task = schedule.byId.get(id);
    if (!task) return;
    for (const dep of task.after) {
      const parent = schedule.byId.get(dep);
      if (!parent) continue;
      const overlap = task.fixed ? 0 : edgeBoundedOverlap(parent.days, task.days, task.overlaps, dep);
      if (Math.max(1, parent.endDay + 1 - overlap) === task.startDay) visit(dep);
    }
  };
  visit(schedule.sinkId);
  return critical;
}
