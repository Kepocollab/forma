import { asMinutes, clock, localToday } from "@/day/clock";
import { dayIntent } from "@/day/dayIntent";
import { clockPattern, durationPattern, readDuration } from "@/day/prompt";
import { foldKey } from "@/plan/planTokens";
import type { ContextLang } from "@/context/types";
import type { DayPlan } from "@/day/schedule";

export type IntentKind = "deadline" | "start" | "duration" | "task";

/** A recognised fragment of the person's own sentence, in original UTF-16 offsets. */
export interface IntentToken {
  start: number;
  end: number;
  kind: IntentKind;
  label: string;
  minutes?: number;
}

const END_CUE = /(?:\b(?:a|à|avant|pour|jusqu['’]a|jusqu['’]à|d['’]ici|fin|echeance|échéance|by|at|before|until|till|deadline|due|end|finish|target))\s*$/i;
const START_CUE = /(?:\b(?:il est|maintenant|debut|début|commenc\w*|demarr\w*|démarr\w*|depart|départ|arrive|dispo(?:nible)?|a partir de|à partir de|depuis|des|dès|it['’]s|it is|now|from|start(?:ing)?|begin(?:ning)?|free|ready))(?:\s+(?:fixe|fixed))?(?:\s+(?:a|at|from|des))?\s*$/i;
const CLAUSE = /[,;.!?\n]|(?:^|\s)(?:puis|ensuite|alors|then|and|et)\s+/i;
const BARE = /(^|[^\p{L}\p{N}_.,$€£:/-])(\d{1,4})(?![\p{L}\p{N}_:]|[.,]\d)/gu;
const LABEL_WORD = /([\p{L}][\p{L}\p{N}'’\-]*)\s*$/u;
const LABEL_GAP = /[\s:–—,()]*$/;

interface NumberSpan {
  start: number;
  end: number;
  minutes: number;
}

function sameClock(value: number, target: number): boolean {
  return value === target || value % 1440 === target % 1440;
}

function leadOf(text: string, index: number): string {
  const before = text.slice(Math.max(0, index - 160), index);
  return before.split(CLAUSE).at(-1)?.trimStart() ?? "";
}

/** Extend a time token to the cue word that made the parser read it ("by 18:00"). */
function cueStart(text: string, index: number, cue: RegExp): number {
  const before = text.slice(0, index);
  const window = before.slice(-48);
  const hit = cue.exec(window);
  return hit ? before.length - window.length + hit.index : index;
}

function overlaps(token: { start: number; end: number }, span: NumberSpan): boolean {
  return span.start < token.end && span.end > token.start;
}

function timeTokens(text: string, plan: DayPlan): IntentToken[] {
  const tokens: IntentToken[] = [];
  const fixed = (minute: number) => plan.busy.some((span) =>
    (span.start !== null && sameClock(minute, span.start)) || (span.end !== null && sameClock(minute, span.end)));
  for (const hit of text.matchAll(new RegExp(clockPattern.source, "gi"))) {
    const index = hit.index ?? 0;
    const minutes = asMinutes(hit[0]);
    if (minutes === null) continue;
    const deadline = plan.deadline !== null && sameClock(minutes, plan.deadline);
    const start = plan.start !== null && sameClock(minutes, plan.start);
    if (!deadline && !start) continue;
    const lead = leadOf(text, index);
    let kind: IntentKind | undefined;
    let from = index;
    if (start && START_CUE.test(lead)) {
      kind = "start";
      from = cueStart(text, index, START_CUE);
    } else if (deadline && END_CUE.test(lead)) {
      kind = "deadline";
      from = cueStart(text, index, END_CUE);
    } else if (deadline && !start && !fixed(minutes)) {
      kind = "deadline";
    } else if (start && !deadline && !fixed(minutes)) {
      kind = "start";
    }
    if (!kind) continue;
    tokens.push({ start: from, end: index + hit[0].length, kind, label: clock(minutes), minutes });
  }
  return tokens;
}

/** Every number the day parser could have counted: explicit durations first, then bare counts. */
function numberSpans(text: string): NumberSpan[] {
  const units: NumberSpan[] = [];
  for (const hit of text.matchAll(new RegExp(durationPattern.source, "gi"))) {
    const index = hit.index ?? 0;
    const minutes = readDuration(hit[1], hit[2], hit[3]);
    if (minutes !== null) units.push({ start: index, end: index + hit[0].length, minutes });
  }
  const loose: NumberSpan[] = [];
  for (const hit of text.matchAll(BARE)) {
    const prefix = hit[1] ?? "";
    const digits = hit[2] ?? "";
    const start = (hit.index ?? 0) + prefix.length;
    const minutes = Number(digits);
    if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 1440) continue;
    const span = { start, end: start + digits.length, minutes };
    if (!units.some((unit) => overlaps(span, unit))) loose.push(span);
  }
  return [...units, ...loose].sort((a, b) => a.start - b.start || a.end - b.end);
}

/** True when the task label sits right before its number, allowing "Editing 90 min" and "Sous-titres : 30". */
function labelBefore(text: string, from: number, to: number, label: string): number | null {
  const target = foldKey(label).replace(/\s+/g, " ").trim();
  const gap = LABEL_GAP.exec(text.slice(from, to))?.[0].length ?? 0;
  const end = to - gap;
  let start = end;
  for (let words = 0; words < 4; words += 1) {
    const hit = LABEL_WORD.exec(text.slice(from, start));
    if (!hit) break;
    start -= hit[0].length;
    const candidate = foldKey(text.slice(start, end)).replace(/\s+/g, " ").trim();
    if (candidate === target) return start;
  }
  return null;
}

function labelAt(text: string, from: number, label: string): number {
  const needle = label.toLowerCase();
  if (needle.length < 2) return -1;
  const haystack = text.toLowerCase();
  let index = haystack.indexOf(needle, from);
  while (index >= 0) {
    const before = index === 0 ? "" : haystack.charAt(index - 1);
    const after = haystack.charAt(index + needle.length);
    if (!/[\p{L}\p{N}_]/u.test(before) && !/[\p{L}\p{N}_]/u.test(after)) return index;
    index = haystack.indexOf(needle, index + 1);
  }
  return -1;
}

function taskTokens(text: string, plan: DayPlan, lang: ContextLang, times: readonly IntentToken[]): IntentToken[] {
  const spans = numberSpans(text).filter((span) => !times.some((token) => overlaps(token, span)));
  const used = new Set<number>();
  const tokens: IntentToken[] = [];
  let cursor = 0;
  for (const task of plan.tasks) {
    const label = task.label.trim() || (lang === "fr" ? "Tâche" : "Task");
    if (task.minutes === null) {
      const at = labelAt(text, cursor, label);
      if (at < 0) continue;
      tokens.push({ start: at, end: at + label.length, kind: "task", label });
      cursor = at + label.length;
      continue;
    }
    const index = spans.findIndex((span, i) => !used.has(i) && span.minutes === task.minutes && span.start >= cursor);
    const span = spans[index];
    if (index < 0 || !span) continue;
    used.add(index);
    const from = labelBefore(text, cursor, span.start, label);
    if (from === null) tokens.push({ start: span.start, end: span.end, kind: "duration", label, minutes: task.minutes });
    else tokens.push({ start: from, end: span.end, kind: "task", label, minutes: task.minutes });
    cursor = span.end;
  }
  return tokens;
}

function ordered(tokens: IntentToken[]): IntentToken[] {
  const out: IntentToken[] = [];
  for (const token of tokens.sort((a, b) => a.start - b.start || a.end - b.end)) {
    const last = out.at(-1);
    if (token.start < 0 || token.end <= token.start) continue;
    if (last && token.start < last.end) continue;
    out.push(token);
  }
  return out;
}

/**
 * Underlines only what the local day parser actually counted. A number without a
 * unit ("subtitles 30") appears as a token only when the plan kept it as a task
 * duration; anything the parser ignored stays untouched.
 */
export function intentTokens(text: string, lang: ContextLang, today = localToday()): IntentToken[] {
  const plan = dayIntent(text, today);
  if (!plan) return [];
  const times = timeTokens(text, plan);
  return ordered([...times, ...taskTokens(text, plan, lang, times)]);
}

/** Short, calm sentence for an aria-live region: what Forma understood, not what it will do. */
export function intentSummary(tokens: readonly IntentToken[], plan: DayPlan | null, lang: ContextLang): string {
  if (!tokens.length || !plan) return "";
  const fr = lang === "fr";
  const parts: string[] = [];
  const deadline = tokens.find((token) => token.kind === "deadline");
  if (deadline) parts.push(`${fr ? "échéance" : "deadline"} ${clock(deadline.minutes ?? plan.deadline ?? 0)}`);
  const start = tokens.find((token) => token.kind === "start");
  if (start) parts.push(`${fr ? "début" : "start"} ${clock(start.minutes ?? plan.start ?? 0)}`);
  const count = plan.tasks.length;
  if (count > 0) parts.push(fr ? `${count} ${count === 1 ? "tâche" : "tâches"}` : `${count} ${count === 1 ? "task" : "tasks"}`);
  if (!parts.length) return "";
  return `${fr ? "Compris\u202F:" : "Understood:"} ${parts.join(", ")}`;
}
