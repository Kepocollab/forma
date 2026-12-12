import { describe, expect, it } from "vitest";
import { parseFormaProgram } from "@/engine/openuiParser";
import { dayCalendar } from "./calendar";
import { buildEmptyDay, daySummary, readDay, tasksText } from "./program";
import { scheduleDay, trimOption, type DayPlan } from "./schedule";

const morning = () => buildEmptyDay("fr", new Date(2026, 11, 12, 8, 41));

describe("My day, first click", () => {
  it("creates an entirely empty, editable day with the customer's actual local date", () => {
    const { initialState, title, code } = morning();
    const day = readDay(initialState);
    expect(title).toBe("Ma journée");
    expect(day).toEqual({ date: "2026-12-12", lang: "fr", start: 540, deadline: 1080, tasks: [], busy: [], split: true });
    const parsed = parseFormaProgram(code);
    expect(parsed.meta).toMatchObject({ errors: [], unresolved: [], orphaned: [], incomplete: false });
    expect(parsed.stateDeclarations).toEqual(initialState);
    expect(dayCalendar(day, "blank")).toBeNull();
    expect(daySummary(initialState)).toContain("9 h disponibles");
  });

  it("starts at the next five-minute mark when the morning has begun", () => {
    const { initialState, title } = buildEmptyDay("en", new Date(2026, 2, 31, 10, 52));
    expect(title).toBe("My day");
    expect(initialState).toMatchObject({ $dayDate: "2026-03-31", $dayStart: "10:55", $dayDeadline: "18:00" });
    expect(daySummary(initialState)).toContain("7 h 05 available");
  });

  it("offers a usable time window after hours and handles midnight rollover", () => {
    const late = buildEmptyDay("en", new Date(2026, 11, 31, 19, 22)).initialState;
    expect(late.$dayStart).toBe("19:25");
    expect(scheduleDay(readDay(late))).toMatchObject({ ready: true });
    const night = buildEmptyDay("fr", new Date(2026, 11, 31, 23, 59)).initialState;
    expect(night).toMatchObject({ $dayDate: "2027-01-01", $dayStart: "09:00", $dayDeadline: "18:00" });
  });

  it("shows free time before the first task, subtracting new blocked periods", () => {
    const state = { ...morning().initialState, $dayBusy: "10:00-11:00 Démo|10:30-11:30 Réunion" };
    expect(daySummary(state)).toContain("7 h 30 disponibles");
    expect(scheduleDay(readDay(state))).toMatchObject({ ready: true, available: 450, slots: [] });
  });
});

describe("Daily progress", () => {
  const tasks = [
    { label: "Préparer", minutes: 90, completedOn: ["2026-12-12"] },
    { label: "Revoir", minutes: 15 },
  ];
  const state = () => ({ ...morning().initialState, $dayTasks: tasksText(tasks) });
  it("remembers a check after a reload and keeps the original planned time clear", () => {
    const day = readDay(JSON.parse(JSON.stringify(state())));
    expect(day.tasks).toEqual(tasks);
    expect(daySummary(state())).toContain("15 min restantes");
    expect(scheduleDay(day)).toMatchObject({ required: 105, finish: 645 });
  });

  it("does not export completed tasks or move a pending task into their place", () => {
    const file = dayCalendar(readDay(state()), "my-day")!;
    expect(file).not.toContain("Préparer");
    expect(file).toContain("SUMMARY:Revoir");
    expect(file).toContain("DTSTART:20261212T103000");
  });

  it("rules out reductions on already completed tasks", () => {
    const day: DayPlan = { ...readDay(state()), deadline: 640 };
    expect(trimOption(day)).toEqual({ task: 1, minutes: 10 });
  });

  it("reuses the list tomorrow and shows earlier checks when returning to the original day", () => {
    const tomorrow = { ...state(), $dayDate: "2026-12-13" };
    expect(daySummary(tomorrow)).not.toContain("15 min restantes");
    expect(dayCalendar(readDay(tomorrow), "my-day")).toContain("SUMMARY:Préparer");
    expect(daySummary({ ...tomorrow, $dayDate: "2026-12-12" })).toContain("15 min restantes");
  });

  it("never loses a draft on reload or schedules it before acceptance", () => {
    const draft = { label: "À préciser", minutes: 25 };
    const next = { ...state(), $dayTasks: tasksText(tasks, draft) };
    const day = readDay(next);
    expect(day.draft).toEqual(draft);
    expect(day.tasks).toEqual(tasks);
    expect(dayCalendar(day, "tasks")).not.toContain("À préciser");
    expect(daySummary(next)).toContain("15 min restantes");
  });
});
