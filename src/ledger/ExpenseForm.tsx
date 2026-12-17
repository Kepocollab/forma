import { Check, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AtelierSelect } from "@/components/studio/AtelierSelect";
import { entryDraft } from "@/engine/formDrafts";
import { useFormaHost } from "@/openui/hostContext";
import { readTabDraft, setTabDraft } from "@/engine/tabDraft";
import { categories, categoryName, type Category } from "./classify";
import { budgetInput } from "./budget";
import { entryDay, saveExpense } from "./manual";
import type { LedgerEntry } from "./batches";
import type { LedgerView } from "./model";

interface Props {
  view: LedgerView;
  batches: string[];
  editing?: LedgerEntry;
  onSave: (batches: string[], month: string) => void;
  onCancel: () => void;
  onRemove: (row: number) => void;
  setCurrency: (value: string) => void;
  canChooseCurrency: boolean;
}

/** Escape is the one keyboard exit from the expense panel, wherever focus sits inside it. */
export function panelKeyHandler(onClose: () => void) {
  return (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };
}

/** Overlay shell for the expense form: centered on desktop, a scrollable bottom sheet at 420 px. */
export function ExpenseSheet({ label, closing, onClose, children }: {
  label: string; closing: boolean; onClose: () => void; children: ReactNode;
}) {
  const closingAttr = closing ? "true" : "false";
  const sheet = (
    <div className="fl-sheet-layer">
      <button type="button" aria-hidden tabIndex={-1} data-closing={closingAttr}
        className="fl-sheet-scrim" onClick={onClose} />
      <div className="fl-sheet forma-ledger" role="dialog" aria-modal="true" aria-label={label}
        data-closing={closingAttr} onKeyDown={panelKeyHandler(onClose)}>
        {children}
      </div>
    </div>
  );
  return typeof document === "undefined" ? sheet : createPortal(sheet, document.body);
}

export function ExpenseForm({ view, batches, editing, onSave, onCancel, onRemove, setCurrency, canChooseCurrency }: Props) {
  const fr = view.lang === "fr";
  const id = useFormaHost()?.workspaceId ?? "";
  const field = `expense:${view.month}:${editing?.row ?? "new"}`;
  const [draft] = useState(() => readTabDraft(id, field, entryDraft));
  const original = editing ? (-editing.amount / 100).toLocaleString(fr ? "fr-FR" : "en-US", { useGrouping: false }) : "";
  const [amount, setAmount] = useState(draft?.amount ?? original);
  const [date, setDate] = useState(draft?.date ?? editing?.date ?? entryDay(view.month));
  const [category, setCategory] = useState<Category>(draft?.category ?? editing?.category ?? "other");
  const discard = () => setTabDraft(id, field, null);
  const cancel = () => { discard(); onCancel(); };
  useEffect(() => {
    const changed = editing ? amount !== original || date !== editing.date || category !== editing.category : Boolean(amount);
    setTabDraft(id, field, changed ? { amount, date, category } : null);
  }, [amount, category, date, editing, field, id, original]);
  const [notice, setNotice] = useState<"duplicate" | "invalid" | "capacity" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    if (editing) input.current?.select();
  }, [editing]);

  function submit() {
    const cents = budgetInput(amount, view);
    if (!cents || cents <= 0) { setNotice("invalid"); input.current?.focus(); return; }
    const result = saveExpense(batches, {
      row: editing?.row, cents, date, category, currency: view.currency,
    }, notice === "duplicate");
    if (result.status !== "ok") { setNotice(result.status); return; }
    discard();
    setAmount("");
    setNotice(null);
    onSave(result.batches, date.slice(0, 7));
  }

  return (
    <form className="fl-purchase" aria-label={fr ? "Dépense" : "Expense"}
      onChange={() => setNotice(null)}
      onSubmit={event => { event.preventDefault(); submit(); }}>
      <header>
        <h3>{editing ? fr ? "Modifier la dépense" : "Edit expense" : fr ? "Nouvelle dépense" : "New expense"}</h3>
        <button className="forma-press" type="button" aria-label={fr ? "Annuler" : "Cancel"} onClick={cancel}><X size={16} aria-hidden /></button>
      </header>
      <div className="fl-inputs">
        <label>
          {fr ? "Montant" : "Amount"}
          <span className="fl-amount">
            <input ref={input} inputMode="decimal" autoComplete="off" maxLength={20} aria-invalid={notice === "invalid"}
              data-testid="ledger-manual-amount" placeholder={fr ? "0,00" : "0.00"} value={amount}
              aria-label={fr ? "Montant" : "Amount"} onChange={event => setAmount(event.target.value)} />
            {!canChooseCurrency && <span>{view.currency}</span>}
          </span>
        </label>
        {canChooseCurrency && (
          <label>
            {fr ? "Devise" : "Currency"}
            <AtelierSelect value={view.currency} ariaLabel={fr ? "Devise" : "Currency"} className="w-full text-[14px]"
              options={[
                ...(!view.currency ? [{ value: "", label: fr ? "Choisir" : "Choose" }] : []),
                ...["EUR", "USD", "GBP", "CHF", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN"].map(code => ({ value: code, label: code })),
              ]}
              onChange={next => { setNotice(null); setCurrency(next); }} />
          </label>
        )}
      </div>
      <div className="fl-inputs">
        <label>
          {fr ? "Catégorie" : "Category"}
          <AtelierSelect ariaLabel={fr ? "Catégorie" : "Category"} testId="ledger-manual-category" value={category}
            className="w-full text-[14px]"
            options={categories.filter(key => key !== "transfer").map(key => ({ value: key, label: categoryName(key, view.lang) }))}
            onChange={next => { setNotice(null); setCategory(next as Category); }} />
        </label>
        <label>
          Date
          <input type="date" data-testid="ledger-manual-date" aria-label="Date" value={date}
            min="1000-01-01" max="9999-12-31" required onChange={event => setDate(event.target.value)} />
        </label>
      </div>
      {notice && <p role="alert">
        {notice === "duplicate" ? fr ? "Même montant déjà saisi ce jour-là." : "This amount was entered on that day."
          : notice === "capacity" ? fr ? "Limite locale atteinte." : "Local limit reached."
          : fr ? "Vérifiez le montant et la date." : "Check the amount and date."}
      </p>}
      <footer>
        {editing && <button type="button" className="fl-remove forma-press" aria-label={fr ? "Retirer la dépense" : "Remove expense"}
          onClick={() => { discard(); onRemove(editing.row); }}><Trash2 size={15} aria-hidden />{fr ? "Retirer" : "Remove"}</button>}
        <button type="submit" className="fl-confirm forma-press">
          {editing ? <Check size={16} aria-hidden /> : <Plus size={16} aria-hidden />}
          {notice === "duplicate" ? fr ? "Confirmer le doublon" : "Confirm duplicate"
            : editing ? fr ? "Enregistrer" : "Save" : fr ? "Ajouter la dépense" : "Add expense"}
        </button>
      </footer>
    </form>
  );
}
