import { useCallback, useEffect, useRef, useState } from "react";
import { clock, DAY_MINUTES, localToday, timeLabel } from "@/day/clock";
import { dayIntent } from "@/day/dayIntent";
import { verdict } from "@/day/program";
import { scheduleDay, type DayPlan, type DayResult } from "@/day/schedule";
import { dayRuler, type DayRulerChart } from "@/engine/dayRuler";
import { intentSummary, intentTokens, type IntentToken } from "@/engine/intentTokens";
import { foldKey } from "@/plan/planTokens";
import type { ContextLang } from "@/context/types";

export interface IntentAnswer {
  tone: "fit" | "late" | "passed" | "next" | "open" | "check";
  line: string;
  detail?: string;
}

export interface PreviewTask {
  label: string;
  minutes: number | null;
  slots: readonly { start: number; end: number }[];
}

export interface IntentModel {
  plan: DayPlan | null;
  tokens: IntentToken[];
  schedule: DayResult | null;
  chart?: DayRulerChart;
  answer: IntentAnswer | null;
  tasks: PreviewTask[];
  summary: string;
  unitHint: boolean;
}

const EMPTY: IntentModel = {
  plan: null, tokens: [], schedule: null, answer: null, tasks: [], summary: "", unitHint: false,
};

const numbers = {
  en: new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }),
  fr: new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }),
} as const;

import { assumedStartAt } from "@/day/dayIntent";
export { assumedStartAt };

/** Raw minutes for chips and task rows: "90 min", "1 440 min". */
export function minutesLabel(minutes: number, lang: ContextLang): string {
  return `${numbers[lang].format(Math.max(0, Math.round(minutes)))}${lang === "fr" ? "\u202F" : " "}min`;
}

