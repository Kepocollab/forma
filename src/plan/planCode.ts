import { isTaskStatus, isPlanView, parseOverlaps, type PlanLang, type PlanTaskSpec, type PlanView } from "./planTypes";

/** Splits top-level call arguments, respecting strings and brackets. */
export function splitArgs(inner: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = false;
  let current = "";
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (quote) {
      current += ch;
      if (ch === "\\") {
        current += inner[i + 1] ?? "";
        i += 1;
      } else if (ch === '"') quote = false;
      continue;
    }
    if (ch === '"') quote = true;
    if (ch === "[" || ch === "(") depth += 1;
    if (ch === "]" || ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      out.push(current.trim());
      current = "";
    } else current += ch;
  }
  if (current.trim().length > 0) out.push(current.trim());
  return out;
}

export function readCall(line: string, component: string): { name: string; args: string[] } | null {
  const match = new RegExp(`^\\s*([A-Za-z_][\\w]*)\\s*=\\s*${component}\\((.*)\\)\\s*$`).exec(line);
  if (!match?.[1] || match[2] === undefined) return null;
  return { name: match[1], args: splitArgs(match[2]) };
}

function str(arg: string | undefined): string | null {
  if (!arg || !arg.startsWith('"')) return null;
  try {
    const value: unknown = JSON.parse(arg);
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

function strList(arg: string | undefined): string[] {
  if (!arg || !arg.startsWith("[")) return [];
  return splitArgs(arg.slice(1, -1)).map(str).filter((value): value is string => value !== null);
}

export function readStateDecls(code: string): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const line of code.split("\n")) {
    const match = /^\s*(\$[A-Za-z_]\w*)\s*=\s*(.+?)\s*$/.exec(line);
    if (!match?.[1] || match[2] === undefined) continue;
    try {
      out.set(match[1], JSON.parse(match[2]) as unknown);
    } catch {
      /* non-literal declaration: ignore */
    }
  }
  return out;
}

export interface CodePlan {
  title: string;
  start: string;
  baseline: string;
  lang: PlanLang;
  scale: number;
  view: PlanView;
  selected: string;
  viewVar: string | null;
  selectedVar: string | null;
  tasks: Array<PlanTaskSpec & { statement: string; daysVar: string | null; statusVar: string | null; overlapsVar: string | null }>;
}

function resolve(arg: string | undefined, state: Map<string, unknown>, live: Record<string, unknown>): unknown {
  if (!arg) return undefined;
  if (arg.startsWith("$")) return arg in live ? live[arg] : state.get(arg);
  if (arg === "true" || arg === "false") return arg === "true";
  if (/^-?\d+(\.\d+)?$/.test(arg)) return Number(arg);
  return str(arg) ?? undefined;
}

/** Reads the ProjectPlan program back (current $state wins over declarations). */
export function readPlanFromCode(code: string, live: Record<string, unknown> = {}): CodePlan | null {
  const state = readStateDecls(code);
  const lines = code.split("\n");
  const planCall = lines.map((line) => readCall(line, "ProjectPlan")).find((call) => call !== null);
  if (!planCall) return null;
  const [title, start, , view, selected, baseline, lang, scale] = planCall.args;
  const tasks: CodePlan["tasks"] = [];
  for (const line of lines) {
    const call = readCall(line, "PlanTask");
    if (!call) continue;
    const [id, name, days, after, status, icon, fixed, overlapsArg] = call.args;
    const idValue = str(id);
    if (!idValue) continue;
    const dayValue = Number(resolve(days, state, live));
    const statusValue = resolve(status, state, live);
    const overlapsRaw = resolve(overlapsArg, state, live);
    const overlaps = parseOverlaps(overlapsRaw);
    tasks.push({
      statement: call.name,
      id: idValue,
      name: str(name) ?? idValue,
      days: Number.isFinite(dayValue) && dayValue > 0 ? Math.round(dayValue) : 1,
      after: strList(after),
      status: isTaskStatus(statusValue) ? statusValue : "todo",
      icon: str(icon) ?? "circle-dot",
      fixed: fixed === "true",
      ...(Object.keys(overlaps).length > 0 ? { overlaps } : {}),
      daysVar: days?.startsWith("$") ? days : null,
      statusVar: status?.startsWith("$") ? status : null,
      overlapsVar: overlapsArg?.startsWith("$") ? overlapsArg : null,
    });
  }
  const viewValue = resolve(view, state, live);
  const selectedValue = resolve(selected, state, live);
  const scaleValue = Number(resolve(scale, state, live));
  return {
    title: str(title) ?? "",
    start: str(start) ?? "",
    baseline: str(baseline) ?? "",
    lang: str(lang) === "fr" ? "fr" : "en",
    scale: Number.isFinite(scaleValue) && scaleValue > 0 ? scaleValue : 8,
    view: isPlanView(viewValue) ? viewValue : "diagram",
    selected: typeof selectedValue === "string" ? selectedValue : "",
    viewVar: view?.startsWith("$") ? view : null,
    selectedVar: selected?.startsWith("$") ? selected : null,
    tasks,
  };
}
