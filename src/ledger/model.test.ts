import { describe, expect, it } from "vitest";
import { readCsvSource } from "@/context/sources/csvReader";
import { buildLedgerProgram, ledgerIssue, ledgerSummary } from "./program";
import { ledgerView, setCategory } from "./model";
import { budgetInput } from "./budget";
import { displayLabel } from "./classify";

const csv = (rawText: string) => readCsvSource({ ownerWorkspaceId: "draft", rawText, sizeBytes: rawText.length, title: "CANARY-FILE.csv" });
const nov = "Date;Libellé;Montant EUR;Catégorie\n01/11/2026;Crèmerie;-40,50;Courses\n11/11/2026;Métro;-20;Transport\n12/11/2026;Remboursement Métro;5;Transport\n15/11/2026;Salaire;1200;Revenu";
const dec = "Date;Libellé;Montant EUR;Catégorie\n01/12/2026;Crèmerie;-44,50;Courses\n04/12/2026;Métro;-25;Transport";
const usd = "Date,Description,Amount,Currency\n2026-11-02,Groceries,-50.25,USD\n2026-11-15,Refund,5,USD";
const build = (raw: string, previous?: Record<string, unknown>, prompt = "") => {
  const { source, excerpts } = csv(raw);
  return buildLedgerProgram(source, excerpts, prompt, previous);
};

