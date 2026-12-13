import type { ContextLang, ProvenanceEntry, SourceAnchor, VerifiedFact } from "@/context/types";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { slugId } from "@/plan/planNames";
import { foldKey } from "@/plan/planTokens";

export interface ParsedActivity {
  id: string;
  name: string;
  minutes: number;
  durationKnown?: boolean;
  done: boolean;
  rowIndex: number;
  anchor?: SourceAnchor;
  rawStatus?: string;
}

export interface ActivitySurfaceResult {
  code: string;
  initialState: Record<string, unknown>;
  title: string;
  lang: ContextLang;
  activities: ParsedActivity[];
  totalMinutes: number;
  doneMinutes: number;
  remainingMinutes: number;
  facts: VerifiedFact[];
  provenance: ProvenanceEntry[];
}

const NAME_COL_RE = /\b(activite|seance|tache|session|activity|task|workout|item|nom|name)\b/i;
const MIN_COL_RE = /\b(duree|minute|minutes|min|duration|temps|time)\b/i;
const STATUS_COL_RE = /\b(statut|status|etat|state|fait|done|avancement)\b/i;
const DONE_VALUE_RE = /^(?:termine|terminee|termines|fait|faite|ok|oui|done|completed?|finished|yes|true|1|x|✓)$/i;

/** Parses duration strings ("35", "35 min", "1h30", "0 min") into non-negative integer minutes. */
export function parseDurationMinutes(raw: string): number | null {
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;
  const hm = /^(\d+)\s*h\s*(\d{1,2})?\s*(?:min|m)?$/i.exec(clean);
  if (hm?.[1]) return Number(hm[1]) * 60 + (hm[2] ? Number(hm[2]) : 0);
  const mins = /^(\d+)\s*(?:min(?:utes?)?|m)?$/i.exec(clean);
  if (mins?.[1]) return Number(mins[1]);
  return null;
}

/** Parses any CSV table of activities using strictly includedColumns. */
export function parseActivitiesTable(
  headers: string[],
  rows: string[][],
  includedColumns: number[],
  _sourceId: string,
  _sourceTitle: string,
  _sourceVersion: number,
): ParsedActivity[] {
  const validCols = [...new Set(includedColumns.filter((c) => c >= 0 && c < headers.length))];
  if (validCols.length === 0) return [];

  const minCol = validCols.find((c) => MIN_COL_RE.test(foldKey(headers[c] ?? "")))
    ?? validCols.find((c) => rows.some((r) => parseDurationMinutes(r[c] ?? "") !== null));
  const statusCol = validCols.find((c) => c !== minCol && STATUS_COL_RE.test(foldKey(headers[c] ?? "")));
  const nameCol = validCols.find((c) => c !== minCol && c !== statusCol && NAME_COL_RE.test(foldKey(headers[c] ?? "")))
    ?? validCols.find((c) => c !== minCol && c !== statusCol)
    ?? validCols[0]!;

  const taken = new Set<string>();
  const out: ParsedActivity[] = [];
  rows.forEach((row, rowIndex) => {
    const name = (row[nameCol] ?? "").trim();
    if (!name) return;
    const rawMin = minCol !== undefined ? (row[minCol] ?? "").trim() : "";
    const knownMinutes = parseDurationMinutes(rawMin);
    const minutes = knownMinutes ?? 0;
    const rawStatus = statusCol !== undefined ? (row[statusCol] ?? "").trim() : "";
    const done = rawStatus ? DONE_VALUE_RE.test(foldKey(rawStatus)) : false;
    const id = slugId(name, taken);
    taken.add(id);
    out.push({
      id, name, minutes, durationKnown: knownMinutes !== null, done, rowIndex, rawStatus,
      anchor: { kind: "csv", row: rowIndex, col: minCol ?? nameCol, header: headers[minCol ?? nameCol] ?? "", rawValue: rawMin || name },
    });
  });
  return out;
}

/** Parses a plain text bullet/line list of activities with minutes and optional status. */
export function parseActivitiesText(text: string): ParsedActivity[] {
  const taken = new Set<string>();
  const out: ParsedActivity[] = [];
  text.split(/\r?\n/).forEach((line, idx) => {
    const clean = line.replace(/^[\s\-*•]+/, "").trim();
    if (!clean) return;
    const minMatch = /(\d+)\s*(?:min(?:utes?)?)\b/i.exec(clean);
    if (!minMatch?.[1]) return;
    const minutes = Number(minMatch[1]);
    const done = /\b(termin[ée]e?|fait|done|completed?)\b/i.test(clean) || /^\[x\]/i.test(clean);
    const name = clean
      .replace(/^\[[ xX]\]\s*/, "")
      .replace(/\b(termin[ée]e?|[àa]\s+faire|fait|done|todo|completed?)\b/gi, "")
      .replace(/(\d+)\s*(?:min(?:utes?)?)\b/gi, "")
      .replace(/[:\-–—|,()]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!name) return;
    const id = slugId(name, taken);
    taken.add(id);
    out.push({ id, name, minutes, done, rowIndex: idx, anchor: { kind: "text", start: 0, end: clean.length, quote: clean } });
  });
  return out;
}

function q(v: string): string { return JSON.stringify(v); }

