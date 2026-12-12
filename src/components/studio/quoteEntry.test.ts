import { describe, expect, it } from "vitest";
import { hasOffer, quoteEntryIssues, type QuoteRow } from "./quoteEntry";

const a = { name: "Nova", amount: "210,50", days: "3" };
const b = { name: "Atlas", amount: "240", days: "4" };
const blank = { name: "", amount: "", days: "" };
const check = (rows: QuoteRow[], limit = "", fr = true) => quoteEntryIssues(rows, "€", limit, fr);

describe("manual quote entry", () => {
  it("points to the first missing supplier, not a row already completed", () => {
    expect([...check([blank, blank]).keys()]).toEqual(["name-0"]);
    expect([...check([a, blank]).keys()]).toEqual(["name-1"]);
    expect([...check([blank, { ...b, name: " " }]).keys()]).toEqual(["name-0", "name-1"]);
  });

  it("identifies each invalid field in visual order despite a blank row", () => {
    const issues = check([a, blank, { name: " NOVA ", amount: "$250", days: "1.5" }], "-1");
    expect([...issues.keys()]).toEqual(["name-2", "amount-2", "days-2", "limit"]);
    expect(issues.get("name-2")).toContain("offre 1");
    expect(issues.get("amount-2")).toContain("€");
    expect(issues.get("days-2")).toContain("jours");
    expect(issues.get("limit")).toContain("maximum");
  });

  it("uses actionable English copy, including the selected currency", () => {
    const issues = check([{ ...a, amount: "1.2345" }, { ...b, amount: "£12" }], "x", false);
    expect(issues.get("amount-0")).toContain("42.50");
    expect(issues.get("amount-1")).toContain("€");
    expect(issues.get("limit")).toContain("whole days");
  });

  it("keeps the existing cents parser, zero, optional days and blank extra rows", () => {
    const rows = [{ ...a, amount: "0", days: "0" }, blank, { ...b, amount: "1 234,50 €", days: "" }];
    expect(check(rows, "0").size).toBe(0);
    expect(rows.filter(hasOffer)).toEqual([rows[0], rows[2]]);
    expect(check([a, { ...b, amount: " " }]).has("amount-1")).toBe(true);
    expect(check([a, { ...b, amount: "-1" }]).has("amount-1")).toBe(true);
    expect(check([a, b], "10000").has("limit")).toBe(true);
  });
});
