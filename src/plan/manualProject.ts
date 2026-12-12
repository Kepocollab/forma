import { readPlanFromCode, readStateDecls } from "./planCode";
import { formatDay, parseIsoDay, toIso } from "./planDates";
import { iconForName, pascal, slugId } from "./planNames";
import { buildPlanProgram } from "./planProgram";
import type { ParsedPlan } from "./planPrompt";
import { MAX_TASK_DAYS, schedulePlan } from "./planSchedule";
import { isTaskStatus, type PlanLang, type PlanTaskSpec, type PlanView } from "./planTypes";

interface Idea {
  id: string;
  parent: string;
  label: string;
}

export interface ManualPlan extends ParsedPlan {
  view: PlanView;
  selected: string;
  order: string[];
  ideas?: readonly Idea[];
}

export interface ManualProject {
  title: string;
  code: string;
  initialState: Record<string, unknown>;
}

type TaskEdit = Pick<PlanTaskSpec, "name" | "days" | "after" | "status"> & { id?: string };
export type ProjectEdit = TaskEdit | { remove: string };

export function isManualProject(code: string): boolean {
  return /^manualProject\s*=\s*ProjectPlan\(/m.test(code);
}

export function manualProjectSummary(code: string, state: Record<string, unknown> = {}): string {
  const plan = isManualProject(code) && readPlanFromCode(code, state);
  if (!plan) return "";
  const fr = plan.lang === "fr";
  if (!plan.tasks.length) return fr ? "Ajouter une première tâche" : "Add a first task";
  const result = schedulePlan(plan.start, plan.tasks);
  const completed = plan.tasks.filter((task) => task.status === "done").length;
  const count = `${completed}/${plan.tasks.length}`;
  return result.ok ? `${count} · ${fr ? "Fin le" : "Ends"} ${formatDay(result.schedule.release, plan.lang)}` : count;
}

export function defaultProjectTitle(lang: PlanLang): string {
  return lang === "fr" ? "Nouveau projet" : "New project";
}

export function buildEmptyProject(lang: PlanLang, now = new Date()): ManualProject {
  const start = toIso({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
  return program({
    lang, start, title: defaultProjectTitle(lang), tasks: [], view: "planning", selected: "", order: [],
  });
}

/** Exclude the task and every downstream task before the user can create a cycle. */
export function eligibleParents(tasks: readonly PlanTaskSpec[], id: string): PlanTaskSpec[] {
  const forbidden = new Set([id]);
  let size = 0;
  while (forbidden.size !== size) {
    size = forbidden.size;
    for (const task of tasks) if (task.after.some((dep) => forbidden.has(dep))) forbidden.add(task.id);
  }
  return tasks.filter((task) => !forbidden.has(task.id));
}

function newId(tasks: PlanTaskSpec[], name: string) {
  const taken = new Set(tasks.map((task) => task.id));
  const keys = new Set(tasks.map((task) => pascal(task.id)));
  // "A 1" and "A1" are distinct slugs but would otherwise bind the same OpenUI state.
  let id = slugId(name, taken);
  while (keys.has(pascal(id))) {
    taken.add(id);
    id = slugId(name, taken);
  }
  return id;
}

function dependencies(task: PlanTaskSpec, parents: string[]): PlanTaskSpec {
  const after = [...new Set(parents)];
  const overlaps = task.overlaps && Object.fromEntries(Object.entries(task.overlaps).filter(([id]) => after.includes(id)));
  return { ...task, after, overlaps };
}

/** Keep mind-map ids and labels stable across a title change or a structural edit. */
function ideaKey(idea: Idea): string {
  const number = /-idea-(\d+)$/.exec(idea.id)?.[1];
  return number ? `i${pascal(idea.parent)}${number}` : `i${pascal(idea.id)}`;
}

function program(plan: ManualPlan, removed?: string): ManualProject {
  const ids = plan.tasks.map((task) => task.id);
  const order = [...new Set([...plan.order.filter((id) => ids.includes(id)), ...ids])];
  const selected = ids.includes(plan.selected) ? plan.selected : order[0] ?? "";
  const ideas = plan.ideas?.filter((idea) => ids.includes(idea.parent)) ?? [];
  const lines = buildPlanProgram(plan, plan.view).split("\n").map((line) => {
    if (line === "root = Surface([plan])") return "root = Surface([manualProject])";
    if (line.startsWith("plan = ProjectPlan(")) {
      const head = line.replace(/^plan =/, "manualProject =");
      return ideas.length ? `${head.slice(0, -1)}, [${ideas.map(ideaKey).join(", ")}])` : head;
    }
    if (line.startsWith("$selected =")) return `$selected = ${JSON.stringify(selected)}`;
    if (line.startsWith("$order =")) return `$order = ${JSON.stringify(order.join(","))}`;
    return line;
  });
  for (const idea of ideas) {
    const key = ideaKey(idea);
    lines.push(`$${key} = ${JSON.stringify(idea.label)}`,
      `${key} = PlanIdea(${JSON.stringify(idea.id)}, ${JSON.stringify(idea.parent)}, $${key})`);
  }
  const code = lines.join("\n");
  const initialState = Object.fromEntries(readStateDecls(code));
  // The host merges changes into persisted live state. Explicit undefined removes old bindings.
  if (removed) {
    for (const prefix of ["$d", "$s", "$o"]) initialState[prefix + pascal(removed)] = undefined;
    for (const idea of plan.ideas ?? []) if (idea.parent === removed) initialState[`$${ideaKey(idea)}`] = undefined;
  }
  return { code, title: plan.title, initialState };
}

/** Preview and commit use the same validated calendar and the same dependency rules. */
function resolveProjectEdit(plan: ManualPlan, change?: ProjectEdit) {
  const title = plan.title.trim() || defaultProjectTitle(plan.lang);
  if (!parseIsoDay(plan.start)) return null;
  let { tasks, selected } = plan;
  let removed: string | undefined;
  if (change && "remove" in change) {
    if (!tasks.some((task) => task.id === change.remove)) return null;
    removed = change.remove;
    tasks = tasks.filter((task) => task.id !== removed)
      .map((task) => dependencies(task, task.after.filter((id) => id !== removed)));
  } else if (change) {
    const name = change.name.trim();
    const old = tasks.find((task) => task.id === change.id);
    if (!name || (change.id && !old) || !isTaskStatus(change.status)) return null;
    const days = old?.fixed ? 1 : change.days;
    if (!Number.isInteger(days) || days < 1 || days > MAX_TASK_DAYS) return null;
    const id = old?.id ?? newId(tasks, name);
    const next = dependencies({
      ...old, id, name, status: change.status, after: [], days, icon: iconForName(name), fixed: old?.fixed ?? false,
    }, change.after);
    tasks = old ? tasks.map((task) => task.id === id ? next : task) : [...tasks, next];
    selected = id;
  }
  const next = { ...plan, title, tasks, selected };
  if (tasks.length) {
    const result = schedulePlan(plan.start, tasks);
    if (!result.ok || !parseIsoDay(result.schedule.release)) return null;
    return { next, removed, schedule: result.schedule };
  }
  return { next, removed, schedule: null };
}

export function projectEditTiming(plan: ManualPlan, change?: ProjectEdit) {
  const proposal = resolveProjectEdit(plan, change);
  if (!proposal?.schedule) return null;
  const { schedule, next } = proposal;
  const task = change && "name" in change ? schedule.byId.get(next.selected) : undefined;
  return { start: task?.start ?? next.start, end: task?.end ?? schedule.release, release: schedule.release };
}

/** One atomic edit from current OpenUI values. Invalid input never replaces the last valid schedule. */
export function editManualProject(plan: ManualPlan, change?: ProjectEdit): ManualProject | null {
  const proposal = resolveProjectEdit(plan, change);
  return proposal ? program(proposal.next, proposal.removed) : null;
}
