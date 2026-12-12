import { describe, expect, it } from "vitest";
import { planWindow } from "./compositionFunctions";
import { projectionExample } from "./promptExamples";
import { validateOpenUiProgram } from "@/engine/liveRepair";

describe("task-first program bindings", () => {
  it("recalculates the same phase when the horizon changes from eight weeks to four", () => {
    expect(planWindow(8, "week", 4)).toBe("Weeks 7–8");
    expect(planWindow(4, "week", 4)).toBe("Week 4");
    expect(planWindow(4, "week", 1)).toBe("Week 1");
  });
  it("shows a live projection without a fixed result or an inert risk input", () => {
    expect(projectionExample).toContain("@CompoundSeries($monthlySave, 0, months)");
    expect(projectionExample).toContain("@CompoundTotal($monthlySave, 0, months)");
    expect(projectionExample).not.toContain("53100");
    expect(validateOpenUiProgram(projectionExample).errors).toEqual([]);
  });
});
