import { extractAllDates } from "@/context/impact/briefDates";
import { addDays, formatDay, parseIsoDay } from "@/plan/planDates";
import { foldKey } from "@/plan/planTokens";
import { asMinutes, DAY_MINUTES, dayMinuteText, endMinute, localToday, timeLabel } from "./clock";
import { changeBusy } from "./changeBusy";
import { readDay, tasksText } from "./program";
import { clockPattern, durationPattern, nextDayWords, readDuration } from "./prompt";
import type { DayPlan } from "./schedule";

export interface DayChange {
  changes: Record<string, unknown>;
  summary: string;
}

const normalize = (text: string) => foldKey(text).trim().replace(/’/g, "'").replace(/\s+/g, " ");
const exactTime = new RegExp(`^${clockPattern.source}$`);
const daySuffix = new RegExp(` +(?:${nextDayWords.source})$`, "i");
const dateIntro = /^(?:(?:decale[rz]?|reporte[rz]?|repousse[rz]?|deplace[rz]?|reprogramme[rz]?|reprends?|move|shift|reuse|plan|reschedule)(?: (?:le planning|ce planning|ma journee|tout|the day|this plan|it))? )?(?:(?:a|pour|au|le|to|on|for) )?/;

function changeDate(text: string, day: DayPlan, today: string): DayChange | null {
  const part = text.replace(dateIntro, "");
  const fr = day.lang === "fr";
  let date = "";
  if (part === "demain" || part === "tomorrow") date = addDays(today, 1);
  else if (part === "aujourd'hui" || part === "today") date = today;
  else if (part === "apres-demain" || part === "day after tomorrow") date = addDays(today, 2);
  else {
    const [hit] = extractAllDates(part, today);
    if (!hit || hit.raw !== part) return null;
    date = hit.iso;
  }
  if (!parseIsoDay(date) || day.date === date) return null;
  const stamp = formatDay(date, day.lang) + " " + date.slice(0, 4);
  return { changes: { $dayDate: date }, summary: fr ? `Planning du ${stamp}` : `Schedule for ${stamp}` };
}

function changeClock(text: string, day: DayPlan): DayChange | null {
  const parts = /^(?:(?:decale[rz]?|repousse[rz]?|avance[rz]?|fixe[rz]?|move|set|shift) (?:la |le |the )?)?(debut|commence[rz]?|depart|start|il est|now|limite|livraison|fin|echeance|deadline|finish|end) *(?:(?:a|at|to|by|:|=) *)?(.+)$/.exec(text);
  if (!parts?.[2]) return null;
  const start = /^(?:debut|commence[rz]?|depart|start|il est|now)$/.test(parts[1] ?? "");
  const before = start ? day.start : day.deadline;
  const next = daySuffix.test(parts[2]);
  const rawTime = parts[2].replace(daySuffix, "");
  if ((start && next) || !exactTime.test(rawTime)) return null;
  const time = asMinutes(rawTime);
  if (time === null) return null;
  const value = time + (!start && (next || (before ?? 0) >= DAY_MINUTES) ? DAY_MINUTES : 0);
  if (value === before) return null;
  const limit = day.deadline === null ? DAY_MINUTES : endMinute(day.deadline);
  if (start ? value >= limit : endMinute(value) <= (day.start ?? -1)) return null;
  const fr = day.lang === "fr";
  const label = fr ? (start ? "Début" : "Limite") : (start ? "Start" : "Deadline");
  return {
    changes: { [start ? "$dayStart" : "$dayDeadline"]: dayMinuteText(value) },
    summary: `${label} ${before === null ? "?" : timeLabel(before, fr)} → ${timeLabel(value, fr)}`,
  };
}

function taskChange(text: string, day: DayPlan): DayChange | null {
  const length = [...text.matchAll(durationPattern)];
  if (length.length !== 1) return null;
  const [amount, hours, mins, total] = length[0]!;
  const value = readDuration(hours, mins, total);
  if (!value) return null;
  const candidates: DayChange[] = [];
  for (const [i, task] of day.tasks.entries()) {
    const label = normalize(task.label);
    if (!label || !text.includes(label)) continue;
    const statement = text.replace(label, "#").replace(amount, "@").replace(/(?:la |le |les |the |l')#/, "#");
    const set = /^(?:(?:set|fixe[rz]?|passe[rz]?|reduis|ramene[rz]?|limite[rz]?|trim|cut|change) )?# *(?:(?:a|est de|passe a|prend|dure|to|is|now|takes|:|=) *)?@$/.test(statement);
    const less = /^(?:reduis|raccourcis|diminue|cut|trim|reduce|shorten|retire|enleve) (?:# (?:de|by) @|@ (?:sur |a |du |from )#)$/.test(statement);
    const more = /^(?:augmente[rz]?|ajoute[rz]?|allonge[rz]?|increase|add|extend) (?:# (?:de|by) @|@ (?:sur |a |au |to )#)$/.test(statement);
    if (!set && !less && !more) continue;
    if (!set && task.minutes === null) continue;
    const next = set ? value : (task.minutes ?? 0) + (less ? -value : value);
    if (next < 1 || next > 1440) continue;
    const tasks = day.tasks.map((t, n) => n === i && next !== t.minutes ? { ...t, minutes: next, previous: undefined } : t);
    candidates.push({
      changes: { $dayTasks: tasksText(tasks, day.draft) },
      summary: `${task.label} ${task.minutes ?? "?"} → ${next} min`,
    });
  }
  if (candidates.length !== 1 || candidates[0]?.changes.$dayTasks === tasksText(day.tasks, day.draft)) return null;
  return candidates[0] ?? null;
}

/** One unambiguous change only. The caller owns preview, consent, history and persistence. */
export function parseDayChange(prompt: string, state: Record<string, unknown>, today = localToday()): DayChange | null {
  if (!("$dayTasks" in state) || prompt.length > 400 || /[#@]/.test(prompt)) return null;
  const day = readDay(state);
  const text = normalize(prompt).replace(/[.!?]+$/, "").replace(/^(?:peux-tu|please|can you|could you) /, "");
  if (!text) return null;
  return changeDate(text, day, today) ?? changeClock(text, day) ?? changeBusy(text, day) ?? taskChange(text, day);
}
