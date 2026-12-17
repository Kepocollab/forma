import { describe, expect, it } from "vitest";
import { merchantKeyForLabel, type Category } from "./classify";
import { ledgerView } from "./model";
import { daysInMonth, expectedBills, ignoredBillKeys } from "./recurring";

type Kind = "debit" | "refund" | "credit" | "unknown";
type Row = [string, number, Category, string, Kind?];

function batch(rows: Row[], lang: "fr" | "en") {
  return JSON.stringify({
    sourceId: "csv-test", lang, currency: "EUR",
    entries: rows.map(([date, amount, category, label, kind], row) => [
      row, date, amount, kind ?? (amount < 0 ? "debit" : "refund"), category, merchantKeyForLabel(label), "",
    ]),
  });
}

function state(rows: Row[], options: { month?: string; budget?: number; rules?: string[]; lang?: "fr" | "en" } = {}) {
  const lang = options.lang ?? "en";
  const manual = JSON.stringify({ sourceId: "manual", lang, currency: "", entries: [] });
  return {
    $ledger: [manual, batch(rows, lang)],
    $ledgerMonth: options.month ?? "2026-12",
    $ledgerBudget: options.budget ?? -1,
    $ledgerRules: options.rules ?? [],
    $ledgerDirection: "",
    $ledgerCurrency: "",
  };
}

const nov: Row[] = [
  ["2026-11-01", -80000, "housing", "Rent"],
  ["2026-11-09", -4500, "groceries", "Market"],
  ["2026-11-17", -1299, "subscriptions", "Streaming"],
  ["2026-11-22", -2900, "bills", "Phone plan"],
  ["2026-11-05", -20000, "transfer", "Savings"],
];
const dec: Row[] = [
  ["2026-12-01", -80000, "housing", "Rent"],
  ["2026-12-02", -4000, "groceries", "Market"],
  ["2026-12-14", -7500, "dining", "Cafe"],
];

describe("expected bills", () => {
  it("infers the bills still to come from the previous month and its resolved rows", () => {
    const view = ledgerView(state([...nov, ...dec]))!;
    expect(view.previousRows.map((row) => row.date)).toEqual([
      "2026-11-01", "2026-11-05", "2026-11-09", "2026-11-17", "2026-11-22",
    ]);
    const bills = expectedBills(view, "2026-12-14", []);
    expect(bills.map((bill) => [bill.cents, bill.day, bill.label])).toEqual([
      [1299, 17, "Subscriptions"],
      [2900, 22, "Bills"],
    ]);
    expect(bills[0]!.key).toBe(merchantKeyForLabel("Streaming"));
    expect(bills.every((bill) => bill.ignored === false)).toBe(true);
  });

  it("does not expect a bill the selected month already charged, within ten percent", () => {
    const seen = (amount: number) => ledgerView(state([...nov, ...dec, ["2026-12-10", amount, "subscriptions", "Streaming"]]))!;
    expect(expectedBills(seen(-1300), "2026-12-14", []).map((bill) => bill.cents)).toEqual([2900]);
    expect(expectedBills(seen(-1170), "2026-12-14", []).map((bill) => bill.cents)).toEqual([2900]);
    expect(expectedBills(seen(-1500), "2026-12-14", []).map((bill) => bill.cents)).toEqual([1299, 2900]);
    expect(expectedBills(seen(-1168), "2026-12-14", []).map((bill) => bill.cents)).toEqual([1299, 2900]);
  });

  it("ignores future-dated charges: they have not been paid yet", () => {
    const future = ledgerView(state([...nov, ...dec, ["2026-12-20", -1299, "subscriptions", "Streaming"]]))!;
    expect(expectedBills(future, "2026-12-14", []).map((bill) => bill.cents)).toEqual([1299, 2900]);
  });

  it("flags ignored keys without hiding them from the list, and leaves category rules untouched", () => {
    const streaming = merchantKeyForLabel("Streaming");
    const view = ledgerView(state([...nov, ...dec], { budget: 120000 }))!;
    const bills = expectedBills(view, "2026-12-14", [`ignore-bill:${streaming}`, "ignore-bill:"]);
    expect(bills.map((bill) => [bill.ignored, bill.cents])).toEqual([[true, 1299], [false, 2900]]);

    const cafe = view.groups.find((group) => group.category === "dining")!.entries[0]!;
    const rules = [`${cafe.sourceId}.${cafe.row}=transfer`, `ignore-bill:${streaming}`];
    const changed = ledgerView({ ...state([...nov, ...dec], { budget: 120000 }), $ledgerRules: rules })!;
    expect(changed).toMatchObject({ net: 84000, excluded: 7500 });
    expect(changed.groups.some((group) => String(group.category).startsWith("ignore-bill"))).toBe(false);
    expect(expectedBills(changed, "2026-12-14", rules).map((bill) => [bill.ignored, bill.cents])).toEqual([[true, 1299], [false, 2900]]);
    const ghost = ledgerView({ ...state([...nov, ...dec], { budget: 120000 }), $ledgerRules: ["ignore-bill:abc=transfer"] })!;
    expect(ghost.net).toBe(91500);
  });

  it("keeps a bill that was already due but never charged", () => {
    const view = ledgerView(state([...nov, ...dec]))!;
    const bills = expectedBills(view, "2026-12-20", []);
    expect(bills.map((bill) => [bill.day, bill.cents])).toEqual([[17, 1299], [22, 2900]]);
    expect(bills[0]!.day).toBeLessThan(20);
  });

  it("clamps a 31st bill to the length of a short month, leap February included", () => {
    const january: Row[] = [["2028-01-31", -1299, "subscriptions", "Streaming"]];
    const february: Row[] = [["2028-02-05", -4000, "groceries", "Market"]];
    const leap = ledgerView(state([...january, ...february], { month: "2028-02" }))!;
    expect(expectedBills(leap, "2028-02-10", [])).toMatchObject([{ cents: 1299, day: 29 }]);
    const short = ledgerView(state([["2027-01-31", -1299, "subscriptions", "Streaming"], ["2027-02-05", -4000, "groceries", "Market"]], { month: "2027-02" }))!;
    expect(expectedBills(short, "2027-02-10", [])).toMatchObject([{ cents: 1299, day: 28 }]);
  });

  it("translates the category label and leaves non-bill groups out of the detector", () => {
    const view = ledgerView(state([...nov, ...dec], { lang: "fr" }))!;
    expect(expectedBills(view, "2026-12-14", []).map((bill) => bill.label)).toEqual(["Abonnements", "Factures"]);
    const bills = expectedBills(view, "2026-12-14", []);
    expect(bills.some((bill) => bill.key === merchantKeyForLabel("Market"))).toBe(false);
    expect(bills.some((bill) => bill.key === merchantKeyForLabel("Savings"))).toBe(false);
  });

  it("reads the month length and the persisted ignore prefix", () => {
    expect(daysInMonth("2026-02")).toBe(28);
    expect(daysInMonth("2028-02")).toBe(29);
    expect(daysInMonth("2026-04")).toBe(30);
    expect(daysInMonth("2026-12")).toBe(31);
    expect(daysInMonth("2026-13")).toBe(0);
    expect(daysInMonth("bad")).toBe(0);
    expect([...ignoredBillKeys(["ignore-bill:a", "a", "ignore-bill:", "csv.0=transfer"])]).toEqual(["a"]);
  });
});
