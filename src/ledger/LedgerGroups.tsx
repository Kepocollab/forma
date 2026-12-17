import { ArrowLeft, ChevronRight, Undo2, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { AtelierSelect, type AtelierOption } from "@/components/studio/AtelierSelect";
import { useFormaHost } from "@/openui/hostContext";
import { categories, categoryName, displayLabel } from "./classify";
import { money } from "./format";
import { type GroupKey, type LedgerRow, type LedgerView, setCategory } from "./model";

interface GroupsProps {
  view: LedgerView;
  readOnly: boolean;
  rules: string[];
  setRules: (rules: string[]) => void;
  onEdit?: (row: LedgerRow) => void;
  onRemove?: (row: LedgerRow) => void;
}

type Bucket = LedgerView["groups"][number];
const rowId = (row: LedgerRow) => `${row.sourceId}.${row.row}`;
const PAGE = 15;

/** Freeze the list being reviewed. Editing a category must not move focus into another row. */
export function LedgerGroups({ view, readOnly, rules, setRules, onEdit, onRemove }: GroupsProps) {
  const host = useFormaHost();
  const fr = view.lang === "fr";
  const label = (key: GroupKey) => key === "credit" ? fr ? "Entrées" : "Deposits"
    : key === "transfer" ? fr ? "Hors budget" : "Excluded" : categoryName(key, view.lang);
  const titleId = useId();
  const [detail, setDetail] = useState<{ category: GroupKey; rows: string[] } | null>(null);
  const [repeat, setRepeat] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [previous, setPrevious] = useState<string[] | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);

  function open(group: Bucket) {
    setDetail({ category: group.category, rows: group.entries.map(rowId) });
    setRepeat(false);
    setLimit(PAGE);
    requestAnimationFrame(() => back.current?.focus({ preventScroll: true }));
  }
  function close() {
    const key = detail?.category;
    setDetail(null);
    requestAnimationFrame(() => {
      const trigger = list.current?.querySelector<HTMLButtonElement>(`[data-category="${key}"]`);
      (trigger ?? list.current)?.focus({ preventScroll: true });
    });
  }

  const undo = !readOnly && previous && (
    <button className="fl-undo forma-press" type="button" onClick={() => { setRules(previous); setPrevious(null); }}>
      <Undo2 size={14} aria-hidden />{fr ? "Annuler" : "Undo"}
    </button>
  );

  const hasBaselineDelta = Boolean(view.previousMonth && view.groups.filter(g => g.delta !== null && g.delta !== g.net).length >= 2);

  function renderGroup(group: Bucket, outside = false) {
    const key = group.category;
    const credit = key === "credit";
    const name = label(key);
    const showDelta = !outside && hasBaselineDelta && group.delta !== null && group.delta !== group.net;
    const single = group.entries.length === 1 && group.entries[0]?.sourceId === "manual" ? group.entries[0] : null;
    const direct = single && onEdit && !readOnly;
    return (
      <button key={key} type="button" className="fl-group" data-category={key} data-outside={outside}
        aria-label={direct ? `${fr ? "Modifier la dépense" : "Edit expense"} · ${name}` : name}
        aria-describedby={`${titleId}-${key}`} disabled={!group.entries.length}
        onClick={() => direct ? onEdit(single) : open(group)}>
        <span>{name}</span>
        <strong id={`${titleId}-${key}`}>{money(credit ? -group.net : group.net, view)}</strong>
        {showDelta && <span className="fl-delta">{money(group.delta!, view, true)}</span>}
        {group.entries.length > 0 && <ChevronRight className="fl-chevron" size={14} aria-hidden />}
      </button>
    );
  }

  const groupCount = view.groups.length + view.excludedGroups.length;
  if (!detail) return (
    <section className="fl-groups" data-count={groupCount} ref={list} tabIndex={-1} aria-labelledby={titleId}>
      <div className="fl-table-head">
        <h3 id={titleId}>{fr ? "Catégories" : "Categories"}</h3>
        {undo}
        {hasBaselineDelta && <span>{fr ? "Écart" : "Change"}</span>}
      </div>
      {view.groups.map(group => renderGroup(group))}
      {view.excludedGroups.map(group => renderGroup(group, true))}
    </section>
  );

  const latest = new Map([...view.groups, ...view.excludedGroups].flatMap(group => group.entries.map(row => [rowId(row), row] as const)));
  const entries = detail.rows.map(id => latest.get(id)).filter((row): row is LedgerRow => !!row);
  return (
    <section className="fl-groups fl-drill" data-count={groupCount} aria-labelledby={titleId}
      onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
      <div className="fl-table-head">
        <button type="button" className="fl-back forma-press" ref={back} onClick={close}
          aria-label={fr ? "Retour aux catégories" : "Back to categories"}>
          <ArrowLeft size={16} aria-hidden /><strong id={titleId}>{label(detail.category)}</strong>
        </button>
        {undo}
      </div>
      {!readOnly && entries.some(e => !!e.merchant) && (
        <label className="fl-repeat">
          <input type="checkbox" checked={repeat} onChange={event => setRepeat(event.target.checked)} />
          {fr ? "Même catégorie pour ce libellé chaque mois" : "Use this category for matching labels each month"}
        </label>
      )}
      {!readOnly && entries.some(e => e.amount > 0) && (
        <p>{fr ? "Une entrée classée en dépense compte comme remboursement." : "A deposit assigned to a spending category counts as a refund."}</p>
      )}
      <div className="fl-entries">
        {entries.slice(0, limit).map(entry => {
          const text = host?.context?.ledgerLabel?.(entry.sourceId, entry.row);
          const manual = entry.sourceId === "manual";
          const labelText = manual ? fr ? "Saisie" : "Manual" : displayLabel(text, entry.merchant) ?? `${fr ? "Ligne" : "Row"} ${entry.row + 2}`;
          const day = fr ? `${entry.date.slice(-2)}/${entry.date.slice(5, 7)}` : `${entry.date.slice(5, 7)}/${entry.date.slice(-2)}`;
          const name = `${day} · ${labelText}`;
          const options: AtelierOption[] = [
            ...(entry.amount > 0 ? [{ value: "credit", label: label("credit") }] : []),
            ...categories.map(category => ({ value: category, label: categoryName(category, view.lang) })),
            ...(entry.corrected ? [{ value: "", label: fr ? "Rétablir" : "Reset" }] : []),
          ];
          return (
            <div className="fl-entry" key={rowId(entry)}>
              <div><span title={name}>{name}</span><strong>{money(entry.amount, view, true)}</strong></div>
              {readOnly ? <span>{label(entry.group)}</span> : manual && onEdit ? (
                <div className="fl-entry-actions">
                  <button type="button" className="fl-action" onClick={() => { setDetail(null); onEdit(entry); }}
                    aria-label={`${fr ? "Modifier la dépense" : "Edit expense"} · ${day} · ${money(-entry.amount, view)}`}>
                    {fr ? "Modifier" : "Edit"}
                  </button>
                  {onRemove && (
                    <button type="button" className="fl-entry-x forma-press"
                      aria-label={`${fr ? "Supprimer la dépense" : "Remove expense"} · ${day} · ${money(-entry.amount, view)}`}
                      onClick={() => onRemove(entry)}>
                      <X size={14} aria-hidden />
                    </button>
                  )}
                </div>
              ) : (
                <div className="fl-pick">
                  <AtelierSelect value={entry.group} ariaLabel={`${fr ? "Catégorie" : "Category"} ${name}`}
                    testId={`ledger-category-${entry.sourceId}-${entry.row}`} options={options} className="fl-cat"
                    onChange={next => {
                      setPrevious(rules);
                      setRules(setCategory(rules, entry, next as GroupKey | "", repeat));
                    }} />
                </div>
              )}
            </div>
          );
        })}
        {entries.length > limit && (
          <button type="button" className="fl-action" onClick={() => setLimit(limit + PAGE)}>{fr ? "Afficher la suite" : "Show more"}</button>
        )}
      </div>
    </section>
  );
}
