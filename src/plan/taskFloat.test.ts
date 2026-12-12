import { describe, expect, it } from "vitest";
import { schedulePlan } from "./planSchedule";
import { taskFloat } from "./taskFloat";
import type { PlanTaskSpec } from "./planTypes";

const task = (id: string, days: number, after: string[] = [], extra?: Partial<PlanTaskSpec>): PlanTaskSpec =>
  ({ id, name: id, days, after, status: "todo", fixed: false, icon: "scan", ...extra });
function run(tasks: PlanTaskSpec[]) {
  const result = schedulePlan("2027-05-15", tasks);
  if (!result.ok) throw new Error("Invalid fixture");
  return result.schedule;
}

describe("extra days without delaying final delivery", () => {
  it("uses the tightest successor path, regardless of the ordering of ties", () => {
    const s = run([task("frame", 2), task("build", 5, ["frame"]), task("test", 3, ["build"]),
      task("film", 6, ["frame"]), task("launch", 1, ["film", "test"], { fixed: true })]);
    expect(s.release).toBe("2027-05-25");
    expect(taskFloat(s, "film")).toBe(2);
    expect(taskFloat(s, "frame")).toBe(0);
    expect(taskFloat(s, "build")).toBe(0);
    expect(taskFloat(s, "launch")).toBeNull();
    expect(taskFloat(s, "missing")).toBeNull();
    const tied = run([task("other", 11), ...s.tasks]);
    expect(taskFloat(tied, "other")).toBe(0);
    expect(taskFloat(tied, "test")).toBe(0);
  });

  it("keeps calendar slack independent of a single control’s input cap", () => {
    const s = run([task("short", 1), task("a", 365), task("b", 365, ["a"])]);
    expect(taskFloat(s, "short")).toBe(729);
  });

  it("accounts for overlap clipped by BOTH ends, even when increasing a duration brings release forward", () => {
    const chain = (n: number) => run([task("a", 10), task("b", n, ["a"], { overlaps: { a: 10 } }),
      task("c", 4, ["b"], { overlaps: { b: 4 } })]);
    expect([2, 3, 12, 13].map(n => chain(n).releaseDay)).toEqual([12, 11, 12, 13]);
    expect(taskFloat(chain(2), "b")).toBe(10);
  });

  it("agrees with the scheduler for every task across deterministic branching graphs", () => {
    let seed = 937;
    const random = (limit: number) => (seed = (seed * 16807) % 2147483647) % limit;
    for (let n = 0; n < 36; n++) {
      const tasks: PlanTaskSpec[] = [];
      for (let i = 0; i < 8; i++) {
        const after = tasks.filter(() => random(3) === 0).map(t => t.id);
        const overlaps = Object.fromEntries(after.map(id => [id, random(7)]));
        tasks.push(task(String(i), random(9) + 1, after, { overlaps }));
      }
      const s = run(tasks);
      for (const original of tasks) {
        const slack = taskFloat(s, original.id);
        expect(slack).not.toBeNull();
        const releaseAt = (extra: number) => run(tasks.map(t => t === original ? { ...t, days: t.days + extra } : t)).releaseDay;
        expect(releaseAt(slack!)).toBeLessThanOrEqual(s.releaseDay);
        expect(releaseAt(slack! + 1)).toBeGreaterThan(s.releaseDay);
      }
    }
  });
});
