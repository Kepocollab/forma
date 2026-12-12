import { describe, expect, it } from "vitest";
import type { PlanTaskSpec } from "./planTypes";
import { schedulePlan } from "./planSchedule";
import { earlierOptions, previewCut, releaseCuts, shiftedStarts } from "./releaseSeek";

const make = (id: string, days: number, after: string[] = [], extra?: Partial<PlanTaskSpec>): PlanTaskSpec =>
  ({ id, name: id, days, after, status: "todo", fixed: false, icon: "scan", ...extra });
function plan(tasks: PlanTaskSpec[]) {
  const result = schedulePlan("2028-02-20", tasks);
  if (!result.ok) throw new Error("Invalid schedule");
  return result.schedule;
}
const sample = [
  make("brief", 2), make("build", 5, ["brief"]), make("test", 3, ["build"]),
  make("film", 6, ["brief"]), make("launch", 1, ["film", "test"], { fixed: true }),
];

describe("bring a date forward with a single proposed change", () => {
  it("finds the least compression first and discloses actual downstream moves across leap day", () => {
    const source = plan(sample);
    const options = earlierOptions(source, 2);
    expect(options.map(o => [o.id, o.to])).toEqual([["build", 3], ["test", 1]]);
    const preview = previewCut(source, options[0]);
    if (!preview) throw new Error("Missing valid preview");
    expect(Math.max(...releaseCuts(source).map(c => c.max))).toBe(2);
    expect(source.release).toBe("2028-03-01");
    expect(preview.release).toBe("2028-02-28");
    expect(shiftedStarts(source, preview)).toEqual([{ name: "test", from: "2028-02-27", to: "2028-02-25" }]);
    expect(preview.byId.get("film")).toEqual(source.byId.get("film"));
    expect(source.byId.get("build")?.days).toBe(5);
    expect(earlierOptions(source, 3)).toEqual([]);
  });

  it("never rewrites started work, milestones, a tied second branch or invalid deadlines", () => {
    const source = plan(sample.map(t => t.id === "test" ? { ...t, status: "doing" } : t));
    expect(earlierOptions(source, 1)).toEqual([]);
    const tied = plan([make("a", 3), make("b", 3)]);
    expect(earlierOptions(tied, 1)).toEqual([]);
    for (const n of [0, -1, 1.5, 11, NaN]) expect(earlierOptions(plan(sample), n)).toEqual([]);
  });

  it("agrees with trying every shorter duration even for overlaps clipped by both neighbours", () => {
    let seed = 449;
    const rand = (limit: number) => (seed = (seed * 16807) % 2147483647) % limit;
    for (let i = 0; i < 60; i++) {
      const tasks: PlanTaskSpec[] = [];
      for (let j = 0; j < 6; j++) {
        const after = tasks.filter(() => rand(3) === 0).map(t => t.id);
        tasks.push(make(String(j), rand(8) + 1, after, { status: i >= 30 && rand(3) === 0 ? "done" : "todo", overlaps: Object.fromEntries(after.map(id => [id, rand(7)])) }));
      }
      const source = plan(tasks);
      for (let n = 1; n <= 4; n++) {
        const brute: string[] = [];
        for (const t of tasks) {
          if (t.status !== "todo") continue;
          for (let k = t.days - 1; k >= 1; k--) {
            const revised = plan(tasks.map(x => x === t ? { ...x, days: k } : x));
            if (source.tasks.some(x => x.status !== "todo" && revised.byId.get(x.id)?.start !== x.start)) continue;
            if (source.releaseDay - revised.releaseDay === n) { brute.push(t.id + ":" + k); break; }
          }
        }
        const choices = earlierOptions(source, n);
        for (const choice of choices) expect(previewCut(source, choice)?.releaseDay).toBe(source.releaseDay - n);
        expect(choices.map(o => o.id + ":" + o.to).sort()).toEqual(brute.sort());
      }
    }
  });
});
