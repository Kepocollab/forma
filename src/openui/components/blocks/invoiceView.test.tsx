import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { formaLibrary } from "../../library";
import { FormaHostContext, type FormaHost } from "../../hostContext";
import { extractCurrencyAmountFromLabel, formatExactAmount } from "../interactive/budgetContext";

function renderInvoice(program: string, lang: "fr" | "en"): string {
  const host: FormaHost = {
    workspaceId: "test-invoice",
    lang,
    readOnly: false,
    run: null,
    progress: null,
    stop: () => undefined,
    regenerate: () => undefined,
  };
  return renderToStaticMarkup(
    createElement(
      FormaHostContext.Provider,
      { value: host },
      createElement(Renderer, { response: program, library: formaLibrary }),
    ),
  );
}

describe("PDF invoice view: zero KPI truncation & exact cost-breakdown amounts", () => {
  const invoiceProgram = [
    "root = Surface([head, kpis, split])",
    "$s0 = 87",
    "$s1 = 9",
    "$s2 = 4",
    'head = SurfaceHeader("Invoice #2026-041", "Studio Atelier Nord", "Copy summary", @CopySummary("Invoice #2026-041", "517.50 EUR"))',
    "kpis = MetricStrip([m0, m1, m2])",
    'm0 = MetricTile("Client", "Atelier Horizon Architecture & Conseil")',
    'm1 = MetricTile("Total due", "517.50 EUR", "Paid")',
    'm2 = MetricTile("Lines", "3 items")',
    'split = BudgetSplit("Cost breakdown", 517.5, "", [b0, b1, b2], "€")',
    'b0 = BudgetSlice("s0", "Design sprint", $s0, null, "signal", 450)',
    'b1 = BudgetSlice("s1", "Cloud hosting", $s1, null, "positive", 49)',
    'b2 = BudgetSlice("s2", "Priority support", $s2, null, "warning", 18.5)',
  ].join("\n");

  it("parses invoice MetricStrip + BudgetSplit with exact 6th amount arg with zero errors", () => {
    const parser = createParser(formaLibrary.toJSONSchema(), formaLibrary.root);
    const parsed = parser.parse(invoiceProgram);
    expect(parsed.meta.errors).toEqual([]);
    expect(parsed.meta.unresolved).toEqual([]);
    expect(parsed.meta.orphaned).toEqual([]);
  });

  it("renders KPI figures without truncate or ellipsis classes so full client names and amounts stay visible", () => {
    const html = renderInvoice(invoiceProgram, "en");
    expect(html).toContain("Atelier Horizon Architecture &amp; Conseil");
    expect(html).toContain("517.50 EUR");
    const figures = html.match(/<span[^>]*data-metric-figure=""[^>]*>/g) ?? [];
    expect(figures.length).toBe(3);
    for (const tag of figures) {
      expect(tag).not.toContain("truncate");
      expect(tag).not.toContain("whitespace-nowrap");
      expect(tag).not.toContain("text-ellipsis");
    }
  });

  it("renders exact line amounts (49,00 € / 18,50 €) instead of integer-rounded percentage recalculations (€47 / €21)", () => {
    const frHtml = renderInvoice(invoiceProgram, "fr");
    expect(frHtml).toContain("450,00\u202f€");
    expect(frHtml).toContain("49,00\u202f€");
    expect(frHtml).toContain("18,50\u202f€");
    expect(frHtml).toContain("517,50\u202f€");
    expect(frHtml).not.toContain("€47");
    expect(frHtml).not.toContain("€21");
    expect(frHtml).not.toContain("47\u202f€");
    expect(frHtml).not.toContain("21\u202f€");

    const enHtml = renderInvoice(invoiceProgram, "en");
    expect(enHtml).toContain("€450.00");
    expect(enHtml).toContain("€49.00");
    expect(enHtml).toContain("€18.50");
    expect(enHtml).toContain("€517.50");
    expect(enHtml).not.toContain("€47");
    expect(enHtml).not.toContain("€21");
  });

  it("recovers exact amounts from labels when 6th arg is omitted and formats EUR cleanly without duplication", () => {
    expect(extractCurrencyAmountFromLabel("Cloud hosting (49,00 €)", 517.5, 9)).toBe(49);
    expect(extractCurrencyAmountFromLabel("Priority support — €18.50", 517.5, 4)).toBe(18.5);
    expect(extractCurrencyAmountFromLabel("Unrelated 999 €", 517.5, 4)).toBeNull();
    expect(formatExactAmount(49, "€", "", "fr", true)).toBe("49,00\u202f€");
    expect(formatExactAmount(18.5, "", "EUR", "en", true)).toBe("18.50 EUR");
  });
});
