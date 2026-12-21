/* Unit & OpenUI SSR regression tests for Argent QA fixes (EN-01, EN-04, EN-36, EN-37, EN-38). */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { resetOutilBudgetForTests } from "../cadre/outilBudgetStore";
import { setOutilClock } from "../cadre/outilKit";
import {
  ARGENT_COMPONENTS,
  BillSplit,
  SavingsJar,
  SubDial,
  UnitPriceScale,
  WeeklyEnvelopes,
  buildBillSettlementDisplay,
  computeBillSettlement,
  computeSavingsMaxWeekly,
  computeScaleVerdict,
  formatBillSummary,
  normalizeUnit,
  parseBillData,
  parseScaleItem,
  parseScalePaste,
  parseSubs,
  splitBill,
} from "./index";
import { validateBillState, validateSavingsState, validateSubState } from "./argentState";

const TestSurface = defineComponent({
  name: "Surface",
  description: "Test surface for Argent QA regression checks.",
  props: z.object({
    children: z.array(z.union([WeeklyEnvelopes.ref, BillSplit.ref, SubDial.ref, SavingsJar.ref, UnitPriceScale.ref])),
  }),
  component: ({ props, renderNode }) => createElement("div", null, renderNode(props.children)),
});

const lib = createLibrary({ id: "argent-qa-fixes", root: "Surface", components: [TestSurface, ...ARGENT_COMPONENTS] });
const schema = lib.toJSONSchema();