/** Emits a reactive OpenUI Lang 1.0 activity checklist surface (zero financial chart, live minute sums). */
export function buildActivitySurface(params: {
  activities: ParsedActivity[];
  prompt?: string;
  lang: ContextLang;
  sourceId: string;
  sourceTitle: string;
  goalMinutes?: number;
}): ActivitySurfaceResult {
  const { activities, lang, sourceId, sourceTitle } = params;
  const totalMinutes = activities.reduce((sum, a) => sum + a.minutes, 0);
  const doneMinutes = activities.reduce((sum, a) => sum + (a.done ? a.minutes : 0), 0);
  const remainingMinutes = Math.max(0, totalMinutes - doneMinutes);
  const known = activities.filter(a => a.durationKnown !== false);
  const missing = activities.length - known.length;
  const reportMinutes = (a: ParsedActivity) => a.durationKnown === false
    ? (lang === "fr" ? "Durée non renseignée" : "Duration not supplied")
    : `${a.minutes} min`;

  const goalMinutes = params.goalMinutes ?? Math.max(10, totalMinutes);
  const lines: string[] = [`$goalMin = ${goalMinutes}`];
  const initialState: Record<string, unknown> = { $goalMin: goalMinutes };
  activities.forEach((a, i) => {
    lines.push(`$a${i} = ${a.done ? "true" : "false"}`);
    initialState[`$a${i}`] = a.done;
  });

  const durationsExpr = `[${activities.map((a) => a.minutes).join(", ")}]`;
  const flagsExpr = `[${activities.map((_, i) => `$a${i}`).join(", ")}]`;
  const title = lang === "fr" ? "Suivi des séances" : "Activity tracker";
  const badge = lang === "fr" ? `${activities.length} activités` : `${activities.length} activities`;
  const maxGoal = Math.max(60, goalMinutes, Math.ceil((totalMinutes * 1.5) / 10) * 10);
  const doneSumExpr = `@SumMinutes(${durationsExpr}, ${flagsExpr})`;
  const remExpr = `@RemainingMinutes(${durationsExpr}, ${flagsExpr})`;
  const goalGap = `@FormatMinutes($goalMin - ${doneSumExpr})`;
  const until = q(lang === "fr" ? " jusqu’à l’objectif · " : " to goal · ");
  const planned = q(lang === "fr" ? " de séances à faire" : " of sessions left");

  lines.push("root = Surface([head, metrics, progress, goal, board, actions])");
  const overview = missing > 0
    ? (lang === "fr" ? `${missing} sans durée · calcul sur les durées connues` : `${missing} without a duration · known durations only`)
    : badge;
  lines.push(`head = SurfaceHeader(${q(title)}, ${q(overview)})`);
  lines.push("metrics = MetricStrip([mSummary])");
  lines.push(`mSummary = MetricTile(${q(lang === "fr" ? "Progression" : "Progress")}, ${doneSumExpr} + " / " + $goalMin + " min", ${goalGap} + ${until} + @FormatMinutes(${remExpr}) + ${planned}, "positive", "activity:done")`);
  lines.push(`progress = SparkBar(${q(lang === "fr" ? "Objectif" : "Goal")}, ${doneSumExpr}, $goalMin)`);
  lines.push(`goal = SliderControl("goal-min", ${q(lang === "fr" ? "Objectif" : "Target")}, $goalMin, 10, ${maxGoal}, 5, null, "min")`);

  const itemRefs = activities.map((_, i) => `c${i}`);
  lines.push(`board = ChecklistBoard(${q(lang === "fr" ? "Séances" : "Sessions")}, [${itemRefs.join(", ")}])`);
  activities.forEach((a, i) => {
    lines.push(`c${i} = CheckItem(${q(a.id)}, ${q(a.name)}, $a${i}, ${q(reportMinutes(a))})`);
  });
  lines.push("actions = ActionStrip([aCopy])");
  lines.push(`aCopy = ActionButton(${q(lang === "fr" ? "Copier le suivi" : "Copy progress")}, "secondary", @CopySummary(${q(title)}, ${doneSumExpr} + " / " + $goalMin + " min"))`);

  const code = lines.join("\n");
  const check = validateOpenUiProgram(code);
  if (!check.ok) throw new Error(`Generated activity program invalid: ${check.errors.join("; ")}`);

  const facts: VerifiedFact[] = known.map((a) => ({
    id: `fact:activity:${a.id}`, key: `activity:${a.id}:minutes`, label: a.name,
    rawValue: `${a.minutes} min`, normalizedValue: a.minutes, unit: "min", origin: "observed", excerptIds: [sourceId],
  }));
  const inputs = known.map((a) => ({ label: a.name, value: `${a.minutes} min`, refId: `activity:item:${a.id}` }));
  const provenance: ProvenanceEntry[] = [
    ...known.map((a): ProvenanceEntry => ({
      refId: `activity:item:${a.id}`, label: a.name, valueDisplay: `${a.minutes} min`, origin: "observed",
      sourceId, sourceTitle, ...(a.anchor ? { anchor: a.anchor } : {}), quote: `${a.name} · ${a.minutes} min${a.rawStatus ? ` (${a.rawStatus})` : ""}`,
    })),
    { refId: "activity:done", label: lang === "fr" ? "Fait" : "Done", valueDisplay: `${doneMinutes} min`, origin: "calculated", formula: "Σ minutes (cochées)", inputs },
    { refId: "activity:remaining", label: lang === "fr" ? "Séances à faire" : "Sessions left", valueDisplay: `${remainingMinutes} min`, origin: "calculated", formula: "Σ minutes (non cochées)", inputs },
    { refId: "activity:total", label: "Total", valueDisplay: `${totalMinutes} min`, origin: "calculated", formula: "Σ minutes", inputs },
  ];

  return { code, initialState, title, lang, activities, totalMinutes, doneMinutes, remainingMinutes, facts, provenance };
}
