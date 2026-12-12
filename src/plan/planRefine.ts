import { readCall, readPlanFromCode, type CodePlan } from "./planCode";
import { iconForName, pascal, slugId } from "./planNames";
import { statementName } from "./planProgram";
import { durationAt, foldKey, hasKey, hasPair, splitClauses, splitSentences, tokenize, type Token } from "./planTokens";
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
const ADD = ["ajoute", "ajouter", "rajoute", "allonge", "allonger", "prolonge", "prolonger", "add", "extend", "lengthen", "plus", "augmente", "increase"];
const SUB = ["retire", "retirer", "enleve", "enlever", "raccourcis", "raccourcir", "reduis", "reduire", "reduce", "shorten", "remove", "minus", "moins", "cut", "trim", "diminue"];
const NEW_TASK = ["tache", "task", "etape", "step", "phase"];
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
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token || skip.has(i) || token.num !== null || SKIP.has(token.key) || token.key.length < 2) continue;
    const wanted = stem(token.key);
    const hit = plan.tasks.find((task) => foldKey(task.name).split(/\s+/).some((word) => {
      const k = stem(word);
      return k === wanted || (wanted.length >= 4 && k.startsWith(wanted)) || (k.length >= 4 && wanted.startsWith(k));
    }) || task.id === token.key);
    if (hit) return hit;
  }
  return undefined;
}

function addTask(code: string, plan: CodePlan, tokens: readonly Token[], at: number, days: number): PlanRefineResult | null {
  const nameTokens: Token[] = [];
  const keyAt = tokens.findIndex((token) => NEW_TASK.includes(token.key));
  for (let k = keyAt + 1; k < tokens.length && k < at; k += 1) {
    const token = tokens[k];
    if (!token || SKIP.has(token.key) || token.num !== null) {
      if (nameTokens.length > 0) break;
      continue;
    }
    nameTokens.push(token);
  }
  if (nameTokens.length === 0) return null;
  const raw = nameTokens.map((token) => token.raw).join(" ");
  const name = raw.charAt(0).toUpperCase() + raw.slice(1);
  const id = slugId(name, new Set(plan.tasks.map((task) => task.id)));
  const afterAt = tokens.findIndex((token) => ["apres", "after"].includes(token.key));
  const ref = afterAt >= 0 ? findTask(tokens.slice(afterAt + 1), plan) : undefined;
  const milestone = plan.tasks.find((task) => task.fixed);
  const body = plan.tasks.filter((task) => !task.fixed);
  const predecessor = ref ?? body[body.length - 1];
  const after = predecessor ? [predecessor.id] : [];
  const key = pascal(id);
  const lines = code.split("\n");
  const statement = statementName(id);
  const block = [`$d${key} = ${days}`, `$s${key} = "todo"`, `${statement} = PlanTask(${JSON.stringify(id)}, ${JSON.stringify(name)}, $d${key}, [${after.map((dep) => JSON.stringify(dep)).join(", ")}], $s${key}, ${JSON.stringify(iconForName(name))})`];
  const out: string[] = [];
  for (const line of lines) {
    const planCall = readCall(line, "ProjectPlan");
    if (planCall) {
      const refs = plan.tasks.map((task) => task.statement);
      const insertAt = milestone ? refs.indexOf(milestone.statement) : refs.length;
      refs.splice(insertAt < 0 ? refs.length : insertAt, 0, statement);
      // Display names can contain arbitrary brackets. Only change the actual task-list argument.
      planCall.args[2] = `[${refs.join(", ")}]`;
      out.push(`${planCall.name} = ProjectPlan(${planCall.args.join(", ")})`);
      continue;
    }
    const taskCall = readCall(line, "PlanTask");
    if (milestone && taskCall?.name === milestone.statement) {
      out.push(...block);
      const deps = milestone.after.includes(predecessor?.id ?? "") ? milestone.after.map((dep) => (dep === predecessor?.id ? id : dep)) : milestone.after;
      taskCall.args[3] = `[${deps.map((dep) => JSON.stringify(dep)).join(", ")}]`;
      out.push(`${taskCall.name} = PlanTask(${taskCall.args.join(", ")})`);
      continue;
    }
    out.push(line);
  }
  if (!milestone) out.push(...block);
  return { kind: "code", code: out.join("\n"), changes: { [`$d${key}`]: days, [`$s${key}`]: "todo" } };
}

/** "Le cadrage est terminé, le prototype et le film sont en cours": every task named in a clause takes that clause's status. */
function statusChanges(tokens: readonly Token[], plan: CodePlan): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  for (const sentence of splitSentences(tokens)) {
    for (const clause of splitClauses(sentence)) {
      const status = statusIn(clause.tokens);
      if (!status) continue;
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
  const at = tokens.findIndex((_token, index) => durationAt(tokens, index) !== null);
  if (at >= 0) {
    const amount = durationAt(tokens, at) ?? 0;
    if (hasKey(tokens, NEW_TASK) && hasKey(tokens, ADD)) return addTask(code, plan, tokens, at, amount);
    const task = findTask(tokens, plan, new Set([at, at + 1]));
    if (!task) return null;
    if (task.fixed || !task.daysVar) {
      return { kind: "error", message: plan.lang === "fr" ? `${task.name} est un jalon fixe d’un jour.` : `${task.name} is a fixed one-day milestone.` };
    }
    const sign = hasKey(tokens, SUB) ? -1 : hasKey(tokens, ADD) ? 1 : 0;
    const next = Math.max(1, Math.min(365, sign === 0 ? amount : task.days + sign * amount));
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
