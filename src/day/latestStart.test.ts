import { describe, expect, it } from "vitest";
import { latestStart } from "./latestStart";
import { scheduleDay, type DayPlan } from "./schedule";

const studio: DayPlan = {
  lang: "fr", date: "2026-12-12", start: null, deadline: 1080, split: true,
  busy: [{ label: "Réunion", start: 960, end: 990 }],
  tasks: [
    { label: "Montage", minutes: 90 }, { label: "Sous-titres", minutes: 30 },
    { label: "Export", minutes: 25 }, { label: "Publication", minutes: 10 },
  ],
};

function fits(day: DayPlan, start: number) {
  const plan = scheduleDay({ ...day, start });
  return plan.ready && plan.deadline !== null && plan.finish <= plan.deadline;
}

describe("Latest feasible start", () => {
  it("finds the last minute without guessing or changing the user's day", () => {
    const before = JSON.stringify(studio);
    expect(latestStart(studio)).toEqual({ start: 895, finish: 1080 });
    expect(fits(studio, 896)).toBe(false);
    expect(JSON.stringify(studio)).toBe(before);
  });

  it("keeps whole jobs intact even when the last finish is earlier than the deadline", () => {
    const day = { ...studio, split: false };
    expect(latestStart(day)).toEqual({ start: 870, finish: 1055 });
    expect(fits(day, 871)).toBe(false);
  });

  it("handles touching and overlapping meetings, including one crossing the deadline", () => {
    const day = { ...studio, tasks: [{ label: "Lecture", minutes: 60 }], busy: [
      { label: "A", start: 1030, end: 1050 }, { label: "B", start: 1040, end: 1110 },
      { label: "C", start: 1010, end: 1030 },
    ] };
    expect(latestStart(day)).toEqual({ start: 950, finish: 1010 });
  });

  it("distinguishes midnight as a start from midnight as an exclusive day boundary", () => {
    const day = { ...studio, deadline: 0, tasks: [{ label: "A", minutes: 30 }], busy: [] };
    expect(latestStart(day)).toEqual({ start: 1410, finish: 1440 });
    expect(latestStart({ ...day, busy: [{ label: "B", start: 30, end: 0 }] }))
      .toEqual({ start: 0, finish: 30 });
    expect(latestStart({ ...day, busy: [{ label: "B", start: 0, end: 0 }] })).toBe("impossible");
  });

  it("distinguishes insufficient time from incomplete data and work in progress", () => {
    expect(latestStart({ ...studio, deadline: 150 })).toBe("impossible");
    expect(latestStart({ ...studio, deadline: null })).toBeNull();
    expect(latestStart({ ...studio, date: "" })).toBeNull();
    expect(latestStart({ ...studio, tasks: [] })).toBeNull();
    expect(latestStart({ ...studio, tasks: [{ label: "Edit", minutes: null }] })).toBeNull();
    expect(latestStart({ ...studio, busy: [{ label: "A", start: 500, end: null }] })).toBeNull();
    expect(latestStart({ ...studio, tasks: [{ label: "Edit", minutes: 30, completedOn: [studio.date] }] })).toBeNull();
  });

  it("agrees with an exhaustive forward search across small, fragmented calendars", () => {
    for (const split of [true, false]) for (let mask = 0; mask < 64; mask++) {
      const busy = Array.from({ length: 6 }, (_, i) => ({ label: "M", start: 4 * i, end: 4 * i + 2 }))
        .filter((_, i) => mask & (1 << i));
      for (const first of [2, 5, 9]) {
        const day = { ...studio, split, deadline: 24, busy,
          tasks: [{ label: "A", minutes: first }, { label: "B", minutes: 3 }, { label: "C", minutes: 5 }] };
        let latest = 23;
        while (latest >= 0 && !fits(day, latest)) latest--;
        const answer = latestStart(day);
        expect(answer === "impossible" ? -1 : answer?.start).toBe(latest);
      }
    }
  });
});
