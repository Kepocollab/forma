import type { ParsedPlan } from "./planPrompt";
import { criticalPath, schedulePlan } from "./planSchedule";
import { pascal } from "./planNames";
import { formatOverlaps, type PlanTaskSpec, type PlanView } from "./planTypes";

function q(value: string): string {
  return JSON.stringify(value);
}

/** Blocks scale: enough levels to sculpt a third beyond the longest initial task, never fewer than 8. */
export function blockScale(tasks: readonly PlanTaskSpec[]): number {
  const longest = tasks.reduce((max, task) => Math.max(max, task.fixed ? 1 : task.days), 1);
  return Math.max(8, Math.ceil((longest * 4) / 3));
}

/** The longest task on the critical path: the lever most worth sculpting first. */
export function defaultSelection(plan: ParsedPlan): string {
  const result = schedulePlan(plan.start, plan.tasks);
  if (!result.ok) return plan.tasks[0]?.id ?? "";
  const critical = criticalPath(result.schedule);
  let best: PlanTaskSpec | undefined;
  for (const task of plan.tasks) {
    if (!critical.has(task.id) || task.fixed) continue;
    if (!best || task.days > best.days) best = task;
  }
  return best?.id ?? plan.tasks[0]?.id ?? "";
}

function taskLine(task: PlanTaskSpec, emitOverlapVar: boolean): string {
  const name = pascal(task.id);
  const days = task.fixed ? "1" : `$d${name}`;
  const after = `[${task.after.map(q).join(", ")}]`;
  if (emitOverlapVar) {
    return `${statementName(task.id)} = PlanTask(${q(task.id)}, ${q(task.name)}, ${days}, ${after}, $s${name}, ${q(task.icon)}, false, $o${name})`;
  }
  const fixed = task.fixed ? ", true" : "";
  return `${statementName(task.id)} = PlanTask(${q(task.id)}, ${q(task.name)}, ${days}, ${after}, $s${name}, ${q(task.icon)}${fixed})`;
}

/** Task statements are "t" + PascalCase id so no task can collide with root or plan. */
export function statementName(id: string): string {
  return `t${pascal(id)}`;
}

/**
 * Positional OpenUI Lang 1.0 program. Each task streams as its own state lines followed by its
 * PlanTask statement, so the plan grows step by step while the stream arrives.
 */
export function buildPlanProgram(plan: ParsedPlan, view: PlanView = "diagram"): string {
  const result = schedulePlan(plan.start, plan.tasks);
  const baseline = result.ok ? result.schedule.release : plan.start;
  const refs = plan.tasks.map((task) => statementName(task.id)).join(", ");
  const lines = [
    "root = Surface([plan])",
    `plan = ProjectPlan(${q(plan.title)}, ${q(plan.start)}, [${refs}], $view, $selected, ${q(baseline)}, ${q(plan.lang)}, ${blockScale(plan.tasks)}, $order)`,
    `$view = ${q(view)}`,
    `$selected = ${q(defaultSelection(plan))}`,
    `$order = ""`,
  ];
  for (const task of plan.tasks) {
    const name = pascal(task.id);
    const hasOverlap = !task.fixed && task.overlaps !== undefined;
    if (!task.fixed) lines.push(`$d${name} = ${task.days}`);
    lines.push(`$s${name} = ${q(task.status)}`);
    if (hasOverlap) lines.push(`$o${name} = ${q(formatOverlaps(task.overlaps))}`);
    lines.push(taskLine(task, hasOverlap));
  }
  return lines.join("\n");
}
