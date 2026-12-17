import { renderToStaticMarkup } from "react-dom/server";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import { merchantKeyForLabel, type Category } from "./classify";
import { expensePanel, PersonalLedger } from "./PersonalLedger";
import { panelKeyHandler } from "./ExpenseForm";
import { ledgerView } from "./model";
import { PaceChart, projectionPoints } from "./PaceChart";
import { PlanChips } from "./PlanChips";
import { addPlan, movePlan } from "./plans";
import { SafeEquation, ignoreBillRule, restoreBillRule } from "./SafeEquation";
import { SafeHero, heroParts } from "./SafeHero";
import { safeToSpend } from "./safeToSpend";

type Kind = "debit" | "refund" | "credit" | "unknown";
type Row = [string, number, Category, string, Kind?];
const TODAY = "2026-12-14";

function batch(rows: Row[], lang: "fr" | "en" = "en") {
  return JSON.stringify({
    sourceId: "csv-safe", lang, currency: "EUR",
    entries: rows.map(([date, amount, category, label, kind], row) => [
      row, date, amount, kind ?? (amount < 0 ? "debit" : "refund"), category, merchantKeyForLabel(label), "",
    ]),
  });
}

function state(rows: Row[], options: { month?: string; budget?: number; lang?: "fr" | "en" } = {}) {
  const lang = options.lang ?? "en";
  const manual = JSON.stringify({ sourceId: "manual", lang, currency: "", entries: [] });
  return {
    $ledger: [manual, batch(rows, lang)],
    $ledgerMonth: options.month ?? "2026-12",
    $ledgerBudget: options.budget ?? -1,
    $ledgerRules: [] as string[],
    $ledgerDirection: "",
    $ledgerCurrency: "",
  };
}

const nov: Row[] = [
  ["2026-11-01", -80000, "housing", "Rent"],
  ["2026-11-09", -4500, "groceries", "Market"],
  ["2026-11-17", -1299, "subscriptions", "Streaming"],
  ["2026-11-22", -2900, "bills", "Phone plan"],
];
const dec: Row[] = [
  ["2026-12-01", -80000, "housing", "Rent"],
  ["2026-12-02", -4000, "groceries", "Market"],
  ["2026-12-14", -7500, "dining", "Cafe"],
];
const view = ledgerView(state([...nov, ...dec], { budget: 120000 }))!;
const batches = state([...nov, ...dec], { budget: 120000 }).$ledger;
const safe = safeToSpend(view, [], [], TODAY);
const clean = (html: string) => html.replace(/[\u202f\u00a0]/g, " ");

function ledger(plans: string[] = [], readOnly = false) {
  return renderToStaticMarkup(
    <PersonalLedger view={view} readOnly={readOnly} batches={batches}
      rules={[]} plans={plans} today={TODAY}
      setBatches={() => {}} setMonth={() => {}} setRules={() => {}} setPlans={() => {}}
      setCurrency={() => {}} setBudget={() => {}} />,
  );
}

describe("safe hero", () => {
  it("shows the day's allowance, cents smaller, and what is left or over today", () => {
    const parts = heroParts(safe.allowanceCents, view);
    expect(parts).toEqual({ main: "€17", rest: ".66" });
    const html = clean(renderToStaticMarkup(
      <SafeHero view={view} safe={safe} readOnly={false} onUseBudget={() => {}} />,
    ));
    expect(html).toContain('data-testid="safe-hero"');
    expect(html).toContain("€17");
    expect(html).toContain(".66");
    expect(html).toContain("safe to spend today");
    expect(html).toContain("€57.34 over today");
  });

  it("splits French amounts after the figure and speaks French", () => {
    const frView = ledgerView(state([...nov, ...dec], { budget: 120000, lang: "fr" }))!;
    const parts = heroParts(1766, frView);
    expect(clean(parts.main)).toBe("17");
    expect(clean(parts.rest)).toBe(",66 €");
    const html = clean(renderToStaticMarkup(
      <SafeHero view={frView} safe={safeToSpend(frView, [], [], TODAY)} readOnly={false} onUseBudget={() => {}} />,
    ));
    expect(html).toContain("à dépenser aujourd’hui");
  });
});

describe("safe equation", () => {
  const html = clean(renderToStaticMarkup(
    <SafeEquation view={view} safe={safe} rules={[]} readOnly={false} setRules={() => {}} initialOpen />,
  ));

  it("renders every line and a result that divides the verified remainder", () => {
    const remaining = 120000 - 84000 - 4199 - 0;
    expect(Math.floor(remaining / safe.daysLeft)).toBe(safe.allowanceCents);
    expect(html).toContain('data-testid="eq-budget" data-cents="120000"');
    expect(html).toContain('data-testid="eq-spent" data-cents="84000"');
    expect(html).toContain('data-testid="eq-bills" data-cents="4199"');
    expect(html).toContain('data-testid="eq-days" data-cents="18"');
    expect(html).toContain('data-testid="eq-remaining" data-cents="31801"');
    expect(html).toContain('data-testid="eq-result" data-cents="1766"');
    expect(html).toContain("€1,200");
    expect(html).toContain("€41.99");
    expect(html).toContain("2 bills to come");
    expect(html).toContain("Days left, today included");
    expect(html).toContain("Each day");
  });

  it("writes an ignore rule that raises the allowance and can be restored", () => {
    const key = safe.bills[0]!.key;
    const rules = ignoreBillRule([], key);
    expect(rules).toEqual([`ignore-bill:${key}`]);
    const raised = safeToSpend(view, [], rules, TODAY);
    expect(raised.allowanceCents).toBeGreaterThan(safe.allowanceCents);
    expect(raised.allowanceCents).toBe(1838);
    expect(restoreBillRule(rules, key)).toEqual([]);
    const ignored = clean(renderToStaticMarkup(
      <SafeEquation view={view} safe={raised} rules={rules} readOnly={false} setRules={() => {}} initialOpen />,
    ));
    expect(ignored).toContain("Restore");
  });
});

