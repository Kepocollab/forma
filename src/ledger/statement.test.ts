import { describe, expect, it } from "vitest";
import { readCsvSource, updateCsvSelectedColumns } from "@/context/sources/csvReader";
import { isLedgerSource, ledgerRowLabel, readStatement } from "./statement";

const csv = (rawText: string) => readCsvSource({ ownerWorkspaceId: "draft", rawText, sizeBytes: rawText.length, title: "data.csv" });
const read = (text: string) => {
  const { source, excerpts } = csv(text);
  return readStatement(source, excerpts);
};

describe("bank statement detection", () => {
  it.each([
    "Date;Libellé;Montant EUR\n01/11/2026;Crèmerie;-40,50",
    "Date,Description,Amount,Currency\n2026-11-02,Groceries,-50.25,USD",
    "Date d'opération;Libellé opération;Débit;Crédit\n02/03/2026;Boulangerie;5;",
  ])("detects signed and split account exports", (raw) => {
    const { source, excerpts } = csv(raw);
    expect(isLedgerSource(source, excerpts)).toBe(true);
    expect(readStatement(source, excerpts)).toHaveProperty("rows");
  });

  it.each([
    "Prestataire;Impression EUR;Livraison EUR;Délai jours\nOrbe;216;15;4",
    "Date;Activité;Durée;Montant EUR\n01/11/2026;Course;60;5,40",
    "Date;Fournisseur;Montant EUR;Délai jours\n01/11/2026;Orbe;216;4",
    "Date;Objectif;Réalisé\n2026-12-01;24;19",
  ])("does not claim quotes, exercise logs or generic workbooks", (raw) => {
    const { source, excerpts } = csv(raw);
    expect(isLedgerSource(source, excerpts)).toBe(false);
    expect(readStatement(source, excerpts)).not.toHaveProperty("rows");
  });

  it("protects the original while never reading excluded columns", () => {
    const { source, excerpts } = csv("Date;Libellé;Montant;Privé\n2026-05-01;Canary;-5;SENSITIVE");
    const noLabel = [updateCsvSelectedColumns(source, excerpts[0]!, [0, 2])];
    expect(isLedgerSource(source, noLabel)).toBe(true);
    expect(ledgerRowLabel(source, noLabel, 0)).toBeUndefined();
    expect(ledgerRowLabel(source, excerpts, 0)).toBe("Canary");
    expect(readStatement(source, noLabel)).toMatchObject({ rows: [{ merchant: "", category: "other" }] });
    const noAmount = [updateCsvSelectedColumns(source, excerpts[0]!, [0, 1])];
    expect(isLedgerSource(source, noAmount)).toBe(true);
    expect(readStatement(source, noAmount)).toHaveProperty("issue");
    expect(readStatement(source, [])).toHaveProperty("issue");
    expect(readStatement(source, excerpts.map(e => ({ ...e, selected: false })))).toHaveProperty("issue");
    expect(ledgerRowLabel({ ...source, availability: "detached" }, excerpts, 0)).toBeUndefined();
    expect(readStatement({ ...source, availability: "detached" }, excerpts)).toHaveProperty("issue");
  });

  it("flags an incomplete account file and never guesses a missing amount", () => {
    const { source, excerpts } = csv("Date;Libellé;Montant EUR\n01/11/2026;Boulangerie;");
    expect(isLedgerSource(source, excerpts)).toBe(true);
    expect(readStatement(source, excerpts)).toHaveProperty("issue", expect.stringContaining("2"));
  });

  it("recognizes incomplete bank headers defensively while allowing explicit filtered reads", () => {
    const { source, excerpts } = csv("Date;Libellé;Solde;IBAN\n01/11/2026;Crèmerie;520;HIDDEN");
    expect(isLedgerSource(source, excerpts)).toBe(true);
    expect(readStatement(source, excerpts)).toHaveProperty("issue");
  });
  it("does not infer an amount preference when two currencies are offered as separate columns", () => {
    const { source, excerpts } = csv("Date;Libellé;Montant EUR;Montant USD\n01/11/2026;Crèmerie;-40;-50");
    expect(readStatement(source, excerpts)).toHaveProperty("issue");
    expect(readStatement(source, [updateCsvSelectedColumns(source, excerpts[0]!, [0, 1, 3])]))
      .toMatchObject({ currency: "USD", rows: [{ amount: -5000 }] });
  });
});

