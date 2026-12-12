import { describe, expect, it } from "vitest";
import { readCsvSource } from "@/context/sources/csvReader";
import { buildLedgerProgram, parseLedgerChange } from "./index";

const state = (rawText: string, prompt: string) => {
  const { source, excerpts } = readCsvSource({ ownerWorkspaceId: "draft", rawText, sizeBytes: rawText.length, title: "test.csv" });
  return buildLedgerProgram(source, excerpts, prompt)!.initialState;
};
const fr = state("Date;Libellé;Montant EUR\n2025-11-02;Train;-15\n2026-11-03;Bus;-5\n2026-12-01;Tram;-18\n2027-01-08;Train;-10", "Mon budget est de 100 €");
const en = state("Date,Description,Amount USD\n2026-11-03,Train,-15\n2026-12-11,Food,-25", "My budget is $95");

describe("natural adjustments to an imported ledger", () => {
  it.each([
    ["Passer mon budget à 120 €", 12000],
    ["Fixe mon budget mensuel à 1 200,50 euros.", 120050],
    ["Plafond = 75,30 EUR", 7530],
    ["Augmente mon budget de 20 €", 12000],
    ["Baisse mon budget de 14,50 euros", 8550],
    ["Réduis mon budget à 80 €", 8000],
    ["Budget 0 €", 0],
  ] as const)("turns %s into a cents-only preview without mutation", (prompt, cents) => {
    const proposal = parseLedgerChange(prompt, fr);
    expect(proposal?.changes).toEqual({ $ledgerBudget: cents });
    expect(proposal?.summary).toContain("€");
    expect(fr.$ledgerBudget).toBe(10000);
  });
  it("reports the new budget and remaining amount even when a period comparison is visible", () => {
    const proposal = parseLedgerChange("passer mon budget à 120 €", fr)!;
    expect(proposal.summary).toContain("120");
    expect(proposal.summary).toContain("110");
  });
  it("preserves the account currency, supports English commands and exact decimal amounts", () => {
    expect(parseLedgerChange("Set monthly budget to $1,200.20", en)?.changes).toEqual({ $ledgerBudget: 120020 });
    expect(parseLedgerChange("Reduce my budget by $5", en)?.changes).toEqual({ $ledgerBudget: 9000 });
    expect(parseLedgerChange("Show me November", en)?.changes).toEqual({ $ledgerMonth: "2026-11" });
  });

  it.each([
    ["Montre novembre 2026", "2026-11"],
    ["Reviens sur décembre", "2026-12"],
    ["Afficher le mois précédent", "2026-12"],
    ["Voir 11/2025", "2025-11"],
    ["Montre le relevé 2026-12", "2026-12"],
    ["Déc. 2026", "2026-12"],
  ] as const)("switches to an unambiguous available month for %s", (text, month) => {
    expect(parseLedgerChange(text, fr)?.changes).toEqual({ $ledgerMonth: month });
  });

  it("previews a month change and budget together", () => {
    const result = parseLedgerChange("Montre décembre et passe mon budget à 120 €.", fr)!;
    expect(result.changes).toEqual({ $ledgerMonth: "2026-12", $ledgerBudget: 12000 });
    expect(result.summary).toContain("102");
  });

  it("uses the same amount and currency conventions at import and on follow-ups", () => {
    const raw = "Date;Libellé;Montant EUR\n2026-11-02;Train;-15";
    expect(state(raw, "Fixe le budget mensuel à 120,50 euros").$ledgerBudget).toBe(12050);
    expect(parseLedgerChange("Montre le relevé de décembre avec un budget de 120 euros", fr)?.changes)
      .toEqual({ $ledgerMonth: "2026-12", $ledgerBudget: 12000 });
    expect(parseLedgerChange("Mon budget à 120 CHF", fr)).toBeNull();
    expect(parseLedgerChange("Mon budget JPY 120", fr)).toBeNull();
    expect(parseLedgerChange("Mon budget à 120 yens", fr)).toBeNull();
  });
  it("ignores a budget question without an edit, including difference requests", () => {
    expect(parseLedgerChange("Est-ce que mon budget de 180 € est tenable ?", fr)).toBeNull();
    expect(parseLedgerChange("How far over my budget of $150 am I?", en)).toBeNull();
  });

  it.each([
    "Passe mon budget à 120 dollars", "Mon budget est de 35 USD", "Budget £15", "Budget 15 JPY",
    "Budget 15,250", "Budget 2.3.4", "Budget 100", "Mon budget à -2", "Augmente mon budget de 10 %",
    "Ne passe pas mon budget à 200 €", "Budget 40 ou 120 €", "Baisse mon budget de 200 €",
    "Montre novembre", "Montre octobre 2026", "Montre décembre 2027 avec un budget de 120 euros",
    "Novembre 2026 et décembre 2026", "Montre le mois suivant", "Combien ai-je dépensé ?",
  ])("rejects ambiguous, unsupported, duplicate or unsafe changes for %s", prompt => {
    expect(parseLedgerChange(prompt, fr)).toBeNull();
  });
  it("declines missing state", () => {
    expect(parseLedgerChange("Budget 200", {})).toBeNull();
  });
});
