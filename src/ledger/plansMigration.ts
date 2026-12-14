import type { SavedWorkspace } from "@/engine/workspaceSanitize";

const CALL = /MonthlyLedger\(([^()\n]*\$ledgerCurrency)\)/;
const DECLARED = /^[ \t]*\$ledgerPlans[ \t]*=/m;

/** Ledgers saved before planned purchases existed gain an empty, persisted `$ledgerPlans`. */
export function migrateLedgerPlans(workspace: SavedWorkspace): SavedWorkspace {
  const { code, state } = workspace;
  if (!CALL.test(code) || code.includes("$ledgerPlans)")) return workspace;
  const call = code.replace(CALL, "MonthlyLedger($1, $ledgerPlans)");
  const next = DECLARED.test(call) ? call : `$ledgerPlans = []\n${call}`;
  const plans = Array.isArray(state.$ledgerPlans) ? state.$ledgerPlans : [];
  return { ...workspace, code: next, state: { ...state, $ledgerPlans: plans } };
}
