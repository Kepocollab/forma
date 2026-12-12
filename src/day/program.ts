import { addDays, parseIsoDay } from "@/plan/planDates";
import { asMinutes, clock, localToday, timeLabel } from "./clock";
import { parseDayPrompt } from "./prompt";
import { scheduleDay, type BusyTime, type DayPlan, type DayResult, type DayTask } from "./schedule";

function safeLabel(label: string) {
  return label.replace(/[|\n\r\u2028\u2029]/g, " ").replace(/```/g, "'''").replace(/\]\]>openui:/gi, "openui ").slice(0, 100);
}

/** Empty local planning window. Both bounds are visible and editable from the first click. */
export function buildEmptyDay(lang: "fr" | "en", now = new Date()) {
  const minute = now.getHours() * 60 + now.getMinutes();
  const rollover = minute >= 1439;
  const date = addDays(localToday(now), Number(rollover));
  const start = rollover ? 540 : Math.max(540, Math.min(1438, Math.ceil(minute / 5) * 5));
  const deadline = Math.min(1439, Math.max(1080, start + 60));
  return makeProgram({ lang, date, start, deadline, tasks: [], busy: [], split: true },
    lang === "fr" ? "Ma journée" : "My day");
}

export function tasksText(tasks: DayTask[], draft?: DayTask) {
  const entries = tasks.map(({ label, minutes, previous, completedOn }) => {
    const checks = completedOn?.length ? "!" + completedOn.join(",") : "";
    return `${minutes ?? "?"}${previous ? "~" + previous : ""}${checks} ${safeLabel(label)}`;
  });
  if (draft) entries.push(`+${draft.minutes ?? "?"} ${safeLabel(draft.label)}`);
  return entries.join("|");
}

export function busyText(spans: BusyTime[]) {
  return spans.map(({ label, start, end }) => `${clock(start)}-${clock(end)} ${safeLabel(label)}`).join("|");
}

function minutesOf(text?: string): number | null {
  const num = Number(text);
  return Number.isInteger(num) && num > 0 && num <= 1440 ? num : null;
}

function readTasks(value: string): Pick<DayPlan, "tasks" | "draft"> {
  if (!value) return { tasks: [] };
  const entries = value.split("|", 50);
  const pending = /^\+(\d+|\?) (.*)$/.exec(entries.at(-1) ?? "");
  if (pending) entries.pop();
  if (entries.length > 48) return { tasks: [] };
  const tasks = entries.map((entry) => {
    const match = /^(\d+|\?)(?:~(\d+))?(?:!([\d,-]+))? (.*)$/.exec(entry);
    const previous = minutesOf(match?.[2]);
    const completedOn = match?.[3]?.split(",").filter((date) => parseIsoDay(date));
    return {
      minutes: minutesOf(match?.[1]), label: safeLabel(match?.[4] ?? entry),
      ...(previous ? { previous } : {}),
      ...(completedOn?.length ? { completedOn } : {}),
    };
  });
  if (!pending) return { tasks };
  return { tasks, draft: { minutes: minutesOf(pending[1]), label: safeLabel(pending[2] ?? "") } };
}

function readBusy(value: string): BusyTime[] {
  if (!value) return [];
  const entries = value.split("|", 25);
  if (entries.length > 24) return [{ label: "", start: null, end: null }];
  return entries.map((entry) => {
    const match = /^(\d{1,2}:\d\d)?[-–](\d{1,2}:\d\d)?(?: (.*))?$/.exec(entry);
    return {
      start: asMinutes(match?.[1] ?? ""), end: asMinutes(match?.[2] ?? ""),
      label: safeLabel(match?.[3] ?? ""),
    };
  });
}

/** Human-readable OpenUI bindings double as the reload format. Never cache the full prompt. */
export function readDay(state: Record<string, unknown>): DayPlan {
  const string = (name: string) => {
    const value = state["$day" + name];
    return typeof value === "string" ? value : "";
  };
  const date = string("Date");
  return {
    lang: string("Lang") === "fr" ? "fr" : "en",
    date: parseIsoDay(date) ? date : "",
    start: asMinutes(string("Start")),
    deadline: asMinutes(string("Deadline")),
    ...readTasks(string("Tasks")),
    busy: readBusy(string("Busy")),
    split: state.$daySplit !== false,
  };
}

export function buildDayProgram(prompt: string): { code: string; title: string; initialState: Record<string, unknown> } | null {
  const day = parseDayPrompt(prompt);
  if (!day) return null;
  const label = safeLabel(day.tasks[0]?.label ?? "").slice(0, 38).trim();
  return makeProgram(day, `${day.lang === "fr" ? "Planning" : "Schedule"} · ${label}`);
}

function makeProgram(day: DayPlan, title: string): { code: string; title: string; initialState: Record<string, unknown> } {
  const initialState = {
    $dayLang: day.lang, $dayDate: day.date, $dayStart: clock(day.start), $dayDeadline: clock(day.deadline),
    $dayTasks: tasksText(day.tasks), $dayBusy: busyText(day.busy), $daySplit: day.split,
  };
  const code = [
    "root = Surface([day])",
    ...Object.entries(initialState).map(([field, value]) => `${field} = ${JSON.stringify(value)}`),
    `day = DayPlanner(${Object.keys(initialState).join(", ")})`,
  ].join("\n");
  return { code, title, initialState };
}

function duration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h${m ? " " + String(m).padStart(2, "0") : ""}` : `${m} min`;
}

export function verdict(result: DayResult, fr: boolean): string {
  if (!result.ready) {
    switch (result.issue) {
      case "start": return fr ? "À quelle heure commencer ?" : "When can you start?";
      case "deadline": return fr ? "Fixer une limite après le début" : "Set a deadline after the start";
      case "task": return fr ? "Compléter les tâches et durées" : "Add tasks and durations";
      case "busy": return fr ? "Vérifier le créneau bloqué" : "Check the blocked time";
    }
  }
  if (!result.required) {
    const free = duration(result.available);
    return fr ? `${free} disponible${result.available === 60 || result.available === 1 ? "" : "s"}` : `${free} available`;
  }
  const margin = result.busy.reduce((free, block) =>
    free - Math.max(0, Math.min(block.end, result.deadline) - Math.max(block.start, result.finish)),
  result.deadline - result.finish);
  if (!margin) return fr ? "Juste à temps" : "Right on time";
  if (margin < 0) return fr ? `${duration(-margin)} de retard` : `${duration(-margin)} late`;
  return fr ? `${duration(margin)} de marge` : `${duration(margin)} to spare`;
}

export function dayProgress(day: DayPlan) {
  const pending = day.tasks.filter((t) => !t.completedOn?.includes(day.date));
  const count = day.tasks.length - pending.length;
  const remaining = pending.reduce((minutes, task) => minutes + (task.minutes ?? 0), 0);
  const complete = count > 0 && !pending.length;
  const summary = day.lang === "fr"
    ? complete ? "Journée terminée" : `${duration(remaining)} restante${remaining === 1 || remaining === 60 ? "" : "s"}`
    : complete ? "Day complete" : `${duration(remaining)} left`;
  return { count, complete, summary };
}

export function daySummary(state: Record<string, unknown>): string {
  if (!("$dayTasks" in state)) return "";
  const day = readDay(state);
  const plan = scheduleDay(day);
  const fr = day.lang === "fr";
  const progress = dayProgress(day);
  if (plan.ready && progress.count) return `${progress.summary} · ${progress.count}/${day.tasks.length}`;
  const eta = plan.ready && plan.required ? `${fr ? "Fin" : "Finish"} ${timeLabel(plan.finish)} · ` : "";
  return eta + verdict(plan, fr);
}
