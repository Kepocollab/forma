import { Undo2 } from "lucide-react";
import { useState } from "react";
import { useFormaHost } from "@/openui/hostContext";
import type { LedgerEntry } from "./batches";
import { categoryName, displayLabel } from "./classify";
import { ExpenseForm } from "./ExpenseForm";
import { money } from "./format";
import { LedgerGroups } from "./LedgerGroups";
import { LedgerOverview } from "./LedgerOverview";
import { removeExpense } from "./manual";
import { type LedgerView, resolveDuplicate } from "./model";

interface Props {
  view: LedgerView;
  readOnly: boolean;
  batches: string[];
  rules: string[];
  canChooseCurrency?: boolean;
  setBatches: (values: string[]) => void;
  setRules: (values: string[]) => void;
  setMonth: (month: string) => void;
  setBudget: (amount: number) => void;
  setCurrency: (currency: string) => void;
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
  const { view, readOnly, batches, rules, setBatches, setMonth, setBudget, setRules, setCurrency } = props;
  const [editing, setEditing] = useState<LedgerEntry>();
  const [removed, setRemoved] = useState<string[] | null>(null);
  const fr = view.lang === "fr";
  if (view.pending) return <Reconciliation {...props} />;
  if (view.net === null) return null;
  const save = (next: string[], month: string) => {
    if (readOnly) return;
    setBatches(next);
    if (view.currency) setCurrency(view.currency);
    if (view.month !== month) setMonth(month);
    setEditing(undefined);
    setRemoved(null);
  };
  return (
    <div className="fl-body fl-personal">
      <div className="fl-account">
        <LedgerOverview view={view} readOnly={readOnly} setBudget={amount => {
          if (amount >= 0 && view.currency) setCurrency(view.currency);
          setBudget(amount);
        }} />
        {view.empty ? <p className="fl-local">
          {fr ? "Tes opérations restent sur cet appareil." : "Your entries stay on this device."}
        </p> : (
          <LedgerGroups view={view} readOnly={readOnly} rules={rules} setRules={setRules} onEdit={setEditing} />
        )}
      </div>
      {!readOnly && <div className="fl-editor">
        <ExpenseForm key={editing?.row ?? "new"} view={view} editing={editing} batches={batches}
          setCurrency={setCurrency} canChooseCurrency={!!props.canChooseCurrency}
          onSave={save} onCancel={() => setEditing(undefined)}
          onRemove={id => {
            setRemoved(batches);
            setBatches(removeExpense(batches, id));
            setEditing(undefined);
          }} />
        {removed && <div className="fl-removed" role="status">
          {fr ? "Dépense retirée" : "Expense removed"}
          <button type="button" className="fl-undo forma-press"
            onClick={() => { setBatches(removed); setRemoved(null); }}>
            <Undo2 size={14} aria-hidden />{fr ? "Annuler" : "Undo"}
          </button>
        </div>}
      </div>}
    </div>
  );
}
