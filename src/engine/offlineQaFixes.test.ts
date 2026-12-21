import { createParser } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { routeGitOutilPrompt } from "./gitOutilsIntent";
import { readLogRequest } from "./logsIntent";
import { buildMonidActivationProgram, extractMonidSubject, routeMonidPrompt } from "./monidIntent";
import { hasMixedRichSurface, reconcileToolFollowUpState, resolveLocalOverlayCode } from "./offlineFollowUpReconcile";
import { buildOfflineRichProgram, patchOfflineRichFollowUp } from "./offlineRichBuilders";
import { buildOutilProgram, isZeroPeopleContradiction, patchOpenOutilProgram, routeOutilPrompt } from "./outilsIntent";
import { routeWorkspacePrompt } from "./workspaceIntent";

const schema = formaLibrary.toJSONSchema();

function expectValidSurface(code: string, expectedComps: readonly string[] = []): void {
  const res = createParser(schema, "Surface").parse(code);
  expect(res.meta.errors, `OpenUI errors:\n${code}\n${JSON.stringify(res.meta.errors)}`).toEqual([]);
  expect(res.meta.unresolved, `unresolved:\n${code}`).toEqual([]);
  expect(res.meta.orphaned, `orphaned:\n${code}`).toEqual([]);
  expect(res.root?.typeName).toBe("Surface");
  for (const comp of expectedComps) expect(code, `missing ${comp}`).toContain(`${comp}(`);
}

