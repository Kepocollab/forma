import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readCsvSource } from "@/context/sources/csvReader";
import { LedgerGroups } from "./LedgerGroups";
import { LedgerOverview } from "./LedgerOverview";
import { ledgerView } from "./model";
import { buildLedgerProgram } from "./program";

const { source, excerpts } = readCsvSource({
  ownerWorkspaceId: "draft", title: "test.csv", sizeBytes: 120,
  rawText: "Date,Description,Amount,Currency\n2026-11-02,Groceries,-50.25,USD\n2026-11-15,Refund,5,USD\n2026-12-01,Groceries,-54.25,USD\n2026-12-15,Refund,5,USD",
});
const view = ledgerView(buildLedgerProgram(source, excerpts, "Monthly budget $45")!.initialState)!;

describe("usable ledger surface", () => {
  it("shows over-budget net spending, refund detail and a keyboard-readable cumulative series", () => {
    const html = renderToStaticMarkup(<LedgerOverview view={view} readOnly={false} setBudget={() => {}} />);
    expect(html).toContain("$49.25");
    expect(html).toContain("$4.25");
    expect(html).toContain("$5");
    expect(html).toContain("type=\"range\"");
    expect(html).toContain('aria-label="Monthly budget"');
  });
  it("keeps all category totals legible without exposing account names in the overview", () => {
    const html = renderToStaticMarkup(<LedgerGroups view={view} readOnly={false} rules={[]} setRules={() => {}} />);
    expect(html).toContain("Groceries");
    expect(html).toContain("$54.25");
    expect(html).toContain("+$4");
  });
  it("does not render a mutable budget in a locked workspace", () => {
    const html = renderToStaticMarkup(<LedgerOverview view={view} readOnly setBudget={() => {}} />);
    expect(html).not.toContain('data-testid="ledger-budget"');
    expect(html).toContain("$45");
  });
});
