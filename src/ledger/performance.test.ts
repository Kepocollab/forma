import { describe, expect, it } from "vitest";
import { decodeLedger } from "./batches";
import { currencySymbol, money, monthLabel } from "./format";
import { ledgerView } from "./model";

function statement(cents = 100) {
  return JSON.stringify({
    sourceId: "csv-check", lang: "fr", currency: "EUR",
    entries: Array.from({ length: 100 }, (_, i) =>
      [i, i % 2 ? "2026-11-12" : "2026-12-12", -cents, "debit", "dining", "", ""]),
  });
}

describe("ledger reads shared by tab verdicts and Home previews", () => {
  it("checks input contents, not just array identity, even after invalid replacements", () => {
    const batches = [statement()];
    const state = { $ledger: batches };
    expect(ledgerView(state)).toMatchObject({ net: 5000, previousNet: 5000 });
    batches[0] = statement(200);
    expect(ledgerView(state)).toMatchObject({ net: 10000, previousNet: 10000 });
    batches[0] = "malformed";
    expect(ledgerView(state)).toBeNull();
    batches[0] = statement();
    expect(ledgerView(state)?.net).toBe(5000);
    batches.push("[]");
    expect(ledgerView(state)).toBeNull();
    batches.pop();
    expect(ledgerView(state)?.net).toBe(5000);
    expect(ledgerView(state, null)).toBeNull();
  });

  it("does not share mutable results or reuse stale budget, month and rule inputs", () => {
    const state = { $ledger: [statement()], $ledgerBudget: 6000, $ledgerRules: [] as string[] };
    const first = ledgerView(state)!;
    const good = ledgerView(state, decodeLedger(state.$ledger));
    first.groups[0]!.entries[0]!.amount = -9;
    first.months.length = 0;
    first.daily[12] = 4;
    expect(ledgerView(state)).toEqual(good);
    state.$ledgerRules.push("csv-check.0=transfer");
    state.$ledgerBudget = 7000;
    expect(ledgerView(state)).toMatchObject({ net: 4900, left: 2100, delta: -100, excluded: 100 });
    expect(ledgerView({ ...state, $ledgerMonth: "2026-11" })).toMatchObject({ net: 5000, left: 2000, delta: null });
    const data = decodeLedger(state.$ledger)!;
    data.rows[2]!.amount = -900;
    expect(ledgerView(state, data)?.net).toBe(5700);
    expect(ledgerView(state)?.net).toBe(4900);
  });

  it("keeps duplicate candidates private and recomputes decisions across every month", () => {
    const batches = [JSON.stringify({
      sourceId: "manual", lang: "fr", currency: "EUR",
      entries: [[0, "2026-11-12", -100, "debit", "dining", "", ""]],
    }), statement()];
    const state = { $ledger: batches, $ledgerMonth: "2026-12", $ledgerRules: [] as string[] };
    const pending = ledgerView(state)!.pending!;
    pending.manual.amount = -15;
    pending.imported.row = 999;
    expect(ledgerView(state)?.pending).toMatchObject({ manual: { amount: -100 }, imported: { row: 1 } });
    state.$ledgerRules.push("separate:0:csv-check:1");
    expect(ledgerView(state)?.pending?.imported.row).toBe(3);
    const empty = ledgerView({ ...state, $ledgerMonth: "2027-01" });
    expect(empty?.months[0]).toBe("2027-01");
    expect(ledgerView(state)?.months[0]).toBe("2026-12");
  });

  it("does not cache sign choices or currencies with the statement", () => {
    const raw = JSON.stringify({ sourceId: "csv-u", lang: "en", currency: "",
      entries: Array.from({ length: 100 }, (_, i) => [i, "2026-12-01", 100, "unknown", "other", "", ""]) });
    const state = { $ledger: [raw] };
    expect(ledgerView(state)?.net).toBeNull();
    expect(ledgerView({ ...state, $ledgerDirection: "in", $ledgerCurrency: "USD" }))
      .toMatchObject({ net: 0, credits: 10000, currency: "USD" });
    expect(ledgerView({ ...state, $ledgerDirection: "out", $ledgerCurrency: "EUR" }))
      .toMatchObject({ net: 10000, currency: "EUR" });
  });
});

it("reuses only equivalent Intl options, preserving locale-specific signs, cents and months", () => {
  for (const lang of ["fr", "en"] as const) {
    const locale = lang === "fr" ? "fr-FR" : "en-US";
    for (const currency of ["EUR", "USD", "GBP", "", "JPY", "CAD", "CHF", "AUD", "SEK", "EUR"]) {
      const view = { lang, currency };
      for (const signed of [true, false]) for (const cents of [-100, 0, 105]) {
        const digits = cents % 100 ? 2 : 0;
        const expected = new Intl.NumberFormat(locale, {
          ...(currency ? { style: "currency", currency } : {}),
          minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: signed ? "exceptZero" : "auto",
        }).format(cents / 100);
        expect(money(cents, view, signed)).toBe(expected);
        if (currency) expect(expected).toContain(currencySymbol(view));
      }
    }
    for (const short of [true, false]) {
      const label = new Date("2026-12-01T00:00:00Z").toLocaleString(locale, {
        timeZone: "UTC", month: short ? "short" : "long", year: "numeric",
      });
      expect(monthLabel("2026-12", lang, short)).toBe(label.charAt(0).toUpperCase() + label.slice(1));
    }
    expect(monthLabel("invalid", lang)).toBe("Invalid Date");
  }
});
