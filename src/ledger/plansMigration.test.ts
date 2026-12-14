import { createParser } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { buildEmptyLedger } from "./program";
import { migrateLedgerPlans } from "./plansMigration";
import type { SavedWorkspace } from "@/engine/workspaceSanitize";

const legacyCode = [
  "$ledger = []", '$ledgerMonth = ""', "$ledgerBudget = -1", "$ledgerRules = []",
  '$ledgerDirection = ""', '$ledgerCurrency = ""', "root = Surface([statement])",
  'statement = MonthlyLedger("en", $ledger, $ledgerMonth, $ledgerBudget, $ledgerRules, $ledgerDirection, $ledgerCurrency)',
].join("\n");

const ws = (code: string, state: Record<string, unknown> = {}): SavedWorkspace =>
  ({ id: "w", scenarioId: "ledger", title: "Monthly spending", code, state, patchCount: 0, updatedAt: 1 });

describe("migrateLedgerPlans", () => {
  it("adds a persisted empty plans binding to legacy ledgers", () => {
    const out = migrateLedgerPlans(ws(legacyCode, { $ledgerBudget: 120000 }));
    expect(out.code).toContain("$ledgerCurrency, $ledgerPlans)");
    expect(out.code.match(/\$ledgerPlans = \[\]/g)).toHaveLength(1);
    expect(out.state).toEqual({ $ledgerBudget: 120000, $ledgerPlans: [] });
  });
  it("is idempotent and leaves other tools alone", () => {
    const once = migrateLedgerPlans(ws(legacyCode));
    expect(migrateLedgerPlans(once)).toBe(once);
    const other = ws('root = Surface([d])\nd = DayPlanner("en")');
    expect(migrateLedgerPlans(other)).toBe(other);
  });
  it("new and migrated ledgers parse with zero errors", () => {
    const parser = createParser(formaLibrary.toJSONSchema());
    for (const code of [buildEmptyLedger("en").code, buildEmptyLedger("fr").code, migrateLedgerPlans(ws(legacyCode)).code]) {
      const result = parser.parse(code);
      expect(result.meta.errors ?? []).toEqual([]);
      expect(code).toContain("$ledgerPlans)");
    }
  });
});
