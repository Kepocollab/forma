import { Plus, Undo2 } from "lucide-react";
import { useEffect, useId, useMemo, useReducer, useRef, useState } from "react";
import { useFormaHost } from "@/openui/hostContext";
import { categoryName, displayLabel } from "./classify";
import { ExpenseForm, ExpenseSheet } from "./ExpenseForm";
import { money } from "./format";
import { LedgerGroups } from "./LedgerGroups";
import { LedgerOverview } from "./LedgerOverview";
import { removeExpense } from "./manual";
import { type LedgerRow, type LedgerView, resolveDuplicate } from "./model";
import { PaceChart } from "./PaceChart";
import { PlanChips } from "./PlanChips";
import { SafeEquation } from "./SafeEquation";
import { SafeHero } from "./SafeHero";
import { safeToSpend } from "./safeToSpend";
import type { SafeToSpend } from "./safeTypes";

interface Props {
  view: LedgerView;
  readOnly: boolean;
  batches: string[];
  rules: string[];
  plans: string[];
  today: string;
  canChooseCurrency?: boolean;
  setBatches: (values: string[]) => void;
  setRules: (values: string[]) => void;
  setPlans: (values: string[]) => void;
  setMonth: (month: string) => void;
  setBudget: (amount: number) => void;
  setCurrency: (currency: string) => void;
}

export type ExpensePanelState = { kind: "new" } | { kind: "edit"; row: LedgerRow } | null;
export type ExpensePanelAction = { type: "new" } | { type: "edit"; row: LedgerRow } | { type: "close" };

/** The expense panel opens from the secondary button or a row, and Escape/save closes it. */
export function expensePanel(_state: ExpensePanelState, action: ExpensePanelAction): ExpensePanelState {
  if (action.type === "close") return null;
  return action.type === "new" ? { kind: "new" } : { kind: "edit", row: action.row };
}

/** Collapsed summary of the details region: fixed bills and planned purchases, never a bare label. */
export function detailsHint(safe: SafeToSpend, lang: "fr" | "en"): string {
  const bills = safe.lines.find((item) => item.kind === "bills")?.count ?? 0;
  const planned = safe.plans.length + safe.nextMonthPlans.length;
  const fr = lang === "fr";
  return [
    bills > 0 ? (fr ? `${bills} facture${bills > 1 ? "s" : ""}` : `${bills} bill${bills > 1 ? "s" : ""}`) : "",
    planned > 0 ? (fr ? `${planned} achat${planned > 1 ? "s" : ""} prévu${planned > 1 ? "s" : ""}` : `${planned} planned`) : "",
  ].filter(Boolean).join(" · ");
}

function Reconciliation({ view, batches, rules, readOnly, setBatches, setRules }: Props) {
  const host = useFormaHost();
  const fr = view.lang === "fr";
  if (!view.pending) return null;
  const { manual, imported } = view.pending;
  const label = displayLabel(host?.context?.ledgerLabel?.(imported.sourceId, imported.row), imported.merchant);
  const day = new Date(`${manual.date}T00:00:00Z`).toLocaleDateString(fr ? "fr-FR" : "en-US", {
    timeZone: "UTC", day: "numeric", month: "long", year: "numeric",
  });
  function resolve(same: boolean) {
    if (readOnly) return;
    const updated = resolveDuplicate({
      $ledger: batches, $ledgerMonth: view.month, $ledgerRules: rules, $ledgerDirection: imported.kind === "unknown" ? "out" : "",
    }, same);
    if (!updated) return;
    setRules(updated.$ledgerRules);
    setBatches(updated.$ledger);
  }
  return (
    <section className="fl-match">
      <h3>{fr ? "Même dépense ?" : "Same expense?"}</h3>
      <strong>{money(-manual.amount, view)} · {day}</strong>
      <p>{fr ? "Saisie" : "Manual"} · {categoryName(manual.category, view.lang)} </p>
      <p>{fr ? "Relevé" : "Statement"} · {label || categoryName(imported.category, view.lang)}</p>
      {!readOnly && <footer>
        <button type="button" className="fl-confirm forma-press" onClick={() => resolve(true)}>{fr ? "Une seule dépense" : "One expense"}</button>
        <button type="button" className="fl-action forma-press" onClick={() => resolve(false)}>{fr ? "Deux dépenses" : "Two expenses"}</button>
      </footer>}
    </section>
  );
}

