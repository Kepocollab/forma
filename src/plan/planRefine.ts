import { readCall, readPlanFromCode, type CodePlan } from "./planCode";
import { iconForName, pascal, slugId } from "./planNames";
import { statementName } from "./planProgram";
import { foldKey, hasKey, hasPair, splitClauses, splitSentences, tokenize, type Token } from "./planTokens";
import { classifyPlanCommand, TASK_MARKERS } from "./planCommand";
export { classifyPlanCommand } from "./planCommand";
import type { PlanView, TaskStatus } from "./planTypes";
import { expandIdeas, wantsIdeas } from "./planIdeas";

export type PlanRefineResult =
  | { kind: "state"; changes: Record<string, unknown> }
  | { kind: "code"; code: string; changes: Record<string, unknown> }
  | { kind: "error"; message: string };

const VIEW_WORDS: ReadonlyArray<readonly [PlanView, readonly string[]]> = [
  ["diagram", ["diagramme", "diagram", "graphe", "graph", "reseau", "network", "dependances", "dependencies"]],
  ["planning", ["planning", "gantt", "timeline", "chronologie", "frise", "echeancier"]],
  ["blocks", ["blocs", "bloc", "blocks", "block", "relief", "tours", "towers", "cubes"]],
  ["kanban", ["kanban", "tableau", "board", "colonnes", "columns", "statuts", "statuses"]],
  ["calendar", ["calendrier", "calendar", "agenda"]],
  ["mindmap", ["mindmap", "mentale", "mind"]],
];
const SKIP = new Set(["a", "au", "aux", "de", "des", "du", "d", "l", "la", "le", "les", "un", "une", "to", "the", "a", "of", "from", "by", "for", "on", "en", "as", "mark", "marque", "passe", "met", "mets", "move", "set", "make", "jour", "jours", "day", "days", "j", "d", "comme", "est", "sont", "is", "are"]);

function viewIn(tokens: readonly Token[]): PlanView | null {
  for (const [view, words] of VIEW_WORDS) if (hasKey(tokens, words)) return view;
  if (hasPair(tokens, "carte", "mentale") || hasPair(tokens, "mind", "map")) return "mindmap";
  return null;
}

function statusIn(tokens: readonly Token[]): TaskStatus | null {
  if (hasKey(tokens, ["termine", "terminee", "termines", "fini", "finie", "fait", "faite", "done", "finished", "complete", "completed"])) return "done";
  if (hasPair(tokens, "en", "cours") || hasPair(tokens, "in", "progress") || hasKey(tokens, ["doing", "started", "commence", "demarre", "ongoing"])) return "doing";
  if (hasPair(tokens, "a", "faire") || hasPair(tokens, "to", "do") || hasKey(tokens, ["todo", "backlog"])) return "todo";
  return null;
}

function stem(key: string): string {
  return key.endsWith("s") || key.endsWith("x") ? key.slice(0, -1) : key;
}

function findTask(tokens: readonly Token[], plan: CodePlan, skip: ReadonlySet<number> = new Set()) {
  const query = tokens.flatMap((token, i) => skip.has(i) || token.num !== null || SKIP.has(token.key) || token.key.length < 2 ? [] : [stem(token.key)]);
  const best = plan.tasks.map(task => {
    const words = foldKey(task.name).split(/\s+/).filter(word => !SKIP.has(word)).map(stem);
    const exactName = words.length > 0 && query.some((_, index) => words.every((word, j) => query[index + j] === word));
    const exactId = tokens.some((token, i) => !skip.has(i) && task.id === token.key);
    const exactWords = new Set(query.filter(word => words.includes(word))).size;
    const prefix = query.some(q => q.length >= 4 && words.some(w => w.length >= 4 && (q.startsWith(w) || w.startsWith(q))));
    const score = exactId ? 200 : exactName ? 100 + words.length : exactWords > 0 ? 10 + exactWords : prefix ? 1 : 0;
    return { task, score };
  }).sort((a, b) => b.score - a.score);
  const first = best[0];
  return first && first.score > 0 && first.score !== best[1]?.score ? first.task : undefined;
}

