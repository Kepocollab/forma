import { describe, expect, it } from "vitest";
import { addDays, formatDelta, formatRange, parseIsoDay } from "./planDates";
import { criticalPath, schedulePlan } from "./planSchedule";
import type { PlanTaskSpec, TaskStatus } from "./planTypes";

const START = "2027-05-01";

function fixture(durations: number[], statuses: TaskStatus[] = ["done", "doing", "todo", "doing", "todo"]): PlanTaskSpec[] {
  const [cadrage = 1, prototype = 1, tests = 1, film = 1] = durations;
  const [s0 = "todo", s1 = "todo", s2 = "todo", s3 = "todo", s4 = "todo"] = statuses;
  const base = (id: string, name: string, days: number, after: string[], status: TaskStatus, fixed = false): PlanTaskSpec => ({ id, name, days, after, status, icon: "scan", fixed });
  return [
    base("cadrage", "Cadrage", cadrage, [], s0),
    base("prototype", "Prototype", prototype, ["cadrage"], s1),
    base("tests", "Tests", tests, ["prototype"], s2),
    base("film", "Film", film, ["cadrage"], s3),
    base("sortie", "Sortie", 1, ["tests", "film"], s4, true),
  ];
}

function ranges(durations: number[]) {
  const result = schedulePlan(START, fixture(durations));
  if (!result.ok) throw new Error("invalid");
  return { s: result.schedule, r: result.schedule.tasks.map((task) => [task.startDay, task.endDay]) };
}

// The eight reference cases (durations = cadrage, prototype, tests, film; release day in May; delta vs 11 May).
const CASES: Array<[string, number[], number, number]> = [
  ["initial", [2, 5, 3, 6], 11, 0],
  ["prototype-plus-1", [2, 6, 3, 6], 12, 1],
  ["film-plus-1", [2, 5, 3, 7], 11, 0],
  ["egalite", [2, 5, 3, 8], 11, 0],
  ["film-critique", [2, 4, 3, 8], 11, 0],
  ["durees-minimales", [1, 1, 1, 1], 4, -7],
  ["utilisateur-25", [8, 8, 8, 3], 25, 14],
  ["retour-24", [8, 8, 7, 3], 24, 13],
];

describe("schedulePlan · reference cases", () => {
  it.each(CASES)("%s", (_name, durations, release, delta) => {
    const { s } = ranges(durations);
    expect(s.releaseDay).toBe(release);
    expect(s.release).toBe(`2027-05-${String(release).padStart(2, "0")}`);
    expect(s.releaseDay - 11).toBe(delta);
    expect(s.sinkId).toBe("sortie");
  });

  it("initial ranges match the brief", () => {
    expect(ranges([2, 5, 3, 6]).r).toEqual([[1, 2], [3, 7], [8, 10], [3, 8], [11, 11]]);
  });

  it("prototype 6 → tests 9–11, release 12", () => {
    expect(ranges([2, 6, 3, 6]).r).toEqual([[1, 2], [3, 8], [9, 11], [3, 8], [12, 12]]);
  });

  it("film-critique ranges", () => {
    expect(ranges([2, 4, 3, 8]).r).toEqual([[1, 2], [3, 6], [7, 9], [3, 10], [11, 11]]);
  });

  it("25 May state: film 9–11, tests 17–24, release 25 (+14 j); tests 7 → 24", () => {
    const { s, r } = ranges([8, 8, 8, 3]);
    expect(r[3]).toEqual([9, 11]);
    expect(r[2]).toEqual([17, 24]);
    expect(formatDelta(s.releaseDay - 11, "fr")).toBe("+14 j");
    expect(ranges([8, 8, 7, 3]).s.releaseDay).toBe(24);
    const mock = schedulePlan(START, fixture([8, 8, 8, 3], ["done", "done", "todo", "doing", "todo"]));
    expect(mock.ok && mock.schedule.tasks.filter((task) => task.status === "done").length).toBe(2);
  });

  it("status never changes a duration", () => {
    const a = schedulePlan(START, fixture([2, 5, 3, 6], ["todo", "todo", "todo", "todo", "todo"]));
    const b = schedulePlan(START, fixture([2, 5, 3, 6], ["done", "done", "done", "done", "done"]));
    expect(a.ok && b.ok && a.schedule.releaseDay === b.schedule.releaseDay).toBe(true);
  });

  it("critical path follows the longest branch", () => {
    expect([...criticalPath(ranges([2, 5, 3, 6]).s)].sort()).toEqual(["cadrage", "prototype", "sortie", "tests"]);
    expect([...criticalPath(ranges([2, 4, 3, 8]).s)]).toContain("film");
  });
});

describe("schedulePlan · invalid input keeps callers safe", () => {
  it("detects cycles", () => {
    const tasks = fixture([2, 5, 3, 6]);
    tasks[0] = { ...(tasks[0] as PlanTaskSpec), after: ["tests"] };
    const result = schedulePlan(START, tasks);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.kind).toBe("cycle");
  });
  it("rejects durations above the 365-day cap", () => {
    const tasks = fixture([366, 5, 3, 6]);
    const result = schedulePlan(START, tasks);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.some((issue) => issue.kind === "invalid-duration")).toBe(true);
  });
  it("detects unknown ids, duplicates and invalid dates", () => {
    const tasks = fixture([2, 5, 3, 6]);
    const [first, second] = tasks as [PlanTaskSpec, PlanTaskSpec];
    expect(schedulePlan(START, [...tasks, { ...second, after: ["ghost"], id: "x" }]).ok).toBe(false);
    expect(schedulePlan(START, [...tasks, first]).ok).toBe(false);
    expect(schedulePlan("2027-02-30", tasks).ok).toBe(false);
    expect(schedulePlan(START, []).ok).toBe(false);
  });
});

describe("calendar arithmetic", () => {
  it("crosses month ends, leap years and DST without drift", () => {
    expect(addDays("2027-04-29", 3)).toBe("2027-05-02");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(addDays("2027-03-27", 2)).toBe("2027-03-29");
    expect(addDays("2027-10-30", 2)).toBe("2027-11-01");
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
    expect(parseIsoDay("2027-02-29")).toBeNull();
    expect(parseIsoDay("2028-02-29")).not.toBeNull();
  });
  it("formats ranges in French and English", () => {
    expect(formatRange("2027-05-03", "2027-05-07", "fr")).toBe("3 – 7 mai");
    expect(formatRange("2027-04-30", "2027-05-02", "fr")).toBe("30 avr. – 2 mai");
    expect(formatRange("2027-05-11", "2027-05-11", "fr")).toBe("11 mai");
    expect(formatRange("2027-05-03", "2027-05-07", "en")).toBe("May 3 – 7");
    expect(formatRange("2027-12-30", "2028-01-02", "fr")).toBe("30 déc. 2027 – 2 janv. 2028");
  });
});
