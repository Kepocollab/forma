import { describe, expect, it } from "vitest";
import { scheduleDay, trimOption, type DayPlan } from "./schedule";

const studio: DayPlan = {
  lang: "fr", date: "2026-12-12", start: 900, deadline: 1080, split: true,
  busy: [{ label: "Réunion", start: 960, end: 990 }],
  tasks: [
    { label: "Montage", minutes: 90 }, { label: "Sous-titres", minutes: 30 },
    { label: "Export", minutes: 25 }, { label: "Publication", minutes: 10 },
  ],
};

function result(day: DayPlan) {
  const plan = scheduleDay(day);
  if (!plan.ready) throw new Error(plan.issue);
  return plan;
}

describe("Sequential day schedule", () => {
  it("uses both sides of a meeting without booking over it", () => {
    const plan = result(studio);
    expect(plan).toMatchObject({ required: 155, available: 150, finish: 1085 });
    expect(plan.slots).toEqual([
      { task: 0, start: 900, end: 960 }, { task: 0, start: 990, end: 1020 },
      { task: 1, start: 1020, end: 1050 }, { task: 2, start: 1050, end: 1075 },
      { task: 3, start: 1075, end: 1085 },
    ]);
  });

  it("reads a midnight deadline and busy end as the end of the day", () => {
    const day = { ...studio, deadline: 0, busy: [{ label: "Soirée", start: 1200, end: 0 }] };
    const plan = result(day);
    expect(plan.deadline).toBe(1440);
    expect(plan.available).toBe(300);
    expect(plan.finish).toBe(1055);
    expect(plan.busy).toEqual([{ start: 1200, end: 1440 }]);
  });

  it("offers a reversible five-minute adjustment without altering the input", () => {
    const edit = trimOption(studio);
    expect(edit).toEqual({ task: 0, minutes: 85 });
    const updated = { ...studio, tasks: studio.tasks.map((t, i) => i ? t : { ...t, minutes: edit!.minutes }) };
    expect(result(updated).finish).toBe(1080);
    expect(trimOption(updated)).toBeNull();
    expect(result(studio).finish).toBe(1085);
  });

  it("does not squeeze a task into a slot too short when splitting is off", () => {
    const day = { ...studio, split: false };
    const plan = result(day);
    expect(plan.slots[0]).toEqual({ task: 0, start: 990, end: 1080 });
    expect(plan.finish).toBe(1145);
    // Fitting the edit before the meeting saves 60 minutes of dead time.
    expect(trimOption(day)).toEqual({ task: 0, minutes: 60 });
  });

  it("clips intervals to the time window and counts overlaps only once", () => {
    const day = { ...studio, busy: [
      { label: "c", start: 1070, end: 1120 },
      { label: "a", start: 860, end: 915 },
      { label: "b", start: 900, end: 930 },
    ] };
    expect(result(day)).toMatchObject({ available: 140, finish: 1135 });
    expect(trimOption(day)).toEqual({ task: 0, minutes: 75 });
  });

  it("does not penalize work finishing exactly when a meeting begins", () => {
    const day = { ...studio, deadline: 970, tasks: [{ label: "Task", minutes: 60 }] };
    expect(result(day)).toMatchObject({ available: 60, finish: 960 });
    expect(trimOption(day)).toBeNull();
  });

  it("rejects impossible spans instead of inventing a number", () => {
    expect(scheduleDay({ ...studio, start: null })).toMatchObject({ ready: false, issue: "start" });
    expect(scheduleDay({ ...studio, deadline: 895 })).toMatchObject({ ready: false, issue: "deadline" });
    expect(scheduleDay({ ...studio, tasks: [{ label: "A", minutes: null }] })).toMatchObject({ ready: false, issue: "task" });
    expect(scheduleDay({ ...studio, busy: [{ label: "A", start: 999, end: 995 }] })).toMatchObject({ ready: false, issue: "busy" });
  });

  it("never drops an entire task to manufacture feasibility", () => {
    const day = { ...studio, deadline: 905 };
    expect(result(day).available).toBe(5);
    expect(trimOption(day)).toBeNull();
  });
});
