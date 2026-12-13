import { describe, expect, it } from "vitest";
import { dayCalendar } from "./calendar";
import { parseDayChange } from "./changes";
import { latestStart } from "./latestStart";
import { buildDayProgram, daySummary, readDay } from "./program";
import { parseDayPrompt } from "./prompt";
import { scheduleDay, trimOption } from "./schedule";

const date = "2026-12-31";
const parse = (text: string) => parseDayPrompt(text, date)!;

describe("Real task sequences through midnight", () => {
  it.each([
    ["Départ fixe à 23h40. Inspection 35 min puis rangement 20 min.", "fr", "Inspection", "Rangement"],
    ["Start fixed at 11:40 pm. Inspect 35 min then clean 20 min.", "en", "Inspect", "Clean"],
  ])("uses a fixed start without fabricating a deadline: %s", (text, lang, first, second) => {
    const day = parse(text);
    expect(day).toMatchObject({ lang, date, start: 1420, deadline: null, tasks: [
      { label: first, minutes: 35 }, { label: second, minutes: 20 },
    ] });
    const result = scheduleDay(day);
    expect(result).toMatchObject({ ready: true, start: 1420, finish: 1475, deadline: null, required: 55, available: null,
      slots: [{ task: 0, start: 1420, end: 1455 }, { task: 1, start: 1455, end: 1475 }],
    });
    expect(latestStart(day)).toBeNull();
    expect(trimOption(day, result)).toBeNull();
  });

  it.each([
    ["Contrôle à 23h40 pendant 35 min puis rangement 20 min.", "Contrôle", "Rangement"],
    ["Inspection at 11:40 pm for 35 min, then clean for 20 min.", "Inspection", "Clean"],
  ])("keeps the name and duration of the first timed activity: %s", (text, first, second) => {
    const day = parse(text);
    expect(day).toMatchObject({ start: 1420, deadline: null, tasks: [
      { label: first, minutes: 35 }, { label: second, minutes: 20 },
    ] });
    expect(scheduleDay(day)).toMatchObject({ finish: 1475, required: 55 });
  });

  it.each([
    ["Départ à 23h40. Contrôle (35 min) puis appel puis rangement (20 min).", "Contrôle", "Appel", "Rangement"],
    ["Start at 23:40. Inspect (35 min) then call then clean (20 min).", "Inspect", "Call", "Clean"],
  ])("retains an explicit task whose duration is unknown: %s", (text, first, middle, last) => {
    const day = parse(text);
    expect(day.tasks).toEqual([
      { label: first, minutes: 35 }, { label: middle, minutes: null }, { label: last, minutes: 20 },
    ]);
    expect(scheduleDay(day)).toMatchObject({ ready: false, issue: "task" });
  });

  it.each([
    "2026-12-31. De 23h40 à 1h10 le lendemain. Inspection 35 min, rangement 20 min. Appel à 23h55 pour 25 min.",
    "2026-12-31. Start at 11:40 pm. Inspect 35 min, clean 20 min. Deadline 1:10 am the next day. Meeting at 11:55 pm for 25 min.",
  ])("keeps next-day deadline and the known blocked span through reload and ICS: %s", (text) => {
    const program = buildDayProgram(text)!;
    const state = JSON.parse(JSON.stringify(program.initialState)) as Record<string, unknown>;
    expect(state.$dayDeadline).toBe("01:10+1");
    expect(state.$dayBusy).toMatch(/^23:55-00:20\+1 /);
    const day = readDay(state);
    expect(day).toMatchObject({ date, start: 1420, deadline: 1510, busy: [{ start: 1435, end: 1460 }] });
    expect(scheduleDay(day)).toMatchObject({ ready: true, finish: 1500, available: 65, required: 55 });
    const exported = dayCalendar(day, "overnight")!;
    expect(exported).toContain("DTSTART:20261231T234000\r\nDTEND:20261231T235500");
    expect(exported).toContain("DTSTART:20270101T002000\r\nDTEND:20270101T004000");
    expect(exported.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    const reused = dayCalendar({ ...day, date: "2027-01-02" }, "overnight")!;
    expect(reused).toContain("DTSTART:20270103T002000");
    expect(reused).not.toContain("DTSTART:20270101T002000");
  });

  it("keeps an explicit overnight meeting out of task durations", () => {
    const day = parse("Start at 23:40. Inspect 35 minutes, clean 20 min. Meeting at 12:10 am the next day for 10 min.");
    expect(day.busy).toEqual([{ label: "Meeting", start: 1450, end: 1460 }]);
    expect(day.tasks.map(({ minutes }) => minutes)).toEqual([35, 20]);
    expect(scheduleDay(day)).toMatchObject({ finish: 1485, deadline: null });
  });

  it("never interprets an inverted unmarked time as tomorrow", () => {
    const program = buildDayProgram("De 23h40 à 01h10. Inspection 35 min, rangement 20 min.")!;
    const day = readDay(program.initialState);
    expect(day.deadline).toBe(70);
    expect(scheduleDay(day)).toMatchObject({ ready: false, issue: "deadline" });
    expect(daySummary(program.initialState)).toMatch(/lendemain/i);
    expect(dayCalendar(day, "ambiguous")).toBeNull();
  });

  it("requires the day to be named before a correction can reverse a time boundary", () => {
    const program = buildDayProgram("Départ à 23h40. Inspection 35 min puis rangement 20 min.")!;
    const state = program.initialState;
    expect(parseDayChange("Limite à 01:10", state, date)).toBeNull();
    const patch = parseDayChange("Limite à 01:10 le lendemain", state, date)!;
    const revised = { ...state, ...patch.changes };
    expect(revised.$dayDeadline).toBe("01:10+1");
    expect(readDay(revised)).toMatchObject({ start: 1420, deadline: 1510 });
    expect(parseDayChange("Limite à 01:15", revised, date)?.changes.$dayDeadline).toBe("01:15+1");
    expect(patch.summary).toContain("le lendemain");
  });

  it("preserves a duration-less first and last activity when the sequence is explicit", () => {
    const day = parse("Start at 23:40. Prepare then bake 35 minutes then clean up.");
    expect(day.tasks).toEqual([
      { label: "Prepare", minutes: null }, { label: "Bake", minutes: 35 }, { label: "Clean up", minutes: null },
    ]);
    expect(scheduleDay(day)).toMatchObject({ ready: false, issue: "task" });
  });

  it("handles hyphenated duration adjectives without tagging a trailing question as a task", () => {
    const day = parse("Starting at 11:40 pm, 15-min briefing, 35-minute inspection, then 20-minute cleanup, then tell me when we finish.");
    expect(day.tasks).toEqual([
      { label: "Briefing", minutes: 15 }, { label: "Inspection", minutes: 35 }, { label: "Cleanup", minutes: 20 },
    ]);
    expect(scheduleDay(day)).toMatchObject({ ready: true, finish: 1490 });
  });

  it("does not treat malformed deadline input the same as an absent deadline", () => {
    const program = buildDayProgram("Start at 23:40. Deadline 01:75 the next day. Inspect 35 min.")!;
    expect(scheduleDay(readDay(program.initialState))).toMatchObject({ ready: false, issue: "deadline" });
  });

  it("offers the last feasible start on the same date when a next-day deadline is explicit", () => {
    const day = parse("Deadline 1:10 am the next day. Inspect 105 min, clean 20 min.");
    expect(day.deadline).toBe(1510);
    expect(latestStart(day)).toEqual({ start: 1385, finish: 1510 });
    expect(scheduleDay({ ...day, start: 1386 })).toMatchObject({ finish: 1511, deadline: 1510 });
  });
});
