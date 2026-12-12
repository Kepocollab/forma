import { describe, expect, it } from "vitest";
import { readPlanFromCode } from "./planCode";
import { launchTrial } from "./launchTrial";
import { isManualProject } from "./manualProject";
import { schedulePlan } from "./planSchedule";
import { parseFormaProgram } from "@/engine/openuiParser";

describe("first-use launch project", () => {
  it.each(["fr", "en"] as const)("promotes the actual OpenUI edits to a local, editable project in %s", lang => {
    const original = launchTrial(lang);
    const parsed = parseFormaProgram(original.code).meta;
    expect(parsed.errors).toEqual([]);
    expect(parsed.unresolved).toEqual([]);
    expect(parsed.orphaned).toEqual([]);
    expect(isManualProject(original.code)).toBe(true);
    expect(original.initialState.$view).toBe("blocks");
    const plan = readPlanFromCode(original.code, { ...original.initialState, $dPrototype: 7 });
    expect(plan?.baseline).toBe("2027-05-25");
    if (!plan) throw new Error("Project expected");
    const result = schedulePlan(plan.start, plan.tasks);
    expect(result.ok && result.schedule.release).toBe("2027-05-27");
    expect(original.initialState.$dPrototype).toBe(5);
    expect(launchTrial(lang).initialState.$dPrototype).toBe(5);
  });
});