describe("plans and projection", () => {
  it("drops the hero when a purchase is planned, and restores it when moved to next month", () => {
    const plans = addPlan([], "Sneakers", 12000, "2026-12");
    const lower = safeToSpend(view, plans, [], TODAY);
    expect(lower.allowanceCents).toBe(1100);
    const hero = clean(renderToStaticMarkup(
      <SafeHero view={view} safe={lower} readOnly={false} onUseBudget={() => {}} />,
    ));
    expect(hero).toContain("€11");
    expect(hero).toContain(".00");
    const moved = movePlan(plans, "p-1", "2027-01");
    expect(safeToSpend(view, moved, [], TODAY).allowanceCents).toBe(safe.allowanceCents);
  });

  it("lists a next-month chip with its month state and a keyboard switch", () => {
    const plans = movePlan(addPlan([], "Sneakers", 12000, "2026-12"), "p-1", "2027-01");
    const next = safeToSpend(view, plans, [], TODAY);
    const html = renderToStaticMarkup(
      <PlanChips view={view} safe={next} plans={plans} readOnly={false} setPlans={() => {}} />,
    );
    expect(html).toContain('data-testid="plan-chip"');
    expect(html).toContain('data-month="next"');
    expect(html).toContain('role="switch"');
    expect(html).toContain("Next month");
  });

  it("projects a damped safe pace that ends on the budget line", () => {
    const points = projectionPoints({
      startDay: 14, startValue: 91500, endDay: 31, budget: 120000, planned: 0,
      bills: safe.bills,
    });
    const end = points[points.length - 1]!;
    expect(end.d).toBe(31);
    expect(end.v).toBeLessThanOrEqual(120000);
    expect(end.v).toBeGreaterThan(118000);
    const html = clean(renderToStaticMarkup(<PaceChart view={view} safe={safe} today={TODAY} />));
    expect(html).toContain('data-testid="pace-chart"');
    expect(html).toContain('aria-label="Cumulative spending by day"');
    expect(html).toContain("fl-pace-proj");
    expect(html).toContain("fl-pace-even");
    expect(html).toContain("fl-next-zone");
  });
});

describe("states", () => {
  it("suggests a budget from last month when none is set", () => {
    const noBudgetView = ledgerView(state([...nov, ...dec]))!;
    const noBudget = safeToSpend(noBudgetView, [], [], TODAY);
    expect(noBudget.state).toBe("noBudget");
    expect(noBudget.suggestedBudgetCents).toBe(89000);
    const html = clean(renderToStaticMarkup(
      <SafeHero view={noBudgetView} safe={noBudget} readOnly={false} onUseBudget={() => {}} />,
    ));
    expect(html).toContain("Based on last month:");
    expect(html).toContain("Use €890");
  });

  it("reports an over-budget month without a negative allowance", () => {
    const overView = ledgerView(state([...nov, ...dec], { budget: 80000 }))!;
    const over = safeToSpend(overView, [], [], TODAY);
    expect(over).toMatchObject({ state: "over", allowanceCents: 0, overCents: 8199 });
    const html = clean(renderToStaticMarkup(
      <SafeHero view={overView} safe={over} readOnly={false} onUseBudget={() => {}} />,
    ));
    expect(html).toContain("€81.99");
    expect(html).toContain("over this month");
  });

  it("locks every action but keeps the figures visible", () => {
    const plans = addPlan([], "Sneakers", 12000, "2026-12");
    const html = ledger(plans, true);
    expect(html).toContain('data-testid="ledger-net"');
    expect(html).toContain("€840");
    expect(html).not.toContain("ledger-add-expense");
    expect(html).not.toContain("Ignore");
    expect(html).not.toContain('role="switch"');
    const equation = renderToStaticMarkup(
      <SafeEquation view={view} safe={safeToSpend(view, plans, [], TODAY)} rules={[]} readOnly setRules={() => {}} initialOpen />,
    );
    expect(equation).not.toContain("Ignore");
    expect(clean(equation)).toContain("2 bills to come");
  });
});

describe("expense panel and composition", () => {
  it("closes on Escape through the panel key handler and reducer", () => {
    const close = vi.fn();
    const handler = panelKeyHandler(close);
    const event = { key: "Escape", preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as ReactKeyboardEvent<HTMLElement>;
    handler(event);
    expect(close).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalled();
    const other = { key: "Enter", preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as ReactKeyboardEvent<HTMLElement>;
    handler(other);
    expect(close).toHaveBeenCalledTimes(1);
    expect(expensePanel({ kind: "new" }, { type: "close" })).toBeNull();
  });

  it("composes hero, equation, chart, plans and groups with the legacy test ids", () => {
    const plans = addPlan([], "Sneakers", 12000, "2026-12");
    const html = clean(ledger(plans));
    for (const id of ["safe-hero", "safe-equation", "pace-chart", "plan-chips", "ledger-net", "ledger-budget"]) {
      expect(html).toContain(`data-testid="${id}"`);
    }
    const order = ["safe-hero", "safe-equation", "pace-chart", "plan-chips"].map((id) => html.indexOf(`data-testid="${id}"`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});
