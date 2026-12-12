import { describe, expect, it } from "vitest";
import { buildDayProgram, busyText, daySummary, readDay, tasksText } from "./program";
import { scheduleDay } from "./schedule";

const prompt = "2026-12-18. Je dois envoyer à 17h. Il est 15h. Enregistrement 90 min et mixage 15 min. Appel de 15h30 à 16h.";
const state = () => buildDayProgram(prompt)?.initialState ?? {};

describe("Personal scheduling state", () => {
  it("recovers a normalised plan without persisting the full prompt", () => {
    const program = buildDayProgram(prompt);
    expect(program?.code).not.toContain("Je dois envoyer");
    expect(readDay(state())).toEqual({
      lang: "fr", date: "2026-12-18", start: 900, deadline: 1020, split: true,
      tasks: [{ label: "Enregistrement", minutes: 90 }, { label: "Mixage", minutes: 15 }],
      busy: [{ label: "Appel", start: 930, end: 960 }],
    });
    expect(buildDayProgram("Compare Rome vs Milan")).toBeNull();
    expect(daySummary({})).toBe("");
  });

  it("keeps a previous duration through reload so the user can restore it", () => {
    const day = readDay(state());
    const edit = { label: "Enregistrement", minutes: 75, previous: 90 };
    const next = { ...state(), $dayTasks: tasksText([edit, day.tasks[1]!]) };
    expect(readDay(next).tasks[0]).toEqual(edit);
    expect(daySummary(state())).toContain("17:15");
    expect(daySummary(state())).toContain("15 min");
    expect(daySummary(next)).toContain("17:00");
    expect(daySummary(next)).not.toContain("retard");
  });

  it("keeps draft rows through reload and fails closed on malformed meetings", () => {
    const busy = [{ start: 0, end: null, label: "Réunion" }];
    expect(readDay({ $dayBusy: busyText(busy) }).busy).toEqual(busy);
    expect(scheduleDay(readDay({ ...state(), $dayBusy: "x" }))).toEqual({ ready: false, issue: "busy" });
    const tasks = [{ label: "", minutes: null }, { label: "Test", minutes: 5 }];
    expect(readDay({ $dayTasks: tasksText(tasks) }).tasks).toEqual(tasks);
    expect(daySummary({ ...state(), $dayTasks: "0 Unknown" })).not.toContain("17:");
  });

  it("keeps delimiter characters and whitespace from creating extra time blocks", () => {
    const tasks = [{ label: "A|B\n2 C", minutes: 10 }];
    const day = readDay({ ...state(), $dayTasks: tasksText(tasks) });
    expect(day.tasks).toHaveLength(1);
    expect(day.tasks[0]?.minutes).toBe(10);
  });

  it("signals next-day overruns clearly", () => {
    const next = buildDayProgram("Start at 23:00, finish by 23:30. Read 70 minutes.");
    expect(daySummary(next?.initialState ?? {})).toContain("00:10 +1");
  });

  it("does not advertise a blocked final hour as spare time", () => {
    const next = buildDayProgram("From 3 pm to 6 pm. Writing 90 minutes. Meeting 5pm to 6pm.");
    expect(daySummary(next?.initialState ?? {})).toContain("30 min to spare");
  });
});