describe("normalization in integer cents", () => {
  it("preserves explicit FR amounts, dates and credit types without persisting descriptions", () => {
    const data = read("Date;Libellé;Montant EUR;Catégorie\n01/11/2026;Crèmerie;-40,50;Courses\n11/11/2026;Métro;-20;Transport\n12/11/2026;Remboursement Métro;5;Transport\n15/11/2026;Salaire;1 200;Revenu");
    expect(data).toMatchObject({
      currency: "EUR", lang: "fr", rows: [
        { date: "2026-11-01", amount: -4050, category: "groceries" },
        { date: "2026-11-11", amount: -2000, category: "transport" },
        { date: "2026-11-12", amount: 500, kind: "refund" },
        { date: "2026-11-15", amount: 120000, kind: "credit" },
      ],
    });
    expect(JSON.stringify(data)).not.toMatch(/Crèmerie|Métro|Salaire/);
  });
  it("reads US dates, parentheses and dollar amounts without conflating income and refunds", () => {
    expect(read('Date,Description,Amount,Currency\n11/23/2026,Groceries,"($1,250.02)",USD\n2026-11-15,Refund,5,USD'))
      .toMatchObject({ currency: "USD", lang: "en", rows: [
        { date: "2026-11-23", amount: -125002 }, { amount: 500, kind: "refund" },
      ] });
  });
  it("keeps euro debit and credit columns distinct, including negative debits and a zero placeholder", () => {
    expect(read("Date;Libellé;Débit (€);Crédit (€)\n03/12/2026;Train;35,95;\n05/12/2026;Virement;0;200,10\n06/12/2026;Autre;-12;0"))
      .toMatchObject({ currency: "EUR", rows: [{ amount: -3595 }, { amount: 20010 }, { amount: -1200 }] });
  });
  it("supports positive-only expense tables and flags ambiguous positive bank values", () => {
    expect(read("Date;Libellé;Dépense EUR\n01/12/2026;Train;14")).toMatchObject({ rows: [{ amount: -1400 }] });
    expect(read("Date;Libellé;Montant EUR\n01/12/2026;Train;14")).toMatchObject({ rows: [{ kind: "unknown" }] });
  });
  it("infers one date order for the file using a later unambiguous date", () => {
    expect(read("Date,Description,Amount\n03/12/2026,Book,-7\n19/12/2026,Cinema,-12"))
      .toMatchObject({ rows: [{ date: "2026-12-03" }, { date: "2026-12-19" }] });
  });
  it("supports AU/CA dollar indicators and never mixes them with US dollars", () => {
    expect(read("Date,Description,Amount CAD\n2026-11-02,Train,$10"))
      .toMatchObject({ currency: "CAD" });
    expect(read("Date,Description,Amount CAD\n2026-11-02,Train,USD 10")).toHaveProperty("issue");
  });
  it("preserves a separately labelled positive refund alongside unsigned expenses", () => {
    expect(read("Date;Libellé;Dépense EUR\n01/11/2026;Train;27\n04/11/2026;Remboursement train;5"))
      .toMatchObject({ rows: [{ amount: -2700 }, { amount: 500, kind: "refund" }] });
  });
  it("does not mistake an all-negative spending export for reimbursements", () => {
    expect(read("Date;Libellé;Dépense EUR\n01/11/2026;Train;-27\n04/11/2026;Tram;-5"))
      .toMatchObject({ rows: [{ amount: -2700, kind: "debit" }, { amount: -500, kind: "debit" }] });
  });
  it.each([
    "Date;Libellé;Montant EUR\n29/02/2025;X;-5",
    "Date;Libellé;Montant EUR\n2026-02-01;Carte;-12,1,1",
    "Date;Libellé;Montant EUR\n2026-02-01;Carte;-12,3456",
    "Date;Libellé;Montant EUR\n2026-02-01;Carte;---",
    "Date;Libellé;Montant EUR\n2026-02-01;Carte;1e3",
    "Date;Libellé;Montant EUR\n2026-02-01;Carte;-999999999999999999",
    "Date;Libellé;Montant EUR\n2026-02-01;Carte;5 USD",
    "Date;Libellé;Montant;Devise\n2026-02-01;Foo;-10;EUR\n2026-02-03;Bar;-5;USD",
    "Date;Libellé;Débit;Crédit\n2026-02-01;Train;50;5",
    "Date,Description,Amount\n2026-11-02,TRAIN,-20,50",
    "Date;Libellé;Montant EUR\n01/11/2026;Train;-12,345",
    "Date;Libellé;Montant EUR\n02/13/2026;Train;-10\n24/12/2026;Tram;-2",
    "Date;Libellé;Montant;Devise\n2026-11-01;Train;-5;EUR\n2026-11-07;Tram;-8;",
    "Date;Libellé;Montant;Devise\n2026-11-01;Train;-5;EUR?",
    "Date;Libellé;Débit;Crédit;Montant\n2026-11-01;Train;30;;-45",
  ])("rejects malformed, ambiguous or mixed data instead of a partial total", (raw) => {
    expect(read(raw)).toHaveProperty("issue");
  });
});