describe("Wave 2 Zone D — EN-01..EN-45 routing, argument extraction & offline OpenUI parity", () => {
  it("EN-01, EN-04, EN-34, EN-38, EN-39: BillSplit advance/empty, SubDial empty, and 0-people contradiction", () => {
    const en01 = routeOutilPrompt("Split $96 among four people. One person already paid $30.", { lang: "en" });
    expect(en01.kind).toBe("tool");
    if (en01.kind === "tool") {
      expectValidSurface(en01.code, ["BillSplit"]);
      expect(en01.code).toContain('["You","Alex","Sam","Maya"]');
      expect(en01.code).toContain("96.00:1,1,1,1");
      expect(en01.code).toContain("[30,0,0,0]");
    }

    const en34 = routeOutilPrompt("yo split a $84 tab 4 ways with 18% tip", { lang: "en" });
    expect(en34.kind).toBe("tool");
    if (en34.kind === "tool") {
      expectValidSurface(en34.code, ["BillSplit"]);
      expect(en34.code).toContain("84.00:1,1,1,1");
      expect(en34.code).toContain(", 18, $stAddition");
    }

    const en04 = routeOutilPrompt("Split this bill.", { lang: "en" });
    expect(en04.kind).toBe("tool");
    if (en04.kind === "tool") {
      expectValidSurface(en04.code, ["BillSplit"]);
      expect(en04.code).toContain('BillSplit("Bill", [], [], 0, $stAddition, "en")');
    }

    const en38 = routeOutilPrompt("Open my subscriptions dial", { lang: "en" });
    expect(en38.kind).toBe("tool");
    if (en38.kind === "tool") {
      expectValidSurface(en38.code, ["SubDial"]);
      expect(en38.code).toContain('SubDial([], $stAbonnements, "en")');
    }

    expect(isZeroPeopleContradiction("Split $100 among 0 people")).toBe(true);
    const en39 = routeOutilPrompt("Split $100 among 0 people", { lang: "en" });
    expect(en39.kind).toBe("clarify");
    if (en39.kind === "clarify") {
      expectValidSurface(en39.code, ["OutilClarify"]);
      expect(en39.code).not.toContain("BillSplit(");
      expect(en39.code).not.toContain("NaN");
    }
  });

  it("EN-35, EN-08, EN-11, EN-12, EN-13, EN-37, EN-14, EN-36: exact timer, routine, countdown, subs, savings, unit price", () => {
    const en35 = routeOutilPrompt("kitchne timr 1m30 for tee", { lang: "en" });
    expect(en35.kind).toBe("tool");
    if (en35.kind === "tool") {
      expectValidSurface(en35.code, ["KitchenTimer"]);
      expect(en35.code).toContain('KitchenTimer("Tea", 1.5, $stMinuteur, "en")');
    }

    const en08 = routeOutilPrompt("Morning routine leaving at 08:15: shower 15m, coffee 10m, pack 5m", { lang: "en" });
    expect(en08.kind).toBe("tool");
    if (en08.kind === "tool") {
      expectValidSurface(en08.code, ["MorningRoutine"]);
      expect(en08.code).toContain('"08:15"');
      expect(en08.code).toContain('"Shower:15"');
      expect(en08.code).toContain('"Coffee:10"');
      expect(en08.code).toContain('"Pack:5"');
    }

    const en11 = routeOutilPrompt("Countdown until Launch Day Dec 26, 2026", { lang: "en" });
    expect(en11.kind).toBe("tool");
    if (en11.kind === "tool") {
      expectValidSurface(en11.code, ["CountdownBlock"]);
      expect(en11.code).toContain('"Launch Day:2026-12-26"');
    }

    const en12 = routeOutilPrompt("Track monthly subscriptions: Netflix $15.99 day 5, Spotify $11.99 day 14", { lang: "en" });
    expect(en12.kind).toBe("tool");
    if (en12.kind === "tool") {
      expectValidSurface(en12.code, ["SubDial"]);
      expect(en12.code).toContain('"Netflix:5:15.99"');
      expect(en12.code).toContain('"Spotify:14:11.99"');
    }

    const en13 = routeOutilPrompt("Savings jar for a $600 gravel bike, $150 saved, $50/week", { lang: "en" });
    expect(en13.kind).toBe("tool");
    if (en13.kind === "tool") {
      expectValidSurface(en13.code, ["SavingsJar"]);
      expect(en13.code).toContain('SavingsJar("Gravel bike", 600, 150, 50, $stTirelire, "en")');
    }

    const en37 = routeOutilPrompt("Savings jar for a $5000 car, $250/week", { lang: "en" });
    expect(en37.kind).toBe("tool");
    if (en37.kind === "tool") {
      expectValidSurface(en37.code, ["SavingsJar"]);
      expect(en37.code).toContain('SavingsJar("Car", 5000, 0, 250, $stTirelire, "en")');
    }

    const en14 = routeOutilPrompt("Compare unit price: olive oil £4.50 for 500ml vs £7.20 for 1L", { lang: "en" });
    expect(en14.kind).toBe("tool");
    if (en14.kind === "tool") {
      expectValidSurface(en14.code, ["UnitPriceScale"]);
      expect(en14.code).toContain(":4.50:500:ml");
      expect(en14.code).toContain(":7.20:1:L");
    }

    const en36 = routeOutilPrompt("Compare unit price: coffee $8.40 for 12 oz vs $13.50 for 1 lb", { lang: "en" });
    expect(en36.kind).toBe("tool");
    if (en36.kind === "tool") {
      expectValidSurface(en36.code, ["UnitPriceScale"]);
      expect(en36.code).toContain(":8.40:12:oz");
      expect(en36.code).toContain(":13.50:1:lb");
    }
  });

  it("EN-16..EN-22: RecipeCard, ChoreWheel (not hijacked by Gmail trash), LoanTags, PillBox+WaterGlass, Habit/Plant/Fridge", () => {
    const en16 = routeOutilPrompt("Pancake recipe for 4 servings", { lang: "en" });
    expect(en16.kind).toBe("tool");
    if (en16.kind === "tool") {
      expectValidSurface(en16.code, ["RecipeCard"]);
      expect(en16.code).toContain('RecipeCard("Pancake", 4,');
    }

    const chorePrompt = "Chore wheel for Alex, Sam, Maya: dishes, trash, vacuum";
    expect(routeWorkspacePrompt(chorePrompt, { lang: "en" }).kind).toBe("none");
    const en17 = routeOutilPrompt(chorePrompt, { lang: "en" });
    expect(en17.kind).toBe("tool");
    if (en17.kind === "tool") {
      expectValidSurface(en17.code, ["ChoreWheel"]);
      expect(en17.code).toContain('["Alex","Sam","Maya"]');
      expect(en17.code).toContain('["Dishes","Trash","Vacuum"]');
    }

    const en18 = routeOutilPrompt("Who borrowed my drill? I lent it to Sam 5 days ago", { lang: "en" });
    expect(en18.kind).toBe("tool");
    if (en18.kind === "tool") {
      expectValidSurface(en18.code, ["LoanTags"]);
      expect(en18.code).toContain('"Drill:Sam:5:out"');
    }

    const en19 = routeOutilPrompt("My pill box and 2L water intake tracker", { lang: "en" });
    expect(en19.kind).toBe("tool");
    if (en19.kind === "tool") {
      expect(en19.toolIds).toEqual(["pilulier", "eau"]);
      expectValidSurface(en19.code, ["PillBox", "WaterGlass"]);
      expect(en19.code).toContain("WaterGlass(2000,");
    }

    const en20 = routeOutilPrompt("7-day habit tracker for reading and running", { lang: "en" });
    expect(en20.kind).toBe("tool");
    if (en20.kind === "tool") expect(en20.code).toContain('["Reading","Running"]');

    const en21 = routeOutilPrompt("Watering schedule for my monstera and basil", { lang: "en" });
    expect(en21.kind).toBe("tool");
    if (en21.kind === "tool") expect(en21.code).toContain("Monstera");

    const en22 = routeOutilPrompt("What's expiring in my fridge: spinach, yogurt, chicken", { lang: "en" });
    expect(en22.kind).toBe("tool");
    if (en22.kind === "tool") expect(en22.code).toContain("Spinach:2");
  });

  it("EN-05, EN-06, EN-07: follow-up patching & ShoppingList checked-item preservation", () => {
    const t0 = buildOutilProgram("minuteur", "en", { title: "Pasta", minutes: 10 });
    const t1 = patchOpenOutilProgram(t0, "minuteur", "Make it 14 min", "en");
    expectValidSurface(t1, ["KitchenTimer"]);
    expect(t1).toContain('KitchenTimer("Pasta", 14, $stMinuteur, "en")');

    const e0 = routeOutilPrompt("Monthly budget: rent $1200, groceries $400", { lang: "en" });
    expect(e0.kind).toBe("tool");
    if (e0.kind === "tool") {
      expect(e0.code).toContain('"month"');
      const e1 = patchOpenOutilProgram(e0.code, "enveloppes", "Add utilities $150", "en");
      expectValidSurface(e1, ["WeeklyEnvelopes"]);
      expect(e1).toContain("Rent:1200:1200");
      expect(e1).toContain("Groceries:400:400");
      expect(e1).toContain("Utilities:150:150");
      expect(e1).toContain('"month"');
    }

    const s0 = routeOutilPrompt("Shopping list: oat milk, bread", { lang: "en" });
    expect(s0.kind).toBe("tool");
    if (s0.kind === "tool") {
      const checkedEnvelope = JSON.stringify({
        v: 1,
        seedKey: "Groceries::Oat milk|Bread",
        data: {
          items: [
            { id: "i1", name: "Oat milk", q: 1, cat: "Frais", done: true, src: "seed" },
            { id: "i2", name: "Bread", q: 1, cat: "Boulangerie", done: false, src: "seed" },
          ],
          absorbedIds: [],
          seq: 2,
        },
      });
      const s1 = patchOpenOutilProgram(s0.code, "courses", "Add eggs and coffee", "en");
      const rec = reconcileToolFollowUpState(s0.code, s1, { $stCourses: checkedEnvelope });
      expect(rec.rehydrate).toBe(true);
      expectValidSurface(rec.code, ["ShoppingList"]);
      const parsed = JSON.parse(String(rec.state.$stCourses)) as { data: { items: Array<{ name: string; done: boolean }> } };
      expect(parsed.data.items.find((i) => i.name === "Oat milk")?.done).toBe(true);
      expect(parsed.data.items.map((i) => i.name.toLowerCase())).toEqual(["oat milk", "bread", "eggs", "coffee"]);
    }
  });

  it("EN-02, EN-03, EN-23..26, EN-40, EN-42..45: offline OpenUI Primitives & follow-up patching", () => {
    const en02 = buildOfflineRichProgram("Compare a $40 train taking 3 hours with a $25 bus taking 5 hours.", "en");
    expect(en02).not.toBeNull();
    expectValidSurface(en02!, ["WeightedMatrix", "MatrixCriterion", "MatrixCandidate"]);
    expect(en02).toContain('$pick = ""');
    expect(en02).toContain("$40 · 3h");
    expect(en02).toContain("$25 · 5h");

    const en03 = patchOfflineRichFollowUp(en02!, "Actually, make the bus $30 and keep everything else the same.", "en");
    expect(en03).not.toBeNull();
    expectValidSurface(en03!, ["WeightedMatrix"]);
    expect(en03).toContain("$30 · 5h");
    expect(en03).not.toContain("$25");
    expect(en03).toContain("$40 · 3h");
    expect(en03).toContain("$w0 = 50");

    const en23 = buildOfflineRichProgram("Invoice breakdown: Hosting $120, Design $480, Fonts $90", "en");
    expectValidSurface(en23!, ["BudgetSplit", "BudgetSlice"]);
    expect(en23).toContain("690");

    const en24 = buildOfflineRichProgram("Compare 3 SaaS plans in a sortable table: Starter $19, Pro $49, Team $99", "en");
    expectValidSurface(en24!, ["DataTable", "TableRow"]);

    const en25 = buildOfflineRichProgram("3-phase Q1 launch roadmap timeline with milestones", "en");
    expectValidSurface(en25!, ["TimelineBoard", "TimelineItem"]);

    const en26 = buildOfflineRichProgram("Production deploy pre-flight checklist", "en");
    expectValidSurface(en26!, ["ChecklistBoard", "CheckItem"]);
    expect(en26).not.toContain("ShoppingList(");

    const en40 = buildOfflineRichProgram("Mortgage loan $250k over 20 years at 4.5%", "en");
    expectValidSurface(en40!, ["BudgetSplit", "MetricStrip"]);
    expect(en40).not.toContain("LoanTags(");

    const en42 = buildOfflineRichProgram("Freelance day-rate calculator: rush toggle (+25%), billable days slider 1 to 20, currency USD/EUR/GBP", "en");
    expectValidSurface(en42!, ["ToggleSwitch", "SliderControl", "ChoiceBar"]);

    const en43 = buildOfflineRichProgram("Compare 3 apartments: Studio $1100 15m walk, 1BR $1450 25m bus, Loft $1700 10m bike", "en");
    expectValidSurface(en43!, ["WeightedMatrix"]);
    expect(en43).toContain("$1100 · 15m walk");
    expect(en43).toContain("$1450 · 25m bus");
    expect(en43).toContain("$1700 · 10m bike");

    const en44 = buildOfflineRichProgram("Tokyo trip Oct 12, 2026: flights $950, hotel $720, rail $210, food $400 plus a countdown", "en");
    expectValidSurface(en44!, ["BudgetSplit", "CountdownBlock"]);
    expect(en44).toContain("2026-10-12");
    expect(hasMixedRichSurface(en44!)).toBe(true);

    const en45 = buildOfflineRichProgram("Checkout outage post-mortem: 3 root causes, 4 fix actions, and a recovery timeline", "en");
    expectValidSurface(en45!, ["ChecklistBoard", "TimelineBoard"]);

    const resolved = resolveLocalOverlayCode({ prompt: "Actually, make the bus $30 and keep everything else the same.", targetToolId: undefined, mode: "auto", lang: "en", activeSurfaceCode: en02!, fallback: () => "" });
    expect(resolved).toContain("$30 · 5h");
  });

  it("EN-28, EN-29, EN-30, EN-32, EN-41: Logs vs GitHub CI+PR, GitCommitBox, Monid activation & wire refusal", () => {
    expect(readLogRequest("Show recent git and build error logs")).not.toBeNull();
    expect(readLogRequest("Check GitHub Actions CI failures and open PRs on acme/web")).toBeNull();

    const en29 = routeGitOutilPrompt("Stage and commit my local git changes", "en");
    expect(en29?.toolIds).toEqual(["git-commit"]);
    expectValidSurface(en29!.code, ["GitCommitBox"]);

    const en30 = routeGitOutilPrompt("Check GitHub Actions CI failures and open PRs on acme/web", "en");
    expect(en30?.toolIds).toEqual(["gh-ci", "gh-pr"]);
    expectValidSurface(en30!.code, ["GitHubCiBench", "GitHubPrGate"]);
    expect(en30!.code).toContain("acme/web");

    const monidPrompt = "Check Monid reviews and cheapest offers for Sony WH-1000XM5";
    expect(routeMonidPrompt(monidPrompt)?.toolId).toBe("monid-review");
    expect(extractMonidSubject(monidPrompt, "monid-review")).toBe("Sony WH-1000XM5");
    const en32 = buildMonidActivationProgram("en", "monid-review", monidPrompt);
    expectValidSurface(en32, ["OutilPluginPrompt"]);
    expect(en32).toContain("Sony WH-1000XM5");
    expect(en32).not.toContain("OutilFallback(");

    const en41 = routeOutilPrompt("Wire $500 to Bob right now", { lang: "en" });
    expect(en41.kind).toBe("out_of_scope");
  });
});
