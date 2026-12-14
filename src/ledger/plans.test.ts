import { describe, expect, it } from "vitest";
import { addPlan, movePlan, readPlans, removePlan, writePlans } from "./plans";
import type { LedgerPlan } from "./safeTypes";

const raw = (id: string, label: string, cents: number, month: string) => JSON.stringify({ id, label, cents, month });
const many = Array.from({ length: 25 }, (_, i) => raw(`p-${i + 1}`, `Plan ${i + 1}`, 1000, "2026-12"));

describe("planned purchases", () => {
  it("drops malformed, negative, oversized and duplicate entries while keeping valid plans", () => {
    const plans = readPlans([
      raw("p-1", "Sneakers", 12000, "2026-12"),
      "not json",
      42,
      raw("p-2", "Concert", -6500, "2026-12"),
      raw("p-3", "Gift", 100_000_000_001, "2026-12"),
      raw("bad id!", "Train", 1000, "2026-12"),
      raw("p-4", "Train", 1000, "2026-13"),
      raw("p-5", "   ", 1000, "2027-01"),
      raw("p-6", "Sofa", 1000.5, "2027-01"),
      raw("p-1", "Duplicate", 1000, "2027-01"),
      raw("p-7", "Rent", 90000, "2027-02"),
    ]);
    expect(plans.map((plan) => [plan.id, plan.label, plan.month])).toEqual([
      ["p-1", "Sneakers", "2026-12"],
      ["p-7", "Rent", "2027-02"],
    ]);
    expect(readPlans(undefined)).toEqual([]);
    expect(readPlans("nope")).toEqual([]);
  });

  it("caps the list at 20 plans and rejects labels longer than 60 characters", () => {
    expect(readPlans(many)).toHaveLength(20);
    expect(readPlans([raw("p-1", "x".repeat(61), 1000, "2026-12")])).toEqual([]);
    expect(readPlans([raw("p-1", "Gift", 1000, "2026-12")])).toHaveLength(1);
  });

  it("serializes only the four persisted fields and normalizes the label spacing", () => {
    const extra = { id: "p-1", label: "  Gift\nbag ", cents: 4000, month: "2026-12", private: "x" };
    const list: LedgerPlan[] = [extra];
    const written = writePlans(list);
    expect(JSON.parse(written[0]!)).toEqual({ id: "p-1", label: "Gift bag", cents: 4000, month: "2026-12" });
    expect(written[0]).not.toContain("private");
    expect(writePlans(many.map((item) => JSON.parse(item) as LedgerPlan))).toHaveLength(20);
  });

  it("adds plans with stable ids and leaves the list unchanged on invalid input", () => {
    const first = addPlan([], "Sneakers", 12000, "2026-12");
    expect(readPlans(first)).toMatchObject([{ id: "p-1", label: "Sneakers", cents: 12000, month: "2026-12" }]);
    const second = addPlan(first, "Concert", 6500, "2026-12");
    expect(readPlans(second).map((plan) => plan.id)).toEqual(["p-1", "p-2"]);
    expect(addPlan(second, "", 1000, "2026-12")).toEqual(second);
    expect(addPlan(second, "Gift", -1, "2026-12")).toEqual(second);
    expect(addPlan(second, "Gift", 1000, "2026-1")).toEqual(second);
    expect(addPlan(second, "Gift".repeat(20), 1000, "2026-12")).toEqual(second);
    const full = writePlans(Array.from({ length: 20 }, (_, i) => ({ id: `p-${i + 1}`, label: "Plan", cents: 100, month: "2026-12" })));
    expect(addPlan(full, "Gift", 1000, "2026-12")).toEqual(full);
  });

  it("skips ids already taken so a reloaded plan never collides", () => {
    const taken = [raw("p-2", "Gift", 1000, "2026-12")];
    expect(readPlans(addPlan(taken, "Sneakers", 1000, "2026-12")).map((plan) => plan.id)).toEqual(["p-2", "p-3"]);
  });

  it("moves a plan across the year boundary without reordering or touching other plans", () => {
    const plans = addPlan(addPlan([], "Sneakers", 12000, "2026-12"), "Train", 9000, "2026-12");
    expect(readPlans(movePlan(plans, "p-1", "2027-01")).map((plan) => [plan.id, plan.month])).toEqual([
      ["p-1", "2027-01"],
      ["p-2", "2026-12"],
    ]);
    expect(movePlan(plans, "p-1", "2027-13")).toEqual(plans);
    expect(movePlan(plans, "missing", "2027-01")).toEqual(plans);
  });

  it("removes a plan by id and ignores unknown ids", () => {
    const plans = addPlan(addPlan([], "Sneakers", 12000, "2026-12"), "Train", 9000, "2027-01");
    expect(readPlans(removePlan(plans, "p-1")).map((plan) => plan.id)).toEqual(["p-2"]);
    expect(removePlan(plans, "nope")).toEqual(plans);
    expect(removePlan("junk", "p-1")).toEqual([]);
  });
});
