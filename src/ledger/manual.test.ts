import { describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { formaLibrary } from "@/openui/library";
import { readCsvSource } from "@/context/sources/csvReader";
import { buildEmptyLedger, buildLedgerProgram, ledgerSummary } from "./program";
import { decodeLedger } from "./batches";
import { ledgerView, resolveDuplicate } from "./model";
import { parseLedgerChange } from "./change";
import { changeMonth, removeExpense, saveExpense } from "./manual";

const now = new Date(2026, 11, 1, 0, 5);

describe("personal ledger starter", () => {
  it.each(["fr", "en"] as const)("opens a live %s month in local time with no invented transactions or budget", lang => {
    const { initialState, title, code } = buildEmptyLedger(lang, now);
    const parsed = createParser(formaLibrary.toJSONSchema(), formaLibrary.root).parse(code);
    expect(parsed.meta).toMatchObject({ errors: [], unresolved: [], orphaned: [], incomplete: false });
    expect(title).toBe(lang === "fr" ? "Mes comptes du mois" : "Monthly spending");
    expect(decodeLedger(initialState.$ledger)?.rows).toEqual([]);
    expect(ledgerView(initialState)).toMatchObject({ lang, month: "2026-12", net: 0, budget: -1, groups: [], delta: null });
    expect(code).not.toContain("2026-12");
  });
  it("can preview an initial budget using plain language before adding an expense", () => {
    const { initialState } = buildEmptyLedger("fr", now);
    const change = parseLedgerChange("Fixe mon budget à 600 €", initialState);
    expect(change?.changes.$ledgerBudget).toBe(60000);
    expect(change?.changes.$ledgerCurrency).toBe("EUR");
    expect(ledgerView({ ...initialState, ...change?.changes })).toMatchObject({ budget: 60000, left: 60000 });
  });
  it("supports entering the next month by command even when still blank", () => {
    const { initialState } = buildEmptyLedger("fr", now);
    expect(parseLedgerChange("Passe au mois suivant", initialState)?.changes).toEqual({ $ledgerMonth: "2027-01" });
  });
  it("takes a first CSV in its original currency without inferring one from the workspace language", () => {
    const { initialState } = buildEmptyLedger("fr", now);
    const { source, excerpts } = readCsvSource({
      ownerWorkspaceId: "draft", title: "Test.csv", sizeBytes: 40,
      rawText: "Date,Description,Amount USD\n2026-11-02,Train,-20",
    });
    const data = buildLedgerProgram(source, excerpts, "", initialState)!;
    expect(ledgerView(data.initialState)).toMatchObject({ month: "2026-11", net: 2000, currency: "USD", lang: "fr" });
  });
});

const initial = buildEmptyLedger("fr", now).initialState;
const expense = { date: "2026-12-17", cents: 2450, currency: "EUR", category: "groceries" } as const;
const first = () => {
  const saved = saveExpense(initial.$ledger, expense);
  if (saved.status !== "ok") throw new Error("Missing expense");
  return { ...initial, $ledger: saved.batches, $ledgerBudget: 6000 };
};
const statement = (amount: string) => {
  const rawText = `Date;Libellé;Montant EUR\n17/12/2026;CANARY;${amount}\n18/12/2026;Train;-15`;
  return readCsvSource({ ownerWorkspaceId: "draft", title: "Test.csv", sizeBytes: rawText.length, rawText });
};

describe("daily manual spending", () => {
  it("adds a real debit, edits it, and removes only that entry after a reload", () => {
    const saved = first();
    expect(ledgerView(saved)).toMatchObject({ net: 2450, left: 3550, groups: [{ category: "groceries" }] });
    const row = ledgerView(saved)!.groups[0]!.entries[0]!;
    const edited = saveExpense(saved.$ledger, { ...expense, row: row.row, cents: 3500, category: "housing" });
    if (edited.status !== "ok") throw new Error("Cannot edit");
    const next = JSON.parse(JSON.stringify({ ...saved, $ledger: edited.batches })) as Record<string, unknown>;
    expect(ledgerView(next)).toMatchObject({ net: 3500, left: 2500, groups: [{ category: "housing" }] });
    const cleared = removeExpense(edited.batches, row.row);
    expect(ledgerView({ ...next, $ledger: cleared })).toMatchObject({ net: 0, left: 6000, groups: [] });
    expect(ledgerView(initial)?.net).toBe(0);
  });
  it("continues across the year boundary without inventing spending for the new month", () => {
    expect(changeMonth("2026-12", 1)).toBe("2027-01");
    expect(changeMonth("2027-01", -1)).toBe("2026-12");
    const nextMonth = { ...first(), $ledgerMonth: "2027-01" };
    expect(ledgerView(nextMonth)).toMatchObject({ net: 0, left: 6000, previousNet: null, delta: null, groups: [] });
    const result = saveExpense(nextMonth.$ledger, { ...expense, date: "2027-01-03", cents: 1200 });
    if (result.status !== "ok") throw new Error("Cannot add a new month");
    expect(ledgerView({ ...nextMonth, $ledger: result.batches })).toMatchObject({ net: 1200, left: 4800, delta: -1250 });
  });
  it.each([{ cents: 0 }, { cents: -100 }, { cents: 12.5 }, { cents: Number.NaN }, { date: "2026-02-29" },
    { date: "not-a-date" }, { row: 25 }, { currency: "USD" }, { category: "transfer" as const }])("rejects invalid manual rows", fields => {
    expect(saveExpense(first().$ledger, { ...expense, ...fields }).status).toBe("invalid");
  });
  it("prompts before intentionally repeating the same amount on one day", () => {
    const saved = first();
    expect(saveExpense(saved.$ledger, expense).status).toBe("duplicate");
    const repeated = saveExpense(saved.$ledger, expense, true);
    if (repeated.status !== "ok") throw new Error("Missing deliberate repeat");
    expect(ledgerView({ ...saved, $ledger: repeated.batches })).toMatchObject({ net: 4900, left: 1100 });
    expect(saveExpense(repeated.batches, { ...expense, row: repeated.row, category: "other" }).status).toBe("ok");
  });
  it("imports a statement alongside the manual budget without retaining labels", () => {
    const { source, excerpts } = statement("-8");
    const merged = buildLedgerProgram(source, excerpts, "", first())!;
    expect(ledgerView(merged.initialState)).toMatchObject({ net: 4750, left: 1250 });
    expect(JSON.stringify(merged)).not.toContain("CANARY");
  });
  it("asks before counting a matching CSV debit and preserves a manual category on reconciliation", () => {
    const { source, excerpts } = statement("-24,50");
    const merged = buildLedgerProgram(source, excerpts, "", first())!;
    const view = ledgerView(merged.initialState)!;
    expect(view.net).toBeNull();
    expect(ledgerSummary(merged.initialState)).toContain("Doublon");
    expect(view.pending?.manual.amount).toBe(-2450);
    const same = resolveDuplicate(merged.initialState, true)!;
    expect(ledgerView(same)).toMatchObject({ net: 3950, left: 2050, pending: null });
    expect(ledgerView(same)?.groups[0]?.category).toBe("groceries");
    const distinct = resolveDuplicate(merged.initialState, false)!;
    expect(ledgerView(distinct)).toMatchObject({ net: 6400, left: -400, pending: null });
    expect(buildLedgerProgram(source, excerpts, "", same)?.addedCount).toBe(0);
    expect(buildLedgerProgram(source, excerpts, "", distinct)?.addedCount).toBe(0);
  });
  it("keeps a bank category when matching an uncategorized cash entry", () => {
    const rawText = "Date;Libellé;Montant EUR;Catégorie\n17/12/2026;Métro;-24,50;Transport";
    const { source, excerpts } = readCsvSource({ ownerWorkspaceId: "draft", title: "Test.csv", rawText, sizeBytes: rawText.length });
    const cash = saveExpense(initial.$ledger, { ...expense, category: "other" });
    if (cash.status !== "ok") throw new Error("Missing expense");
    const merged = buildLedgerProgram(source, excerpts, "", { ...initial, $ledger: cash.batches })!;
    const same = resolveDuplicate(merged.initialState, true)!;
    expect(ledgerView(same)?.groups[0]?.category).toBe("transport");
  });
  it("flags another manual entry after a previous match was settled", () => {
    const { source, excerpts } = statement("-24,50");
    const merged = buildLedgerProgram(source, excerpts, "", first())!;
    const same = resolveDuplicate(merged.initialState, true)!;
    const another = saveExpense(same.$ledger, expense);
    if (another.status !== "ok") throw new Error("Cannot add a manual entry");
    expect(ledgerView({ ...same, $ledger: another.batches })?.pending).toBeTruthy();
  });
  it("does not reuse approval for a deleted expense", () => {
    const { source, excerpts } = statement("-24,50");
    const merged = buildLedgerProgram(source, excerpts, "", first())!;
    const distinct = resolveDuplicate(merged.initialState, false)!;
    const deleted = removeExpense(distinct.$ledger, ledgerView(merged.initialState)!.pending!.manual.row);
    const another = saveExpense(deleted, expense);
    if (another.status !== "ok") throw new Error("Cannot add a manual entry");
    expect(ledgerView({ ...distinct, $ledger: another.batches })?.pending).toBeTruthy();
  });
  it("confirms decisions for the individual bank row when a later file adds another candidate", () => {
    const { source, excerpts } = statement("-24,50");
    const data = buildLedgerProgram(source, excerpts, "", first())!;
    const distinct = resolveDuplicate(data.initialState, false)!;
    const rawText = "Date;Libellé;Montant EUR\n17/12/2026;Cafe;-24,50";
    const next = readCsvSource({ ownerWorkspaceId: "draft", title: "Next.csv", sizeBytes: rawText.length, rawText });
    const merged = buildLedgerProgram(next.source, next.excerpts, "", distinct)!;
    expect(ledgerView(merged.initialState)?.pending?.imported.sourceId).toBe(next.source.id);
    const final = resolveDuplicate(merged.initialState, false)!;
    expect(ledgerView(final)).toMatchObject({ net: 8850, pending: null });
  });
});
