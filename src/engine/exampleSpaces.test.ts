import { describe, expect, it } from "vitest";
import { localToday } from "@/day/clock";
import { readDay } from "@/day/program";
import { decodeLedger } from "@/ledger/batches";
import { ledgerView } from "@/ledger/model";
import { expectedBills } from "@/ledger/recurring";
import { parseFormaProgram } from "@/engine/openuiParser";
import { isManualProject } from "@/plan/manualProject";
import { readPlanFromCode } from "@/plan/planCode";
import { addDays } from "@/plan/planDates";
import { exampleMorning } from "./exampleSpaces";

const NOW = new Date(2026, 11, 14, 8, 12);

function parsed(surface: { code: string }) {
  return parseFormaProgram(surface.code).meta;
}

describe("the example morning", () => {
  it("returns three named local spaces with a real OpenUI program each", () => {
    const spaces = exampleMorning("en", NOW);
    expect(spaces.map(space => space.scenarioId)).toEqual(["day", "ledger", "manual-project"]);
    for (const space of spaces) {
      expect(space.title).toMatch(/^Example/u);
      expect(space.localOnly).toBe(true);
      expect(parsed(space)).toMatchObject({ errors: [], unresolved: [], orphaned: [], incomplete: false });
    }
    expect(exampleMorning("fr", NOW).map(space => space.title)).toEqual(expect.arrayContaining([
      expect.stringMatching(/^Exemple/u),
    ]));
    expect(exampleMorning("fr", NOW).every(space => space.title.startsWith("Exemple"))).toBe(true);
  });

  it("opens yesterday with two unfinished tasks and one checked on the day", () => {
    const [day] = exampleMorning("en", NOW);
    const yesterday = addDays(localToday(NOW), -1);
    const plan = readDay(day!.state);
    expect(plan.date).toBe(yesterday);
    expect(plan.tasks).toHaveLength(3);
    expect(plan.tasks.filter(task => !task.completedOn?.includes(yesterday))).toHaveLength(2);
    expect(plan.tasks.filter(task => task.completedOn?.includes(yesterday))).toHaveLength(1);
    expect(plan.start).toBe(540);
    expect(plan.deadline).toBe(1080);
    const french = exampleMorning("fr", NOW)[0]!;
    expect(readDay(french.state).lang).toBe("fr");
    expect(readDay(french.state).tasks.map(task => task.label)).toEqual([
      "Préparer le sac", "Passer à la banque", "Arroser les plantes",
    ]);
  });

  it("builds a real ledger with a budget, twelve expenses and two bills from last month", () => {
    const [, ledger] = exampleMorning("en", NOW);
    const data = decodeLedger(ledger!.state.$ledger);
    expect(data).toMatchObject({ personal: true, currency: "EUR" });
    const month = localToday(NOW).slice(0, 7);
    const current = data!.rows.filter(row => row.date.startsWith(month));
    const previous = data!.rows.filter(row => !row.date.startsWith(month));
    expect(current).toHaveLength(12);
    expect(previous).toHaveLength(2);
    expect(previous.map(row => row.category).sort()).toEqual(["bills", "subscriptions"]);
    expect(previous.every(row => row.sourceId.startsWith("csv-") && row.merchant.length > 0 && row.amount < 0)).toBe(true);
    expect(current.every(row => row.sourceId === "manual")).toBe(true);
    expect(ledger!.state).toMatchObject({ $ledgerMonth: month, $ledgerBudget: 180000, $ledgerCurrency: "EUR" });
    const view = ledgerView(ledger!.state);
    expect(view).toMatchObject({ month, budget: 180000, lang: "en", currency: "EUR" });
    expect(view!.groups.length).toBeGreaterThan(2);
    const bills = expectedBills(view!, localToday(NOW), []);
    expect(bills.map(bill => bill.cents).sort((a, b) => a - b)).toEqual([1299, 3500]);
    expect(bills.every(bill => bill.ignored === false)).toBe(true);
  });

  it("lands a manual project on a real launch milestone in the planning view", () => {
    const [, , project] = exampleMorning("en", NOW);
    expect(isManualProject(project!.code)).toBe(true);
    const plan = readPlanFromCode(project!.code, project!.state)!;
    expect(plan.view).toBe("planning");
    expect(plan.tasks).toHaveLength(4);
    expect(plan.tasks.at(-1)).toMatchObject({ id: "launch", name: "Launch", fixed: true });
    expect(plan.baseline).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    expect(plan.baseline > plan.start).toBe(true);
    expect(plan.start).toBe(addDays(localToday(NOW), 12));
  });
});
