import { describe, expect, it } from "vitest";
import { carryOver } from "./carryOver";
import type { DayPlan, DayTask } from "./schedule";

function plan(date: string, tasks: DayTask[]): DayPlan {
  return { lang: "en", date, start: 540, deadline: 1080, tasks, busy: [], split: true };
}

describe("carrying unfinished tasks to the next day", () => {
  it("appends unfinished tasks with their label and duration only", () => {
    const from = plan("2026-12-13", [
      { label: "Video edit", minutes: 90, completedOn: ["2026-12-13"] },
      { label: "Grocery run", minutes: 30, previous: 45, completedOn: ["2026-12-12"] },
    ]);
    const to = plan("2026-12-14", [{ label: "December budget", minutes: 20 }]);
    expect(carryOver(from, to).tasks).toEqual([
      { label: "December budget", minutes: 20 },
      { label: "Grocery run", minutes: 30 },
    ]);
  });

  it("skips labels already present, ignoring case and accents", () => {
    const from = plan("2026-12-13", [
      { label: "Café run", minutes: 25 },
      { label: "WEBSITE LAUNCH", minutes: 60 },
      { label: "Grocery  run", minutes: 15 },
    ]);
    const to = plan("2026-12-14", [
      { label: "cafe RUN", minutes: 10 },
      { label: "Website launch", minutes: 30 },
    ]);
    expect(carryOver(from, to).tasks.map((task) => task.label))
      .toEqual(["cafe RUN", "Website launch", "Grocery  run"]);
  });

  it("ignores finished work, blank rows and duplicates from the same day", () => {
    const from = plan("2026-12-13", [
      { label: "Grocery run", minutes: 20 },
      { label: "Grocery run", minutes: 20 },
      { label: "December budget", minutes: 15, completedOn: ["2026-12-13"] },
      { label: "   ", minutes: 5 },
    ]);
    expect(carryOver(from, plan("2026-12-14", [])).tasks).toEqual([{ label: "Grocery run", minutes: 20 }]);
  });

  it("keeps unknown durations so the next day can ask for them", () => {
    const from = plan("2026-12-13", [{ label: "Grocery run", minutes: null }]);
    expect(carryOver(from, plan("2026-12-14", [])).tasks).toEqual([{ label: "Grocery run", minutes: null }]);
  });

  it("returns the destination untouched when nothing is unfinished", () => {
    const to = plan("2026-12-14", [{ label: "December budget", minutes: 20 }]);
    const finished = plan("2026-12-13", [{ label: "Grocery run", minutes: 20, completedOn: ["2026-12-13"] }]);
    expect(carryOver(finished, to)).toBe(to);
    expect(carryOver(plan("2026-12-13", []), to)).toBe(to);
  });

  it("never mutates either plan", () => {
    const from = plan("2026-12-13", [{ label: "Grocery run", minutes: 20 }]);
    const to = plan("2026-12-14", []);
    carryOver(from, to);
    expect(from.tasks).toHaveLength(1);
    expect(to.tasks).toHaveLength(0);
  });
});
