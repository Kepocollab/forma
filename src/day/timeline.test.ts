import { describe, expect, it } from "vitest";
import { scheduleDay } from "./schedule";
import { parseDayPrompt } from "./prompt";
import { dragMinutes, visibleSlots } from "./timeline";

const day = parseDayPrompt("Start 15:00, finish by 18:00. Editing 90 min, delivery 65 min. Meeting 16:00 to 16:30.")!;
const scheduled = scheduleDay(day);
if (!scheduled.ready) throw new Error(scheduled.issue);

describe("Day timeline manipulation", () => {
  it("colours only the part of the task that overruns", () => {
    expect(visibleSlots(scheduled, 1)).toEqual([
      { start: 1020, end: 1080, late: false }, { start: 1080, end: 1085, late: true },
    ]);
  });

  it("skips the blocked time while shortening a split task from the edge", () => {
    expect(dragMinutes(1020, 90, 1015, scheduled.busy)).toBe(85);
    expect(dragMinutes(1020, 90, 970, scheduled.busy)).toBe(60);
    expect(dragMinutes(1020, 90, 950, scheduled.busy)).toBe(50);
    expect(dragMinutes(1020, 90, 880, scheduled.busy)).toBe(1);
  });

  it("skips the blocked time while extending a task", () => {
    expect(dragMinutes(950, 50, 1000, scheduled.busy)).toBe(70);
    expect(dragMinutes(950, 50, 980, scheduled.busy)).toBe(60);
    expect(dragMinutes(950, 50, 975, [])).toBe(75);
  });
});
