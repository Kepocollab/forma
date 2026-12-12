import { describe, expect, it } from "vitest";
import { proposedTask, toggleDayCheck } from "./taskInput";

describe("Direct daily task entry", () => {
  it("uses the typed duration over the suggested one and preserves the actual task name", () => {
    expect(proposedTask({ label: "Course 45 min", minutes: 30 })).toEqual({ label: "Course", minutes: 45 });
    expect(proposedTask({ label: "Review 1h15", minutes: 30 })).toEqual({ label: "Review", minutes: 75 });
    expect(proposedTask({ label: "Plan 2027", minutes: 30 })).toEqual({ label: "Plan 2027", minutes: 30 });
    expect(proposedTask({ label: "Scan 0 min", minutes: 30 })).toEqual({ label: "Scan", minutes: null });
    expect(proposedTask({ label: "  ", minutes: 30 })).toEqual({ label: "", minutes: 30 });
  });
  it("preserves checks from another day when checking and unchecking a task", () => {
    const task = { label: "Call", minutes: 10, completedOn: ["2026-12-12"] };
    const next = toggleDayCheck(task, "2026-12-13");
    expect(next.completedOn).toEqual(["2026-12-12", "2026-12-13"]);
    expect(toggleDayCheck(next, "2026-12-13")).toEqual(task);
    expect(toggleDayCheck(task, "")).toEqual(task);
    expect(task.completedOn).toEqual(["2026-12-12"]);
  });
});
