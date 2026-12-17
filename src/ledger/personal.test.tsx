import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readCsvSource } from "@/context/sources/csvReader";
import { PersonalLedger } from "./PersonalLedger";
import { buildEmptyLedger, buildLedgerProgram } from "./program";
import { entryDay, saveExpense } from "./manual";
import { ledgerView } from "./model";

const state = buildEmptyLedger("fr", new Date(2026, 11, 12)).initialState;
const saved = saveExpense(state.$ledger, { date: "2026-12-12", cents: 1290, category: "dining", currency: "EUR" });
if (saved.status !== "ok") throw new Error("Missing test debit");
const active = { ...state, $ledger: saved.batches };

function render(data: Record<string, unknown>, readOnly = false) {
  const view = ledgerView(data)!;
  return renderToStaticMarkup(
    <PersonalLedger view={view} readOnly={readOnly} batches={data.$ledger as string[]} rules={[]}
      plans={[]} today="2026-12-14"
      setBatches={() => {}} setMonth={() => {}} setRules={() => {}} setPlans={() => {}}
      setCurrency={() => {}} setBudget={() => {}} />,
  );
}

describe("first opening and return", () => {
  it("opens on the safe-to-spend screen with quick expense entry", () => {
    const html = render(state);
    expect(html).toContain('data-testid="ledger-quick"');
    expect(html).toContain('aria-label="Montant rapide"');
    expect(html).toContain("Ajouter ce montant");
    expect(html).toContain('aria-label="Budget mensuel"');
    expect(html).toContain("restent sur cet appareil");
    expect(html).not.toContain('aria-label="Montant"');
    expect(html).not.toContain("Cumul par jour");
  });
  it("uses today's local date for the selected month only", () => {
    const date = new Date(2026, 11, 26, 0, 3);
    expect(entryDay("2026-12", date)).toBe("2026-12-26");
    expect(entryDay("2027-01", date)).toBe("2027-01-01");
  });
  it("exposes a direct edit after the first real expense and no editable inputs when locked", () => {
    const current = render(active);
    expect(current).toContain("12,90");
    expect(current).toContain("Modifier la dépense");
    const locked = render(active, true);
    expect(locked).not.toContain("Modifier la dépense");
    expect(locked).not.toContain('data-testid="ledger-quick"');
    expect(locked).not.toContain("Ajouter ce montant");
    expect(locked).not.toContain("ledger-budget");
    expect(locked).toContain("12,90");
  });
  it("asks the user to reconcile a potential duplicate before showing any new total", () => {
    const { source, excerpts } = readCsvSource({
      ownerWorkspaceId: "draft", title: "Test.csv", sizeBytes: 40,
      rawText: "Date;Libellé;Montant EUR\n2026-12-12;Dîner;-12,90",
    });
    const combined = buildLedgerProgram(source, excerpts, "", active)!.initialState;
    const html = render(combined);
    expect(html).toContain("Une seule dépense");
    expect(html).toContain("Deux dépenses");
    expect(html).not.toContain("25,80");
    expect(render(combined, true)).not.toContain("Deux dépenses");
  });
});
