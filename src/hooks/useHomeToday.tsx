import { useMemo, type ReactNode } from "react";
import { ExampleMorningLink, TodayHeader } from "@/components/studio/TodayHeader";
import { exampleMorning } from "@/engine/exampleSpaces";
import { workspaceInk } from "@/openui/workspaceInk";
import { localToday } from "@/day/clock";
import { ledgerView } from "@/ledger/model";
import { ignoredBillKeys } from "@/ledger/recurring";
import { safeToSpend } from "@/ledger/safeToSpend";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { useToday, type TodayBill, type TodaySession } from "./useToday";

interface HomeTodaySession extends TodaySession {
  selectWorkspace: (id: string) => void;
  openLocalSurface: (opts: { scenarioId: string; title: string; code: string; state?: Record<string, unknown>; localOnly?: boolean }) => string;
  openNewHome: () => void;
}

/** The most recent personal ledger answers the money clause and the bills due soon. */
function ledgerFacts(workspaces: readonly SavedWorkspace[], today: string) {
  const ledger = [...workspaces].filter(ws => ws.code.includes("MonthlyLedger(") && !ws.run && ws.status !== "locked")
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const view = ledger ? ledgerView(ledger.state) : null;
  if (!ledger || !view || !view.currency) return { money: null, bills: [] as TodayBill[] };
  const rules = Array.isArray(ledger.state.$ledgerRules) ? ledger.state.$ledgerRules.filter((r): r is string => typeof r === "string") : [];
  const safe = safeToSpend(view, ledger.state.$ledgerPlans, [...ignoredBillKeys(rules)], today);
  const money = safe.state === "ok" ? { workspaceId: ledger.id, allowanceCents: safe.allowanceCents, currency: view.currency, state: safe.state } : null;
  const bills = safe.bills.filter(bill => !bill.ignored)
    .map(bill => ({ workspaceId: ledger.id, label: bill.label, cents: bill.cents, day: bill.day, currency: view.currency }));
  return { money, bills };
}

/** Morning briefing for the returning home, and the example invitation for a first run. */
export function useHomeToday(session: HomeTodaySession, lang: "fr" | "en"): { header: ReactNode; example: ReactNode } {
  const today = localToday();
  const facts = useMemo(() => ledgerFacts(session.workspaces, today), [session.workspaces, today]);
  const controller = useToday(session, lang, facts);
  const inks = useMemo(() => new Map(session.workspaces.map(ws => [ws.id, workspaceInk(ws)])), [session.workspaces]);
  const header = (
    <TodayHeader digest={controller.digest} date={controller.date} lang={lang} reducedMotion={controller.reducedMotion}
      onOpen={session.selectWorkspace} onCarry={controller.carryLoop} onUndoCarry={controller.undoLoop}
      inkFor={(id) => inks.get(id) ?? "steel"} />
  );
  const example = (
    <ExampleMorningLink lang={lang} onClick={() => {
      // Three synthetic spaces, then back home so the briefing they produce is what the visitor sees.
      for (const space of exampleMorning(lang)) session.openLocalSurface(space);
      session.openNewHome();
    }} />
  );
  return { header, example };
}
