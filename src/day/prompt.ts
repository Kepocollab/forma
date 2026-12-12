import { extractAllDates } from "@/context/impact/briefDates";
import { addDays, monthFromWord, parseIsoDay, toIso, weekdayIndex } from "@/plan/planDates";
import { foldKey } from "@/plan/planTokens";
import { asMinutes, localToday } from "./clock";
import type { BusyTime, DayPlan, DayTask } from "./schedule";

const clock = /\b(?:\d{1,2}:\d{2}(?: *(?:am|pm))?|\d{1,2} *h(?:eures?)?(?: *\d{1,2})?|\d{1,2} *(?:am|pm)|midi|minuit|noon|midnight)\b/i;
const range = new RegExp(`(${clock.source}|\\b\\d{1,2}) *(?:[-–—→]|à|a|to|until|through) *(${clock.source})`, "gi");
const between = new RegExp(`\\b(?:entre|between) +(${clock.source}|\\d{1,2}) +(?:et|and) +(${clock.source})`, "gi");
const duration = /\b(?:(\d{1,4}(?:[.,]\d+)?) *(?:hours?|heures?|hrs?|h)(?: *(\d{1,2}) *(?:minutes?|mins?|mn|m)?)?|(\d{1,4}(?:[.,]\d+)?) *(?:minutes?|mins?|mn|m))\b/gi;
const busyName = /\b(?:r[ée]unions?|meetings?|indisponible|absen[ct]e?|busy|blocked|rdv|rendez-vous|appel|call|cours|d[ée]jeuner|lunch|pause|break|visio|conf[ée]rence|appointment|d[îi]ner|dinner|bloqu[ée]|occupied|unavailable|class)\b/i;
const startCue = /(?:\bil est|maintenant|debut|commenc(?:e|er|ant)|demarr(?:e|er|age)|depart|arrive|dispo(?:nible)?|a partir de|des|it['’]s|it is|now|from|start(?:ing)?|begin(?:ning)?|free|ready)(?: +(?:a|at|from|des))? *[:=]? *$/;
const endCue = /(?:\b(?:a|avant|pour|jusqu['’]a|d['’]ici|fin|echeance|by|at|before|until|deadline|due|end|finish|target)) *[:=]? *$/;
const boundary = /[,;.!?\n]|(?:^|\s)(?:puis|ensuite|alors|then|and|et)\s+/i;
const timed = new RegExp(`(${clock.source})(?: +(?:pour|pendant|for|lasting) +((?:${duration.source})))?`, "gi");

function readDuration(hours?: string, mins?: string, total?: string) {
  const amount = total ? Number(total.replace(",", ".")) : Number(hours?.replace(",", ".")) * 60 + Number(mins || 0);
  return Number.isInteger(amount) && amount > 0 && amount <= 1440 ? amount : null;
}

function rangeStart(left: string, right: string) {
  const period = /(?:am|pm)$/i.exec(right)?.[0];
  if (!period || /[ap]m$/i.test(left)) return asMinutes(left);
  const same = asMinutes(left + period);
  if (same !== null && same <= (asMinutes(right) ?? -1)) return same;
  return asMinutes(left);
}

export { clock as clockPattern, duration as durationPattern, busyName, readDuration, rangeStart };

function dayOf(text: string, today: string, fr: boolean): string {
  const dates = extractAllDates(text, today);
  if (dates.length > 1 && dates[0]?.iso !== dates[1]?.iso) return "";
  if (dates[0]) return dates[0].iso;
  if (/\b\d{4}-\d{2}-\d{2}\b/.test(text)) return "";
  const dateWords = text.matchAll(/(?=\b(?:\d{1,2} +([A-Za-zÀ-ÿ]+)|([A-Za-zÀ-ÿ]+) +\d{1,2})\b)/g);
  for (const hit of dateWords) if (monthFromWord(hit[1] || hit[2] || "") !== null) return "";
  const numeric = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/.exec(text);
  if (numeric) {
    const day = Number(numeric[fr ? 1 : 2]);
    const month = Number(numeric[fr ? 2 : 1]);
    const date = toIso({ year: Number(numeric[3] ?? today.slice(0, 4)), month, day });
    return parseIsoDay(date) ? date : "";
  }
  if (/\b(?:après-demain|day after tomorrow)\b/i.test(text)) return addDays(today, 2);
  if (/\b(?:demain|tomorrow)\b/i.test(text)) return addDays(today, 1);
  const weekdays = ["lundi|monday", "mardi|tuesday", "mercredi|wednesday", "jeudi|thursday", "vendredi|friday", "samedi|saturday", "dimanche|sunday"];
  const weekday = weekdays.findIndex((pair) => new RegExp(`\\b(?:${pair})\\b`, "i").test(text));
  return weekday === -1 ? today : addDays(today, (7 + weekday - weekdayIndex(today)) % 7);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function jobs(text: string, fr: boolean): DayTask[] {
  const out: DayTask[] = [];
  let previous = 0;
  const hits = [...text.matchAll(duration)];
  for (const [i, hit] of hits.entries()) {
    const betweenJobs = text.slice(previous, hit.index);
    if (i > 0 && !/[.!?]/.test(betweenJobs)) {
      for (const part of betweenJobs.split(/[,\n;]/).slice(1, -1)) {
        const label = part.trim().replace(/^[-•*]\s*/, "");
        if (!/^[\p{L}][\p{L} '\-’]{1,48}$/u.test(label) || busyName.test(label)) continue;
        if (/^(?:de|à|pour|with|and|et|puis|si|je|il|i |it |start|end|fin|début|from|by|avant|sauf|ensuite|then|en|sans|après|avec|vers|actuellement)\b/i.test(label)) continue;
        out.push({ label: capitalize(label), minutes: null });
      }
    }
    const before = betweenJobs.split(boundary).at(-1)?.trim() ?? "";
    previous = hit.index + hit[0].length;
    const after = text.slice(previous, hits[i + 1]?.index).split(boundary)[0]?.trim() ?? "";
    if (/\b(?:dispose de|il me reste|j['’]ai|i have|i['’]ve got)\s*$/i.test(before)) continue;
    const left = before.replace(/^.*:\s*(?=\S)/, "")
      .replace(/^(?:je dois|il faut|j['’]ai besoin de|i need|allow|prévoir|planifier|tâches|tasks|pour)\b\s*/i, "")
      .replace(/\s+(?:takes?|needs?|requires?|lasts?|(?:me )?prend|demande|dure)\s*$/i, "");
    const right = after.replace(/^(?:(?:de|for|pour|to)\s+|d['’])\s*/i, "");
    const label = (left || right).replace(/^[\s\-:*•(]+|[\s):=–—\-]+$/g, "").trim();
    if (/\b(?:available|free time|disponibles?|au total|total|capacity|budget)\b/i.test(label)) continue;
    const minutes = /[-−]/.test(text.charAt(hit.index - 1)) ? null : readDuration(hit[1], hit[2], hit[3]);
    out.push({
      label: capitalize(label) || `${fr ? "Tâche" : "Task"} ${out.length + 1}`,
      minutes,
    });
  }
  return out;
}

/** Separate fixed times first so the duration parser never bills a deadline as a job. */
export function parseDayPrompt(prompt: string, today = localToday()): DayPlan | null {
  if (prompt.length > 25_000) return null;
  const text = prompt.trim().replace(/([ap])\.m\./gi, "$1m.").replace(/[\u00a0\u202f]/g, " ")
    .replace(between, "$1–$2");
  if (!clock.test(text)) return null;
  const key = foldKey(text);
  const fr = /\b(?:je|il est|debut|avant|demain|aujourd|de|reunion|post[eé]r|montage|heure[s]?|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b|à/i.test(text) ||
    /\b(?:debut|reunion|echeance|taches?|recherche|ecriture|relecture)\b/.test(key) ||
    (/\d+h\s*[-–—]/i.test(text) && !/\b(?:meeting|from|to|by|start|end)\b/.test(key));
  let start: number | null = null;
  let deadline: number | null = null;
  let window = false;
  const busy: BusyTime[] = [];
  const fallback = fr ? "Indisponible" : "Busy";
  let previousInterval = 0;
  const intervals = text.replace(range, (all: string, left: string, right: string, i: number) => {
    const before = text.slice(Math.max(previousInterval, i - 160), i).split(boundary).at(-1) ?? "";
    previousInterval = i + all.length;
    const after = text.slice(previousInterval, previousInterval + 80).split(boundary)[0]?.trim() ?? "";
    const suffix = busyName.exec(after);
    const fixed = busyName.exec(before)?.[0] ?? (suffix?.index === 0 && !clock.test(after) ? suffix[0] : "");
    const a = rangeStart(left, right);
    const b = asMinutes(right);
    if (fixed || window) busy.push({ start: a, end: b, label: capitalize(fixed || fallback) });
    else {
      start = a;
      deadline = b;
      window = true;
    }
    return ";";
  });
  let lastTime = 0;
  let lastCue: "deadline" | "start" | "busy" | null = null;
  const clean = intervals.replace(timed, (match: string, time: string, length: string | undefined, h: string, m: string, total: string, i: number) => {
    const before = intervals.slice(Math.max(lastTime, i - 160), i).split(boundary).at(-1) ?? "";
    const lead = foldKey(before);
    const fixed = busyName.exec(before)?.[0];
    const minute = asMinutes(time);
    lastTime = i + match.length;
    if (/^\s*(?:ou|or)\s*$/.test(lead) && lastCue) {
      if (lastCue === "start") start = null;
      else if (lastCue === "deadline") deadline = null;
      return ";";
    }
    if (fixed && (endCue.test(lead) || /:|[ap]m/i.test(time) || length || (minute ?? 0) >= 480)) {
      const span = readDuration(h, m, total);
      busy.push({ label: capitalize(fixed), start: minute, end: span && minute !== null ? minute + span : null });
      lastCue = "busy";
      return ";";
    } else if (startCue.test(lead)) {
      start = minute;
      lastCue = "start";
    } else if (endCue.test(lead)) {
      deadline = minute;
      lastCue = "deadline";
    } else {
      lastCue = null;
      return match;
    }
    return length ? `;${length}` : ";";
  });
  if (!window && start === null && deadline === null && !busy.length) return null;
  const tasks = jobs(clean.replace(/:\s*(?:\?+|à confirmer|tbd|inconnue?)/gi, " 0 min"), fr);
  if (!tasks.length || tasks.length > 48 || busy.length > 24) return null;
  return {
    lang: fr ? "fr" : "en", date: dayOf(text, today, fr), start, deadline, busy, tasks,
    split: !/\b(?:sans interruption|sans pause|en une fois|non interruptible|indivisible|uninterrupted|without interruption|do not split|no splitting)\b/.test(key),
  };
}