describe("Argent QA Wave 1 fixes (EN-01, EN-04, EN-36, EN-37, EN-38)", () => {
  beforeEach(() => {
    resetOutilBudgetForTests();
    setOutilClock(new Date(2026, 11, 15, 16, 40, 0, 0), true);
  });

  it("EN-04: empty BillSplit renders $0 with zero fabricated dishes and accepts empty state", () => {
    const parsed = parseBillData([], [], "en");
    expect(parsed.items).toEqual([]);
    expect(validateBillState({ items: [], tip: 0, payer: 0 }, 3)?.items).toEqual([]);

    const program = '$s = ""\nroot = Surface([BillSplit("", [], [], 0, $s, "en")])';
    expect(createParser(schema, "Surface").parse(program).meta.errors).toEqual([]);
    const html = renderToStaticMarkup(createElement(Renderer, { response: program, library: lib, isStreaming: false }));
    expect(html).toContain('aria-label="$0"');
    expect(html).not.toMatch(/pizza|margherita|linguine|burrata|tiramisu|wine|paulette/i);
    expect(html).not.toContain("<li");
  });

  it("EN-01: BillSplit supports alreadyPaid advances with exact $24/$30/+$6 net settlement", () => {
    const items = [{ id: "i0", name: "Dinner", price: 96, who: [true, true, true, true] }];
    const { share, total } = splitBill(items, 0, 0, 4);
    expect(total).toBe(96);
    expect(share).toEqual([24, 24, 24, 24]);

    const res = computeBillSettlement(share, total, [30, 0, 0, 0]);
    expect(res.hasAdvances).toBe(true);
    expect(res.totalPaid).toBe(30);
    expect(res.remaining).toBe(66);
    expect(res.net).toEqual([6, -24, -24, -24]);

    // Fully paid via multiple advances -> exact minimal transfers
    const full = computeBillSettlement(share, total, [60, 36, 0, 0]);
    expect(full.remaining).toBe(0);
    expect(full.transfers).toEqual([
      { from: 2, to: 0, amount: 24 },
      { from: 3, to: 0, amount: 12 },
      { from: 3, to: 1, amount: 12 },
    ]);

    const validated = validateBillState({ items, tip: 0, payer: 0, paid: [30, 0, 0, 0] }, 4);
    expect(validated?.paid).toEqual([30, 0, 0, 0]);

    const display = buildBillSettlementDisplay(["You", "Maya", "Sam", "Leo"], share, total, 0, [30, 0, 0, 0], "en", (n) => `$${n}`);
    expect(display.header).toContain("$30");
    expect(display.header).toContain("$66");
    expect(display.clauses[0]?.label).toContain("+$6");

    const summary = formatBillSummary({
      place: "Dinner", people: ["You", "Maya", "Sam", "Leo"], items, tip: 0, payer: 0, share, total, lang: "en", currency: "USD", paid: [30, 0, 0, 0],
    });
    expect(summary).toContain("$30");
    expect(summary).toContain("+$6");

    const program = '$s = ""\nroot = Surface([BillSplit("Dinner", ["You", "Maya", "Sam", "Leo"], ["Dinner:96:1,1,1,1"], 0, $s, "en", [30, 0, 0, 0])])';
    expect(createParser(schema, "Surface").parse(program).meta.errors).toEqual([]);
    const html = renderToStaticMarkup(createElement(Renderer, { response: program, library: lib, isStreaming: false }));
    expect(html).toContain('aria-label="$96"');
    expect(html).toContain('aria-label="$24"');
    expect(html).toContain('value="30"');
    expect(html).toContain('aria-label="+$6"');
    expect(html).toContain("Paid $30 · $66 left");
  });

  it("EN-38: empty SubDial renders $0 with zero fabricated subscriptions", () => {
    expect(parseSubs([], "en")).toEqual([]);
    expect(validateSubState({ subs: [] })?.subs).toEqual([]);

    const program = '$s = ""\nroot = Surface([SubDial([], $s, "en")])';
    expect(createParser(schema, "Surface").parse(program).meta.errors).toEqual([]);
    const html = renderToStaticMarkup(createElement(Renderer, { response: program, library: lib, isStreaming: false }));
    expect(html).toContain('aria-label="$0"');
    expect(html).toContain("No active debit");
    expect(html).not.toMatch(/Gym membership|Video streaming|Daily news|Music plan|Cloud storage|68\.36/i);
    expect(html).not.toContain("<li");
  });

  it("EN-37: SavingsJar uncapped weekly slider preserves $250/week on $5000 car goal", () => {
    expect(computeSavingsMaxWeekly(5000, 250)).toBe(1250);
    expect(computeSavingsMaxWeekly(600, 25)).toBe(150);
    expect(validateSavingsState({ goal: "Car", saved: 0, weekly: 250 })?.weekly).toBe(250);

    const program = '$s = ""\nroot = Surface([SavingsJar("Car", 5000, 0, 250, $s, "en")])';
    expect(createParser(schema, "Surface").parse(program).meta.errors).toEqual([]);
    const html = renderToStaticMarkup(createElement(Renderer, { response: program, library: lib, isStreaming: false }));
    expect(html).toContain('aria-label="$250"');
    expect(html).toContain('max="1250"');
    expect(html).toContain('value="250"');
    expect(html).not.toContain('aria-label="$240"');
  });

  it("EN-36: UnitPriceScale supports native oz & lb (1 lb = 16 oz) and mixed metric/imperial", () => {
    expect(normalizeUnit("oz")).toBe("oz");
    expect(normalizeUnit("ounces")).toBe("oz");
    expect(normalizeUnit("lb")).toBe("lb");
    expect(normalizeUnit("lbs")).toBe("lb");
    expect(parseScalePaste("$8.40 for 12 oz")).toEqual({ price: 8.4, qty: 12, unit: "oz" });
    expect(parseScalePaste("$13.50 / 1 lb")).toEqual({ price: 13.5, qty: 1, unit: "lb" });

    const a = parseScaleItem("Coffee A:8.40:12:oz", { name: "A", price: 1, qty: 1, unit: "oz" });
    const b = parseScaleItem("Coffee B:13.50:1:lb", { name: "B", price: 1, qty: 1, unit: "lb" });
    const cmp = computeScaleVerdict(a, b, "en");
    expect(cmp.pa?.base).toBe("oz");
    expect(cmp.pb?.base).toBe("oz");
    expect(cmp.pa?.v).toBeCloseTo(0.7, 4);
    expect(cmp.pb?.v).toBeCloseTo(0.84375, 4);
    expect(cmp.verdict.winner).toBe("a");
    expect(cmp.verdict.diffPct).toBe(17);

    // Mixed metric & imperial compares accurately in kg
    const mixed = computeScaleVerdict(
      { name: "Metric", price: 5, qty: 500, unit: "g" },
      { name: "Imperial", price: 5, qty: 1, unit: "lb" },
      "en",
    );
    expect(mixed.pa?.base).toBe("kg");
    expect(mixed.pb?.base).toBe("kg");
    expect(mixed.verdict.winner).toBe("a");

    const program = '$s = ""\nroot = Surface([UnitPriceScale("Coffee:8.40:12:oz", "Coffee XL:13.50:1:lb", $s, "en")])';
    expect(createParser(schema, "Surface").parse(program).meta.errors).toEqual([]);
    const html = renderToStaticMarkup(createElement(Renderer, { response: program, library: lib, isStreaming: false }));
    expect(html).toContain('data-u="oz"');
    expect(html).toContain('data-u="lb"');
    expect(html).toContain('aria-label="$0.70/oz"');
    expect(html).toContain('aria-label="$0.84/oz"');
    expect(html).toContain("A is 17% cheaper per oz.");
  });
});