/** "35 min", "1 h 15" — Intl digits, narrow no-break spaces in French. */
export function spanLabel(minutes: number, lang: ContextLang): string {
  const total = Math.max(0, Math.round(minutes));
  const nf = numbers[lang];
  const gap = lang === "fr" ? "\u202F" : " ";
  if (total < 60) return `${nf.format(total)}${gap}min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  const head = `${nf.format(hours)}${gap}h`;
  return rest ? `${head} ${String(rest).padStart(2, "0")}` : head;
}

function limitText(limit: number, fr: boolean): string {
  return limit >= DAY_MINUTES ? timeLabel(limit, fr) : clock(limit);
}

/** Read the exact schedule the local planner returns; never invent an outcome for a plan it rejects. */
export function answerOf(result: DayResult, lang: ContextLang): IntentAnswer {
  const fr = lang === "fr";
  if (!result.ready) {
    if (result.issue === "deadline" && result.inverted) {
      return { tone: "passed", line: fr ? "L’heure limite est déjà passée" : "Deadline already passed" };
    }
    return { tone: "check", line: verdict(result, fr) };
  }
  const days = Math.floor(result.finish / DAY_MINUTES);
  if (days >= 1) {
    const line = days === 1
      ? `${fr ? "Fin demain à" : "Ends tomorrow"} ${clock(result.finish)}`
      : `${fr ? "Fin" : "Ends"} ${timeLabel(result.finish, fr)}`;
    return { tone: "next", line };
  }
  if (result.deadline === null) {
    return {
      tone: "open",
      line: `${fr ? "Fin à" : "Finish at"} ${clock(result.finish)}`,
      detail: `${spanLabel(result.required, lang)} ${fr ? "de tâches" : "of tasks"}`,
    };
  }
  const limit = limitText(result.deadline, fr);
  if (result.finish === result.deadline) {
    return {
      tone: "fit",
      line: `${fr ? "Oui. Fin à" : "Yes. Finish at"} ${clock(result.finish)}`,
      detail: fr ? "Juste à temps" : "Right on time",
    };
  }
  if (result.finish > result.deadline) {
    const short = result.available !== null && result.required > result.available
      ? result.required - result.available
      : result.finish - result.deadline;
    return {
      tone: "late",
      line: `${fr ? "Non." : "No."} ${spanLabel(short, lang)} ${fr ? "de retard sur" : "short of"} ${limit}`,
    };
  }
  return {
    tone: "fit",
    line: `${fr ? "Oui. Fin à" : "Yes. Finish at"} ${clock(result.finish)}`,
    detail: `${spanLabel(result.deadline - result.finish, lang)} ${fr ? "avant" : "before"} ${limit}`,
  };
}

const BARE_TASK = /(^|[^\p{L}\p{N}_])([\p{L}][\p{L}'’\-]*)[ \t]+(\d{1,4})(?![\p{L}\p{N}_:]|[.,]\d)/gu;
const UNIT_AFTER = /^\s*(?:min(?:ute)?s?|mins?|mn|h(?:eures?|rs?)?|jours?|days?|heures?|hours?|semaines?|weeks?|[€$£¥%])/i;
const CUE_WORD = new Set([
  "by", "at", "before", "until", "from", "start", "starts", "starting", "begin", "beginning",
  "end", "ends", "ending", "finish", "finishes", "deadline", "due", "after", "in", "for", "during",
  "around", "on", "next", "last", "this", "day", "days", "week", "weeks", "hour", "hours", "minute", "minutes",
  "vers", "avant", "apres", "a", "pour", "dans", "des", "de", "jusqu", "depuis", "fin", "finit", "debut",
  "echeance", "limite", "d", "il", "est", "le", "la", "les", "demain", "aujourd", "semaine", "semaines",
  "jour", "jours", "heure", "heures", "minute", "minutes", "prochain", "prochaine", "dans",
]);

/** True only when a number without unit sits right after a task-like word the planner could not count. */
export function hasBareTaskCount(text: string, tokens: readonly IntentToken[]): boolean {
  for (const hit of text.matchAll(BARE_TASK)) {
    const prefix = hit[1] ?? "";
    const word = foldKey(hit[2] ?? "");
    const digits = hit[3] ?? "";
    if (!word || !digits || CUE_WORD.has(word)) continue;
    const start = (hit.index ?? 0) + prefix.length;
    const end = start + (hit[0].length - prefix.length);
    if (tokens.some((token) => token.start < end && token.end > start)) continue;
    if (UNIT_AFTER.test(text.slice(end, end + 14))) continue;
    return true;
  }
  return false;
}

export function analyzeIntent(text: string, lang: ContextLang, now = new Date()): IntentModel {
  const today = localToday(now);
  const plan = dayIntent(text, today);
  if (!plan) return EMPTY;
  const tokens = intentTokens(text, lang, today);
  const assumedStart = plan.start === null && plan.deadline !== null ? assumedStartAt(now) : null;
  const schedule = scheduleDay({ ...plan, start: plan.start ?? assumedStart });
  const chart = dayRuler(schedule, lang === "fr", "");
  const fallbackLabel = lang === "fr" ? "Tâche" : "Task";
  const tasks: PreviewTask[] = plan.tasks.map((task, index) => ({
    label: task.label.trim() || fallbackLabel,
    minutes: task.minutes,
    slots: schedule.ready ? schedule.slots.filter((slot) => slot.task === index) : [],
  }));
  return {
    plan, tokens, schedule,
    ...(chart ? { chart } : {}),
    answer: answerOf(schedule, lang),
    tasks,
    summary: intentSummary(tokens, plan, lang),
    unitHint: hasBareTaskCount(text, tokens),
  };
}

export const ANNOUNCE_DELAY = 600;

/** Coalesced live-region writer: a burst of keystrokes announces once, 600 ms after the last one. */
export function createAnnouncer(emit: (text: string) => void, delay = ANNOUNCE_DELAY) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    push(text: string) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = undefined; emit(text); }, delay);
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = undefined;
    },
  };
}

/**
 * One rAF-coalesced computation per frame, skipped while an IME composes.
 * The first render computes synchronously so a server render or a test never shows a stale box.
 */
function useDeferred<T>(compute: () => T, signature: string): T {
  const computeRef = useRef(compute);
  computeRef.current = compute;
  const signatureRef = useRef(signature);
  signatureRef.current = signature;
  const [value, setValue] = useState<T>(compute);
  const applied = useRef(signature);
  const frame = useRef(0);
  const composing = useRef(false);

  const flush = useCallback(() => {
    frame.current = 0;
    if (composing.current || applied.current === signatureRef.current) return;
    applied.current = signatureRef.current;
    setValue(computeRef.current());
  }, []);

  useEffect(() => {
    if (applied.current === signature || composing.current || frame.current) return;
    if (typeof requestAnimationFrame !== "function") { flush(); return; }
    frame.current = requestAnimationFrame(flush);
  }, [signature, flush]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const start = () => { composing.current = true; };
    const end = () => {
      composing.current = false;
      if (frame.current || typeof requestAnimationFrame !== "function") return;
      frame.current = requestAnimationFrame(flush);
    };
    document.addEventListener("compositionstart", start, true);
    document.addEventListener("compositionend", end, true);
    return () => {
      document.removeEventListener("compositionstart", start, true);
      document.removeEventListener("compositionend", end, true);
      if (frame.current && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [flush]);

  return value;
}

export function useIntentTokens(text: string, lang: ContextLang): IntentToken[] {
  return useDeferred(() => intentTokens(text, lang), `${lang}\u0000${text}`);
}

export function useDayPlan(text: string): DayPlan | null {
  return useDeferred(() => dayIntent(text), text);
}

export function useIntent(text: string, lang: ContextLang, now?: Date) {
  const model = useDeferred(
    () => analyzeIntent(text, lang, now),
    `${lang}\u0000${now?.getTime() ?? 0}\u0000${text}`,
  );
  const [announcement, setAnnouncement] = useState("");
  const announcer = useRef<ReturnType<typeof createAnnouncer> | null>(null);
  if (!announcer.current) announcer.current = createAnnouncer(setAnnouncement);
  useEffect(() => {
    announcer.current?.push(model.summary);
  }, [model.summary]);
  useEffect(() => {
    const writer = announcer.current;
    return () => writer?.cancel();
  }, []);
  return { model, announcement };
}