export function PersonalLedger(props: Props) {
  const { view, readOnly, batches, rules, plans, today, setBatches, setMonth, setBudget, setRules, setPlans, setCurrency } = props;
  const fr = view.lang === "fr";
  const [panel, dispatch] = useReducer(expensePanel, null);
  const [closing, setClosing] = useState(false);
  const [removed, setRemoved] = useState<string[] | null>(null);
  const [announce, setAnnounce] = useState("");
  const [details, setDetails] = useState(false);
  const moreId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const zone = useRef<SVGRectElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const safe = useMemo(() => safeToSpend(view, plans, rules, today), [view, plans, rules, today]);
  useEffect(() => () => { if (closeTimer.current) window.clearTimeout(closeTimer.current); }, []);
  useEffect(() => {
    if (safe.state !== "ok" && safe.state !== "over" && safe.state !== "futureMonth") {
      setAnnounce("");
      return;
    }
    const message = safe.state === "over"
      ? fr ? `Dépassement de ${money(safe.overCents, view)}` : `${money(safe.overCents, view)} over this month`
      : fr ? `${money(safe.allowanceCents, view)} par jour` : `${money(safe.allowanceCents, view)} safe per day`;
    const timer = window.setTimeout(() => setAnnounce(message), 600);
    return () => window.clearTimeout(timer);
  }, [fr, safe.allowanceCents, safe.overCents, safe.state, view.currency]);

  function openPanel(action: ExpensePanelAction) {
    const active = typeof document !== "undefined" ? document.activeElement : null;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : trigger.current;
    dispatch(action);
  }

  function closePanel() {
    if (!panel || closing) return;
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      dispatch({ type: "close" });
      setClosing(false);
      const target = opener.current?.isConnected ? opener.current : trigger.current;
      target?.focus({ preventScroll: true });
    }, 200);
  }

  const save = (next: string[], month: string) => {
    if (readOnly) return;
    setBatches(next);
    if (view.currency) setCurrency(view.currency);
    if (view.month !== month) setMonth(month);
    setRemoved(null);
    closePanel();
  };

  if (view.pending) return <Reconciliation {...props} />;
  if (view.net === null) return null;
  const editing = panel?.kind === "edit" ? panel.row : undefined;
  const budgeted = view.budget >= 0;

  return (
    <div className="fl-safe">
      <p className="sr-only" role="status" aria-live="polite">{announce}</p>
      <div className="fl-safe-strip">
        <LedgerOverview compact view={view} readOnly={readOnly} setBudget={amount => {
          if (amount >= 0 && view.currency) setCurrency(view.currency);
          setBudget(amount);
        }} />
        {!readOnly && (
          <button ref={trigger} type="button" className="fl-action forma-press forma-focus-glow"
            data-testid="ledger-add-expense" onClick={() => openPanel({ type: "new" })}>
            <Plus size={15} aria-hidden />{fr ? "Ajouter la dépense" : "Add expense"}
          </button>
        )}
        {removed && (
          <div className="fl-removed" role="status">
            {fr ? "Dépense retirée" : "Expense removed"}
            <button type="button" className="fl-undo forma-press"
              onClick={() => { setBatches(removed); setRemoved(null); }}>
              <Undo2 size={14} aria-hidden />{fr ? "Annuler" : "Undo"}
            </button>
          </div>
        )}
      </div>
      <SafeHero view={view} safe={safe} readOnly={readOnly}
        onUseBudget={cents => { if (view.currency) setCurrency(view.currency); setBudget(cents); }} />
      {budgeted && (
        <SafeEquation view={view} safe={safe} rules={rules} readOnly={readOnly} setRules={setRules}
          open={details} onToggle={() => setDetails(!details)} extraControls={moreId}
          hint={detailsHint(safe, view.lang)} />
      )}
      {budgeted && <PaceChart view={view} safe={safe} today={today} zoneRef={zone} />}
      {budgeted && (
        <div className="fl-details-more" id={moreId} data-open={details ? "true" : "false"} inert={!details}>
          <div>
            <PlanChips view={view} safe={safe} plans={plans} readOnly={readOnly} setPlans={setPlans} zoneRef={zone} />
          </div>
        </div>
      )}
      {!view.empty && (
        <LedgerGroups view={view} readOnly={readOnly} rules={rules} setRules={setRules}
          onEdit={row => openPanel({ type: "edit", row })} />
      )}
      {!readOnly && panel && (
        <ExpenseSheet closing={closing} onClose={closePanel}
          label={editing ? fr ? "Modifier la dépense" : "Edit expense" : fr ? "Nouvelle dépense" : "New expense"}>
          <ExpenseForm key={editing?.row ?? "new"} view={view} editing={editing} batches={batches}
            setCurrency={setCurrency} canChooseCurrency={!!props.canChooseCurrency}
            onSave={save} onCancel={closePanel}
            onRemove={id => {
              setRemoved(batches);
              setBatches(removeExpense(batches, id));
              closePanel();
            }} />
        </ExpenseSheet>
      )}
    </div>
  );
}
