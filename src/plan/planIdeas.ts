import { readCall, type CodePlan } from "./planCode";
import { pascal } from "./planNames";
import { foldKey, hasKey, numberAt, type Token } from "./planTokens";

const EXPAND = ["developpe", "developper", "develop", "expand", "deplie", "deplier", "detaille", "detailler", "brainstorm", "decline", "decliner"];
const IDEA_WORDS = ["idee", "idees", "idea", "ideas", "piste", "pistes", "branche", "branch"];

/** Local starting points per kind of task, in the plan's language; Live gets the edited program instead. */
const SEEDS: ReadonlyArray<readonly [readonly string[], readonly string[], readonly string[]]> = [
  [["film", "video", "trailer", "clip"], ["Scénario", "Tournage", "Montage", "Musique", "Sous-titres"], ["Script", "Shoot", "Edit", "Music", "Captions"]],
  [["prototype", "maquette", "mockup"], ["Parcours clé", "Maquette interactive", "Démo guidée", "Retours", "Variantes"], ["Key flow", "Clickable mockup", "Guided demo", "Feedback", "Variants"]],
  [["test", "tests", "recette", "qa"], ["Scénarios", "Accessibilité", "Performance", "Régression", "Bêta"], ["Scenarios", "Accessibility", "Performance", "Regression", "Beta"]],
  [["cadrage", "brief", "scope", "recherche", "research"], ["Objectifs", "Public", "Contraintes", "Concurrence", "Budget"], ["Goals", "Audience", "Constraints", "Competition", "Budget"]],
];

function seedsFor(name: string, lang: "fr" | "en"): readonly string[] {
  const key = foldKey(name);
  const hit = SEEDS.find(([words]) => words.some((word) => key.includes(word)));
  if (hit) return lang === "fr" ? hit[1] : hit[2];
  return [1, 2, 3, 4, 5].map((n) => (lang === "fr" ? `${name} · idée ${n}` : `${name} · idea ${n}`));
}

/** True for "Développe la branche Film en trois idées" / "Expand the Film branch into three ideas". */
export function wantsIdeas(tokens: readonly Token[]): boolean {
  return hasKey(tokens, EXPAND) && hasKey(tokens, IDEA_WORDS);
}

/**
 * Adds `count` PlanIdea children under `task`, keeping every existing idea, id and rename,
 * and shows the mind map. Ideas never touch dates, durations or statuses.
 */
export function expandIdeas(code: string, plan: CodePlan, task: { id: string; name: string }, tokens: readonly Token[]): { code: string; changes: Record<string, unknown> } | null {
  const counted = tokens.map((_token, index) => numberAt(tokens, index)).find((value) => value !== null && value >= 1 && value <= 5);
  const count = counted ?? 3;
  const lines = code.split("\n");
  const existing = new Set(lines.map((line) => readCall(line, "PlanIdea")?.args[0]?.replace(/"/g, "")).filter((id): id is string => Boolean(id)));
  const taken = new Set(lines.map((line) => readCall(line, "PlanIdea")?.args[2]?.replace(/"/g, "")).filter(Boolean));
  const labels = seedsFor(task.name, plan.lang).filter((label) => !taken.has(label));
  const key = pascal(task.id);
  const added: string[] = [];
  const block: string[] = [];
  const changes: Record<string, unknown> = {};
  for (let n = 1; added.length < count && n < 40; n += 1) {
    const id = `${task.id}-idea-${n}`;
    if (existing.has(id)) continue;
    const label = labels[added.length] ?? (plan.lang === "fr" ? `${task.name} · idée ${n}` : `${task.name} · idea ${n}`);
    const variable = `$i${key}${n}`;
    block.push(`${variable} = ${JSON.stringify(label)}`, `i${key}${n} = PlanIdea(${JSON.stringify(id)}, ${JSON.stringify(task.id)}, ${variable})`);
    changes[variable] = label;
    added.push(`i${key}${n}`);
  }
  const at = lines.findIndex((line) => readCall(line, "ProjectPlan"));
  const call = at >= 0 ? readCall(lines[at] ?? "", "ProjectPlan") : null;
  if (!call || added.length === 0) return null;
  // ideas is the 10th positional argument: pad missing optional ones with null, then merge.
  const args = [...call.args];
  while (args.length < 9) args.push("null");
  const current = args[9]?.trim();
  const kept = current && current.startsWith("[") ? current.slice(1, -1).split(",").map((ref) => ref.trim()).filter(Boolean) : [];
  args[9] = `[${[...kept, ...added].join(", ")}]`;
  lines[at] = `${call.name} = ProjectPlan(${args.join(", ")})`;
  if (plan.viewVar) changes[plan.viewVar] = "mindmap";
  return { code: [...lines, ...block].join("\n"), changes };
}
