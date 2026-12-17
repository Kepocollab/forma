import { afterEach, describe, expect, it, vi } from "vitest";
import { localToday } from "@/day/clock";
import { dayProgress, readDay } from "@/day/program";
import { scheduleDay } from "@/day/schedule";
import { decodeLedger } from "@/ledger/batches";
import { ledgerView } from "@/ledger/model";
import { expectedBills } from "@/ledger/recurring";
import { todayDigest } from "@/engine/todayDigest";
import { parseFormaProgram } from "@/engine/openuiParser";
import { isManualProject } from "@/plan/manualProject";
import { readPlanFromCode } from "@/plan/planCode";
import { addDays } from "@/plan/planDates";
import {
  SAMPLE_DISMISSED_KEY, SAMPLE_ID_PREFIX, SAMPLE_IDS, SAMPLE_YESTERDAY_ID, exampleMorning,
  isHiddenSampleHelperId, isSampleDismissed, isSampleWorkspaceId, markSampleDismissed, onlyHiddenSamplesRemain,
} from "./exampleSpaces";

const NOW = new Date(2026, 11, 14, 8, 12);

function parsed(surface: { code: string }) {
  return parseFormaProgram(surface.code).meta;
}

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => { data.delete(key); },
    setItem: (key, value) => { data.set(key, value); },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("the example morning", () => {
  it("returns four named local spaces with a real OpenUI program and stable ids", () => {
    const spaces = exampleMorning("en", NOW);
    expect(spaces.map(space => space.scenarioId)).toEqual(["day", "day", "ledger", "manual-project"]);
    expect(spaces.map(space => space.id)).toEqual([
      "forma-sample-today", "forma-sample-yesterday", "forma-sample-ledger", "forma-sample-project",
    ]);
    expect(spaces.map(space => space.title)).toEqual([
      "Today", "Yesterday", "Monthly spending", "Product launch",
    ]);
    expect(new Set(spaces.map(space => space.id)).size).toBe(4);
    for (const space of spaces) {
      expect(space.localOnly).toBe(true);
      expect(space.id.startsWith(SAMPLE_ID_PREFIX)).toBe(true);
      expect(parsed(space)).toMatchObject({ errors: [], unresolved: [], orphaned: [], incomplete: false });
    }
    expect(exampleMorning("fr", NOW).map(space => space.title)).toEqual([
      "Ma journée", "Hier", "Dépenses du mois", "Lancement produit",
    ]);
  });

  it("marks sample ids and hides only the yesterday helper", () => {
    expect(SAMPLE_YESTERDAY_ID).toBe(SAMPLE_IDS.yesterday);
    expect(isSampleWorkspaceId(SAMPLE_IDS.today)).toBe(true);
    expect(isSampleWorkspaceId("ws-custom-person")).toBe(false);
    expect(isHiddenSampleHelperId(SAMPLE_IDS.yesterday)).toBe(true);
    expect(isHiddenSampleHelperId(SAMPLE_IDS.today)).toBe(false);
    expect(isHiddenSampleHelperId("forma-sample-other")).toBe(false);
  });

  it("retires an orphaned helper once no visible sample card is left", () => {
    expect(onlyHiddenSamplesRemain([{ id: SAMPLE_IDS.yesterday }])).toBe(true);
    expect(onlyHiddenSamplesRemain([{ id: SAMPLE_IDS.yesterday }, { id: SAMPLE_IDS.today }])).toBe(false);
    expect(onlyHiddenSamplesRemain([{ id: "ws-custom-person" }])).toBe(false);
    expect(onlyHiddenSamplesRemain([])).toBe(false);
  });

  it("remembers a dismissed sample without ever throwing on blocked storage", () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    expect(isSampleDismissed()).toBe(false);
    markSampleDismissed(true);
    expect(storage.getItem(SAMPLE_DISMISSED_KEY)).toBe("1");
    expect(isSampleDismissed()).toBe(true);
    markSampleDismissed(false);
    expect(storage.getItem(SAMPLE_DISMISSED_KEY)).toBeNull();
    expect(isSampleDismissed()).toBe(false);
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); } });
    expect(isSampleDismissed()).toBe(false);
    expect(() => markSampleDismissed(true)).not.toThrow();
  });

  it("opens yesterday with two unfinished tasks and one checked on the day", () => {
    const [, day] = exampleMorning("en", NOW);
    const yesterday = addDays(localToday(NOW), -1);
    const plan = readDay(day!.state);
    expect(plan.date).toBe(yesterday);
    expect(plan.tasks).toHaveLength(3);
    expect(plan.tasks.filter(task => !task.completedOn?.includes(yesterday))).toHaveLength(2);
    expect(plan.tasks.filter(task => task.completedOn?.includes(yesterday))).toHaveLength(1);
    expect(plan.tasks.reduce((sum, task) => sum + (task.minutes ?? 0), 0)).toBe(35);
    const french = exampleMorning("fr", NOW)[1]!;
    expect(readDay(french.state).lang).toBe("fr");
    expect(readDay(french.state).tasks.map(task => task.label)).toEqual([
      "Envoyer le devis final", "Confirmer la salle", "Arroser les plantes",
    ]);
  });

  it("plans today from a quarter of an hour ago to twenty minutes before the deadline", () => {
    const [today] = exampleMorning("en", NOW);
    const plan = readDay(today!.state);
    expect(plan.date).toBe(localToday(NOW));
    expect(plan.start).toBe(475);
    expect(plan.deadline).toBe(1080);
    expect(plan.tasks).toHaveLength(3);
    expect(plan.tasks.filter(task => task.completedOn?.includes(localToday(NOW)))).toHaveLength(1);
    expect(scheduleDay(plan)).toMatchObject({ ready: true, finish: 1060 });
    expect(dayProgress(plan).complete).toBe(false);
  });

  it("closes the day after 20:00 and keeps a real deadline", () => {
    const evening = new Date(2026, 11, 14, 21, 5);
    const plan = readDay(exampleMorning("en", evening)[0]!.state);
    expect(plan.start).toBe(1250);
    expect(plan.deadline).toBe(1435);
    expect(plan.tasks.every(task => task.completedOn?.includes("2026-12-14"))).toBe(true);
    expect(dayProgress(plan).complete).toBe(true);
  });

  it("gives the briefing a day clause for today and a carry loop from yesterday", () => {
    const spaces = exampleMorning("en", NOW).map((space, index) => ({
      ...space, patchCount: 0, updatedAt: index + 1,
    }));
    const digest = todayDigest({ workspaces: spaces, lang: "en", now: NOW });
    expect(digest.clauses[0]).toMatchObject({ kind: "day", workspaceId: SAMPLE_IDS.today, title: "Today", fact: "you can finish by 17:40" });
    expect(digest.loops[0]).toMatchObject({
      kind: "carry", workspaceId: SAMPLE_IDS.yesterday, text: "2 tasks left from yesterday · 25 min", minutes: 25,
    });
    expect(isHiddenSampleHelperId(digest.loops[0]!.workspaceId)).toBe(true);
  });

  it("builds a real ledger with a budget, twelve expenses and two bills from last month", () => {
    const [, , ledger] = exampleMorning("en", NOW);
    const data = decodeLedger(ledger!.state.$ledger);
    expect(data).toMatchObject({ personal: true, currency: "USD" });
    const month = localToday(NOW).slice(0, 7);
    const current = data!.rows.filter(row => row.date.startsWith(month));
    const previous = data!.rows.filter(row => !row.date.startsWith(month));
    expect(current).toHaveLength(12);
    expect(previous).toHaveLength(2);
    expect(previous.map(row => row.category).sort()).toEqual(["bills", "subscriptions"]);
    expect(previous.every(row => row.sourceId.startsWith("csv-") && row.merchant.length > 0 && row.amount < 0)).toBe(true);
    expect(current.every(row => row.sourceId === "manual")).toBe(true);
    expect(ledger!.state).toMatchObject({ $ledgerMonth: month, $ledgerBudget: 180000, $ledgerCurrency: "USD" });
    const view = ledgerView(ledger!.state);
    expect(view).toMatchObject({ month, budget: 180000, lang: "en", currency: "USD" });
    expect(view!.groups.length).toBeGreaterThan(2);
    const bills = expectedBills(view!, localToday(NOW), []);
    expect(bills.map(bill => bill.cents).sort((a, b) => a - b)).toEqual([1299, 3500]);
    expect(bills.every(bill => bill.ignored === false)).toBe(true);
    // The French morning keeps euros, so a sample never silently switches currency.
    const french = exampleMorning("fr", NOW)[2]!;
    expect(decodeLedger(french.state.$ledger)).toMatchObject({ currency: "EUR" });
    expect(ledgerView(french.state)).toMatchObject({ currency: "EUR" });
  });

  it("lands a manual project on a real launch milestone in the planning view", () => {
    const [, , , project] = exampleMorning("en", NOW);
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