describe("monthly statement program", () => {
  it("reports net spending from debits and refunds, excluding salary", () => {
    const { initialState } = build(nov, undefined, "Mon budget est de 100 € par mois")!;
    expect(ledgerView(initialState)).toMatchObject({
      month: "2026-11", net: 5550, gross: 6050, refunds: 500, credits: 120000, budget: 10000, left: 4450,
      previousMonth: null, delta: null,
    });
    expect(ledgerSummary(initialState)).toContain("55,50");
    expect(ledgerView(build(usd)!.initialState)).toMatchObject({ net: 4525, currency: "USD", lang: "en", budget: -1, left: null });
    expect(ledgerSummary(build(usd)!.initialState)).toContain("$45.25");
  });

  it("keeps raw labels, personal columns and transactions out of the generated code", () => {
    const data = build("Date;Libellé;Montant EUR;Privé\n2026-11-02;CANARY-VENDOR;-37,19;CANARY-X", undefined, "CANARY-PROMPT")!;
    expect(JSON.stringify(data)).not.toContain("CANARY");
    expect(data.code).not.toContain("3719");
    expect(data.code).not.toContain("2026-11-02");
  });

  it("distinguishes a date or time period in a prompt from an actual budget value", () => {
    const raw = "Date;Libellé;Montant EUR\n01/11/2026;Train;-15\n01/12/2026;Train;-20";
    const one = build(raw, undefined, "Analyse le budget de novembre 2026");
    expect(one?.initialState).toMatchObject({ $ledgerBudget: -1, $ledgerMonth: "2026-11" });
    const two = build(raw, undefined, "Compare mon budget sur 2 mois");
    expect(two?.initialState).toMatchObject({ $ledgerBudget: -1, $ledgerMonth: "2026-12" });
    const three = build(raw, undefined, "Quel écart en décembre 2026 avec mon budget mensuel de 130 euros ?");
    expect(three?.initialState).toMatchObject({ $ledgerBudget: 13000, $ledgerMonth: "2026-12" });
    const four = build(raw, undefined, "Mes dépenses de novembre 2026 restent-elles sous mon budget ?");
    expect(four?.initialState).toMatchObject({ $ledgerBudget: -1, $ledgerMonth: "2026-11" });
  });

  it("uses only posted days for the cumulative curves and reconciles each final point", () => {
    const december = build(dec, build(nov)!.initialState)!.initialState;
    const view = ledgerView(december)!;
    expect(view.daily).toEqual([0, 4450, 4450, 4450, 6950]);
    expect(view.previousDaily?.slice(10, 13)).toEqual([4050, 6050, 5550]);
    expect(view.previousDaily?.at(-1)).toBe(5550);
    const refund = build("Date,Description,Amount,Currency\n2026-11-02,Refund,5,USD")!;
    expect(ledgerView(refund.initialState)).toMatchObject({ net: -500, daily: [0, 0, -500] });
  });

  it("recovers a budget, compares the prior calendar month and persists a merchant rule on re-import", () => {
    const first = build(nov)!.initialState;
    const entry = ledgerView(first)!.groups.find(g => g.category === "groceries")!.entries[0]!;
    const changed = { ...first, $ledgerBudget: 6000, $ledgerRules: setCategory([], entry, "dining", true) };
    const reloaded = JSON.parse(JSON.stringify(changed)) as Record<string, unknown>;
    const second = build(dec, reloaded)!;
    expect(second.addedCount).toBe(2);
    const view = ledgerView(second.initialState)!;
    expect(view).toMatchObject({
      month: "2026-12", previousMonth: "2026-11", net: 6950, previousNet: 5550,
      delta: 1400, budget: 6000, left: -950,
    });
    expect(view.groups.find(g => g.category === "dining")).toMatchObject({ net: 4450, delta: 400 });
    expect(view.groups.find(g => g.category === "transport")).toMatchObject({ net: 2500, delta: 1000 });
    expect(ledgerView({ ...second.initialState, $ledgerMonth: "2026-11" })).toMatchObject({ net: 5550, delta: null });
    expect(ledgerView(first)!.groups[0]!.category).toBe("groceries");
  });

  it("honours single-row adjustments, exclusion and the original category on later payments", () => {
    const first = build(nov)!.initialState;
    const entry = ledgerView(first)!.groups[0]!.entries[0]!;
    const rules = setCategory([], entry, "transfer", false);
    const next = build(dec, { ...first, $ledgerRules: rules })!;
    expect(ledgerView(next.initialState)).toMatchObject({ net: 6950, previousNet: 1500 });
    expect(ledgerView({ ...next.initialState, $ledgerMonth: "2026-11" })).toMatchObject({ net: 1500, excluded: 4050 });
  });

  it("only exposes matching selected labels while a source is available", () => {
    const row = ledgerView(build(nov)!.initialState)!.groups[0]!.entries[0]!;
    expect(displayLabel("Crèmerie", row.merchant)).toBe("Crèmerie");
    expect(displayLabel("UNRELATED", row.merchant)).toBeUndefined();
    expect(displayLabel(undefined, row.merchant)).toBeUndefined();
    expect(displayLabel("WAS PRIVATE", "")).toBeUndefined();
  });

  it("clears the active override even if the user later changes the repeat toggle", () => {
    const data = build(nov)!.initialState;
    const row = ledgerView(data)!.groups[0]!.entries[0]!;
    const saved = setCategory([], row, "dining", true);
    const reset = setCategory(saved, row, "", false);
    expect(ledgerView({ ...data, $ledgerRules: reset })!.groups[0]!.category).toBe("groceries");
  });

  it("accepts localized budget input but does not relabel an unrelated currency", () => {
    const view = ledgerView(build(nov)!.initialState)!;
    expect(budgetInput("1 120,75 €", view)).toBe(112075);
    expect(budgetInput("$120", view)).toBeNull();
    expect(budgetInput("12,345", view)).toBeNull();
    expect(budgetInput("-20", view)).toBeNull();
    expect(budgetInput("0", view)).toBe(0);
    expect(budgetInput("", view)).toBe(-1);
  });

  it("keeps legitimate repeated payments but counts overlapping exports only once", () => {
    const base = "Date;Libellé;Montant EUR\n2026-09-11;Train;-9\n2026-09-11;Train;-9";
    const original = build(base)!;
    expect(original.addedCount).toBe(2);
    expect(build(base, original.initialState)).toMatchObject({ addedCount: 0, initialState: original.initialState });
    const overlap = build("Date;Libellé;Montant EUR\n2026-09-11;TRAIN;-9,00\n2026-09-10;Tram;-2", original.initialState)!;
    expect(overlap.addedCount).toBe(1);
    expect(ledgerView(overlap.initialState)).toMatchObject({ net: 2000 });
  });

  it("rejects conflicting bank IDs and mixing currencies without altering a prior statement", () => {
    const base = "Date,Description,Amount,Currency,Transaction id\n2026-11-02,Groceries,-50.25,USD,TXN-5";
    const original = build(base)!.initialState;
    expect(build(nov, original)).toBeNull();
    expect(build(base.replace("50.25", "40.00"), original)).toBeNull();
    const { source, excerpts } = csv(nov);
    expect(ledgerIssue(source, excerpts, "", original)).toContain("USD");
    expect(ledgerView(original)).toMatchObject({ net: 5025 });
  });

  it("does not compare non-adjacent months, supports year boundaries and refuses impossible totals", () => {
    const previous = build(nov)!;
    const jan = build("Date;Libellé;Montant EUR\n2027-01-03;Métro;-5", previous.initialState)!;
    expect(ledgerView(jan.initialState)).toMatchObject({ net: 500, delta: null });
    const all = build(dec, jan.initialState)!;
    expect(ledgerView({ ...all.initialState, $ledgerMonth: "2027-01" })).toMatchObject({ net: 500, delta: -6450 });
    expect(ledgerView({ ...all.initialState, $ledger: ["malformed"] })).toBeNull();
    expect(ledgerSummary({})).toBe("");
  });

  it("requires a sign convention before treating only-positive amounts as spending", () => {
    const state = build("Date;Libellé;Montant\n2026-11-01;Train;27")!.initialState;
    expect(ledgerView(state)).toMatchObject({ needsDirection: true, currency: "", net: null });
    expect(ledgerView({ ...state, $ledgerDirection: "in" })).toMatchObject({ net: 0, credits: 2700 });
    expect(ledgerView({ ...state, $ledgerDirection: "out" })).toMatchObject({ net: 2700, credits: 0 });
  });

  it("remembers corrected categories on an unsigned export after confirming its sign", () => {
    const state = { ...build("Date;Libellé;Montant\n2026-11-01;Comptoir;27")!.initialState, $ledgerDirection: "out" };
    const entry = ledgerView(state)!.groups[0]!.entries[0]!;
    const corrected = { ...state, $ledgerRules: setCategory([], entry, "dining", true) };
    expect(ledgerView(corrected)!.groups[0]?.category).toBe("dining");
    const next = build("Date;Libellé;Montant\n2026-12-03;Comptoir;16", corrected)!.initialState;
    expect(ledgerView(next)!.groups[0]).toMatchObject({ category: "dining", net: 1600, delta: -1100 });
  });

  it("does not merge separate same-day withdrawals when only the category distinguishes them", () => {
    const first = build("Date;Catégorie;Montant EUR\n2026-11-01;Transport;-20")!;
    const second = build("Date;Catégorie;Montant EUR\n2026-11-01;Logement;-20", first.initialState)!;
    expect(ledgerView(second.initialState)).toMatchObject({ net: 4000 });
  });
});
