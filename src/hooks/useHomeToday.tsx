import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { SampleBanner } from "@/components/studio/SampleBanner";
import { ExampleMorningLink, TodayHeader } from "@/components/studio/TodayHeader";
import {
  SAMPLE_IDS, exampleMorning, isHiddenSampleHelperId, isSampleDismissed, isSampleWorkspaceId, markSampleDismissed,
  onlyHiddenSamplesRemain,
} from "@/engine/exampleSpaces";
import type { OpenLoop } from "@/engine/todayDigest";
import { carryableTasks, taskKey } from "@/day/carryOver";
import { readDay, tasksText } from "@/day/program";
import { workspaceInk } from "@/openui/workspaceInk";
import { localToday } from "@/day/clock";
import { ledgerView } from "@/ledger/model";
import { ignoredBillKeys } from "@/ledger/recurring";
import { safeToSpend } from "@/ledger/safeToSpend";
import { readLocalWorkspaceMirror, type SavedWorkspace } from "@/engine/workspaceStore";
import { useToday, type TodayBill, type TodaySession } from "./useToday";

interface HomeTodaySession extends TodaySession {
  selectWorkspace: (id: string) => void;
  openLocalSurface: (opts: { id?: string; scenarioId: string; title: string; code: string; state?: Record<string, unknown>; localOnly?: boolean }) => string;
  openNewHome: () => void;
  removeWorkspace: (id: string) => void;
  notify: (message: string, undoable?: boolean) => void;
  /** Persists an exact workspace revision, then shows it (the host returns home next). */
  restoreCopy: (item: SavedWorkspace) => void;
}

interface CarriedSample {
  target: SavedWorkspace;
  source: SavedWorkspace;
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

/**
 * Moves yesterday's unfinished tasks into the visible today plan and takes
 * them out of the hidden helper, so the card the visitor sees is the one that
 * actually changed. Both revisions are saved, and the caller keeps the
 * previous pair for the inline Undo.
 */
function mergeCarry(target: SavedWorkspace, source: SavedWorkspace): CarriedSample | null {
  const plan = readDay(target.state);
  const past = readDay(source.state);
  if (!plan.date || !past.date || past.date >= plan.date || plan.date !== localToday()) return null;
  const pending = carryableTasks(past, plan.tasks);
  if (!pending.length) return null;
  const moved = new Set(pending.map((task) => taskKey(task.label)));
  const left = past.tasks.filter((task) => !moved.has(taskKey(task.label)));
  const updatedAt = Date.now();
  return {
    target: { ...target, state: { ...target.state, $dayTasks: tasksText([...plan.tasks, ...pending], plan.draft) }, updatedAt },
    source: { ...source, state: { ...source.state, $dayTasks: tasksText(left, past.draft) }, updatedAt },
  };
}

/** Morning briefing for the returning home, and the example invitation for a first run. */
export function useHomeToday(session: HomeTodaySession, lang: "fr" | "en"): { header: ReactNode; example: ReactNode } {
  const today = localToday();
  const facts = useMemo(() => ledgerFacts(session.workspaces, today), [session.workspaces, today]);
  const controller = useToday(session, lang, facts);
  const inks = useMemo(() => new Map(session.workspaces.map(ws => [ws.id, workspaceInk(ws)])), [session.workspaces]);
  const seeded = useRef(false);
  const carried = useRef<CarriedSample | null>(null);

  function seedSpaces() {
    // Written last leads the grid: Today is the first card, yesterday stays hidden.
    for (const space of exampleMorning(lang).reverse()) session.openLocalSurface(space);
    session.openNewHome();
  }

  function seedMorning() {
    markSampleDismissed(false);
    carried.current = null;
    seedSpaces();
  }

  // First visit only: seed before first paint so Home opens directly on the desk with 0 CLS.
  useLayoutEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    if (isSampleDismissed()) return;
    if (session.workspaces.length > 0 || readLocalWorkspaceMirror().length > 0) return;
    if (typeof window === "undefined" || window.location.hash.includes("forma=")) return;
    seedSpaces();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearSampleMorning() {
    markSampleDismissed(true);
    carried.current = null;
    const samples = session.workspaces.filter((ws) => isSampleWorkspaceId(ws.id));
    for (const sample of samples) session.removeWorkspace(sample.id);
    const left = samples.some((sample) => session.currentWorkspace(sample.id));
    session.openNewHome();
    if (!left) session.notify(lang === "fr" ? "Aperçu effacé · Prêt à commencer" : "Sample cleared · Ready to start");
  }

  // Deleting the three visible cards one by one leaves yesterday's hidden helper alone:
  // the grid is empty but Home still counts a card. Retire it so the blank desk is real.
  const orphanedHelper = onlyHiddenSamplesRemain(session.workspaces);
  useEffect(() => {
    if (!orphanedHelper) return;
    markSampleDismissed(true);
    carried.current = null;
    let cleared = true;
    for (const ws of session.workspaces) {
      if (!isHiddenSampleHelperId(ws.id)) continue;
      session.removeWorkspace(ws.id);
      if (session.currentWorkspace(ws.id)) cleared = false;
    }
    if (cleared) session.notify(lang === "fr" ? "Aperçu effacé · Prêt à commencer" : "Sample cleared · Ready to start");
    // Only the boolean matters: it flips once, then the helper is gone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orphanedHelper]);

  /** A sample carry lands in Today itself; anything else keeps the engine path. */
  function carry(loop: OpenLoop): boolean {
    const source = session.currentWorkspace(loop.workspaceId);
    const target = session.workspaces.find((ws) => ws.id === SAMPLE_IDS.today);
    if (loop.kind !== "carry" || !source || !target || source.id === target.id || !isSampleWorkspaceId(source.id)) {
      return controller.carryLoop(loop);
    }
    if (target.status === "locked" || target.run || source.status === "locked" || source.run) {
      return controller.carryLoop(loop);
    }
    const merged = mergeCarry(target, source);
    if (!merged) return controller.carryLoop(loop);
    carried.current = { target, source };
    session.restoreCopy(merged.target);
    session.restoreCopy(merged.source);
    session.openNewHome();
    return true;
  }

  function undoCarry(workspaceId: string): boolean {
    const pending = carried.current;
    if (!pending || pending.source.id !== workspaceId) return controller.undoLoop(workspaceId);
    carried.current = null;
    session.restoreCopy(pending.target);
    session.restoreCopy(pending.source);
    session.openNewHome();
    return true;
  }

  const hasSampleSpaces = session.workspaces.some((ws) => isSampleWorkspaceId(ws.id));
  const header = (
    <TodayHeader digest={controller.digest} date={controller.date} lang={lang} reducedMotion={controller.reducedMotion}
      sampleBanner={hasSampleSpaces ? <SampleBanner lang={lang} onClear={clearSampleMorning} /> : undefined}
      onOpen={session.selectWorkspace} onCarry={carry} onUndoCarry={undoCarry}
      inkFor={(id) => inks.get(id) ?? "steel"} />
  );
  const example = <ExampleMorningLink lang={lang} onClick={seedMorning} />;
  return { header, example };
}