function addTask(code: string, plan: CodePlan, tokens: readonly Token[], at: number, days: number): PlanRefineResult | null {
  const relationAt = tokens.findIndex((token, i) => i > at + 1 && ["apres", "after", "entre", "between", "avant", "before"].includes(token.key));
  const relation = tokens[relationAt]?.key ?? "";
  const anchor = relationAt === -1 ? [] : tokens.slice(relationAt + 1);
  const title = (words: readonly Token[]) => words.filter(token =>
    token.sep === "" && !SKIP.has(token.key) && !TASK_MARKERS.includes(token.key) && !["named", "nommee", "appelee", "called"].includes(token.key));
  const before = title(tokens.slice(1, at));
  const nameTokens = before.length ? before : title(tokens.slice(at + 2, relationAt === -1 ? undefined : relationAt));
  const raw = nameTokens.map(token => token.raw).join(" ").trim();
  const unavailable = { kind: "error" as const, message: plan.lang === "fr"
    ? "Précise le nom et la durée de la tâche, ainsi que les étapes entre lesquelles l’ajouter."
    : "Give the task name, duration, and the exact steps it belongs between." };
  if (!raw || raw.length > 72 || /^(?:avant|apres|before|after)\b/iu.test(raw)) return unavailable;
  const name = raw.charAt(0).toUpperCase() + raw.slice(1);
  const id = slugId(name, new Set(plan.tasks.map(task => task.id)));

  const between = ["entre", "between"].includes(relation);
  const cross = between ? anchor.findIndex(token => ["and", "et"].includes(token.key)) : -1;
  if (between && cross < 1) return unavailable;
  if (["avant", "before"].includes(relation)) return unavailable;
  const ref = relationAt < 0 ? undefined : findTask(between ? anchor.slice(0, cross) : anchor, plan);
  const right = between ? findTask(anchor.slice(cross + 1), plan) : undefined;
  if (relationAt >= 0 && (!ref || ref.fixed)) return unavailable;
  if (between && (!ref || !right || !right.after.includes(ref.id) || right.overlaps?.[ref.id])) return unavailable;
  const milestone = plan.tasks.find(task => task.fixed);
  const body = plan.tasks.filter(task => !task.fixed);
  const predecessor = ref ?? body.at(-1);
  const after = predecessor ? [predecessor.id] : [];
  const nextTask = right ?? milestone;
  const key = pascal(id);
  const lines = code.split("\n");
  const statement = statementName(id);
  const block = [`$d${key} = ${days}`, `$s${key} = "todo"`, `${statement} = PlanTask(${JSON.stringify(id)}, ${JSON.stringify(name)}, $d${key}, [${after.map((dep) => JSON.stringify(dep)).join(", ")}], $s${key}, ${JSON.stringify(iconForName(name))})`];
  const out: string[] = [];
  for (const line of lines) {
    const planCall = readCall(line, "ProjectPlan");
    if (planCall) {
      const refs = plan.tasks.map((task) => task.statement);
      const insertAt = nextTask ? refs.indexOf(nextTask.statement) : refs.length;
      refs.splice(insertAt < 0 ? refs.length : insertAt, 0, statement);
      // Display names can contain arbitrary brackets. Only change the actual task-list argument.
      planCall.args[2] = `[${refs.join(", ")}]`;
      out.push(`${planCall.name} = ProjectPlan(${planCall.args.join(", ")})`);
      continue;
    }
    const taskCall = readCall(line, "PlanTask");
    if (nextTask && taskCall?.name === nextTask.statement) {
      out.push(...block);
      const deps = nextTask.after.map(dep => dep === predecessor?.id ? id : dep);
      taskCall.args[3] = `[${deps.map((dep) => JSON.stringify(dep)).join(", ")}]`;
      out.push(`${taskCall.name} = PlanTask(${taskCall.args.join(", ")})`);
      continue;
    }
    out.push(line);
  }
  if (!nextTask) out.push(...block);
  return { kind: "code", code: out.join("\n"), changes: { [`$d${key}`]: days, [`$s${key}`]: "todo" } };
}

/** "Le cadrage est terminé, le prototype et le film sont en cours": every task named in a clause takes that clause's status. */
function statusChanges(tokens: readonly Token[], plan: CodePlan): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  for (const sentence of splitSentences(tokens)) {
    for (const clause of splitClauses(sentence)) {
      const status = statusIn(clause.tokens);
      if (!status) continue;
      const whole = findTask(clause.tokens, plan);
      if (whole?.statusVar) changes[whole.statusVar] = status;
      clause.tokens.forEach((_token, index) => {
        const task = findTask(clause.tokens.slice(index, index + 1), plan);
        if (task?.statusVar) changes[task.statusVar] = status;
      });
    }
  }
  return changes;
}

/**
 * Instant natural-language refine for ProjectPlan programs: change a duration, a status,
 * the selection or the active view, or insert a task before the milestone.
 */
export function planRefine(code: string, instruction: string, live: Record<string, unknown> = {}): PlanRefineResult | null {
  const plan = readPlanFromCode(code, live);
  if (!plan) return null;
  const tokens = tokenize(instruction);
  const command = classifyPlanCommand(instruction);
  if (command.kind === "question") return null;
  if (command.kind === "ambiguous") return { kind: "error", message: plan.lang === "fr"
    ? "Précise une seule modification et une durée exacte en jours."
    : "Give one intended edit and an exact number of days." };
  if (command.kind === "add-task") return addTask(code, plan, command.tokens, command.at, command.days);
  if (command.kind === "duration") {
    const task = findTask(command.tokens, plan, new Set(command.skip));
    if (!task || (command.previous !== undefined && task.days !== command.previous)) {
      return { kind: "error", message: plan.lang === "fr"
        ? "Donne le nom exact de la tâche et vérifie sa durée actuelle."
        : "Give the exact task name and check its current duration." };
    }
    if (task.fixed || !task.daysVar) {
      return { kind: "error", message: task.name + (plan.lang === "fr" ? " est un jalon fixe d’un jour." : " is a fixed one-day milestone.") };
    }
    const next = command.op === "set" ? command.days : task.days + (command.op === "add" ? command.days : -command.days);
    if (next < 1 || next > 365) return { kind: "error", message: plan.lang === "fr"
      ? "La durée doit rester entre 1 et 365 jours."
      : "Duration must stay between 1 and 365 days." };
    return { kind: "state", changes: { [task.daysVar]: next, ...(plan.selectedVar ? { [plan.selectedVar]: task.id } : {}) } };
  }
  if (wantsIdeas(tokens)) {
    const parent = findTask(tokens, plan);
    if (!parent) return { kind: "error", message: plan.lang === "fr" ? "Quelle branche développer ? Nomme une tâche du projet." : "Which branch? Name a task of the project." };
    const grown = expandIdeas(code, plan, parent, tokens);
    return grown ? { kind: "code", ...grown } : null;
  }
  const view = viewIn(tokens);
  const statuses = statusChanges(tokens, plan);
  if (Object.keys(statuses).length > 0) return { kind: "state", changes: statuses };
  const task = findTask(tokens, plan);
  if (view && plan.viewVar) return { kind: "state", changes: { [plan.viewVar]: view } };
  if (task && plan.selectedVar && hasKey(tokens, ["selectionne", "select", "focus", "montre", "show"])) {
    return { kind: "state", changes: { [plan.selectedVar]: task.id } };
  }
  return null;
}
