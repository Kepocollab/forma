/* Inline editing rows & people bar for BillSplit. */
import "@/styles/outils-bill-edit.css";
import { useEffect, useRef, useState } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, type useRovingHighlight } from "@/hooks/useRovingHighlight";
import { clamp, formatMoney, parseNum, pop, shake, type CurrencyCode } from "../cadre/outilKit";
import { LiquidTime } from "../temps/LiquidTime";
import type { BillItemData } from "./argentLogic";

export { BillAddItemRow, BillUtilityFooter } from "./BillActions";

const EXTRA_NAMES_EN = ["Maya", "Leo", "Sam", "Nora", "Alex", "Jade", "Eli", "Zoe"] as const;
const EXTRA_NAMES_FR = ["Léa", "Noé", "Sam", "Inès", "Alex", "Zoé", "Tom", "Mia"] as const;

function fmtPrice(v: number, fr: boolean): string {
  const clean = Math.abs(v) < 0.0005 ? 0 : Math.round(v * 100) / 100;
  const raw = clean.toFixed(2);
  return fr ? raw.replace(".", ",") : raw;
}

export function pickNextPersonName(existing: readonly string[], fr: boolean): string {
  const used = new Set(existing.map((n) => n.trim().toLowerCase()));
  const pool = fr ? EXTRA_NAMES_FR : EXTRA_NAMES_EN;
  return pool.find((name) => !used.has(name.toLowerCase())) ?? (fr ? "Ami" : "Guest");
}

interface BillItemRowProps {
  readonly item: BillItemData;
  readonly people: readonly string[];
  readonly fr: boolean;
  readonly readOnly: boolean;
  readonly selected: boolean;
  readonly canRemove: boolean;
  readonly onToggleSelect: (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => void;
  readonly onTogglePerson: (personIdx: number, btn: HTMLButtonElement) => void;
  readonly onEditItem: (patch: { name?: string; price?: number }) => void;
  readonly onRemoveItem: () => void;
}

export function BillItemRow({
  item, people, fr, readOnly, selected, canRemove,
  onToggleSelect, onTogglePerson, onEditItem, onRemoveItem,
}: BillItemRowProps) {
  const [nameDraft, setNameDraft] = useState(item.name);
  const [priceDraft, setPriceDraft] = useState(fmtPrice(item.price, fr));
  const editingName = useRef(false);
  const editingPrice = useRef(false);
  const cancelNameRef = useRef(false);
  const cancelPriceRef = useRef(false);
  const origNameRef = useRef(item.name);
  const origPriceRef = useRef(item.price);
  const showRemove = canRemove && !readOnly;
  const removePresent = usePanelPresence(showRemove, 180);

  useEffect(() => { if (!editingName.current) setNameDraft(item.name); }, [item.name]);
  useEffect(() => { if (!editingPrice.current) setPriceDraft(fmtPrice(item.price, fr)); }, [item.price, fr]);

  const commitPrice = () => {
    editingPrice.current = false;
    if (cancelPriceRef.current) {
      cancelPriceRef.current = false;
      setPriceDraft(fmtPrice(origPriceRef.current, fr));
      return;
    }
    const parsed = parseNum(priceDraft);
    if (Number.isFinite(parsed) && parsed > 0) {
      const rounded = Math.round(parsed * 100) / 100;
      onEditItem({ price: rounded });
      setPriceDraft(fmtPrice(rounded, fr));
    } else {
      setPriceDraft(fmtPrice(item.price, fr));
    }
  };

  return (
    <li data-item-id={item.id} data-selected={selected ? "true" : undefined} onClick={(e) => onToggleSelect(e)}>
      <span className="rc-n-wrap" onClick={(e) => e.stopPropagation()}>
        <input
          type="text"
          className="rc-n rc-in"
          value={nameDraft}
          maxLength={40}
          disabled={readOnly}
          aria-label={fr ? "Nom du plat" : "Item name"}
          onFocus={() => { editingName.current = true; cancelNameRef.current = false; origNameRef.current = item.name; }}
          onChange={(e) => {
            const v = e.target.value;
            setNameDraft(v);
            const t = v.trim();
            if (t) onEditItem({ name: t });
          }}
          onBlur={() => {
            editingName.current = false;
            if (cancelNameRef.current) {
              cancelNameRef.current = false;
              setNameDraft(origNameRef.current);
              return;
            }
            const t = nameDraft.trim();
            if (t) { setNameDraft(t); onEditItem({ name: t }); }
            else setNameDraft(item.name);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
            else if (e.key === "Escape") {
              e.preventDefault(); e.stopPropagation();
              cancelNameRef.current = true;
              setNameDraft(origNameRef.current);
              onEditItem({ name: origNameRef.current });
              e.currentTarget.blur();
            }
          }}
        />
      </span>
      <span className="rc-price-wrap" onClick={(e) => e.stopPropagation()}>
        <input
          type="text"
          inputMode="decimal"
          className="num rc-p rc-price-in"
          value={priceDraft}
          disabled={readOnly}
          aria-label={fr ? `Prix de ${item.name}` : `Price of ${item.name}`}
          onFocus={() => { editingPrice.current = true; cancelPriceRef.current = false; origPriceRef.current = item.price; }}
          onChange={(e) => {
            const v = e.target.value;
            setPriceDraft(v);
            const parsed = parseNum(v);
            if (Number.isFinite(parsed) && parsed > 0) onEditItem({ price: Math.round(parsed * 100) / 100 });
          }}
          onBlur={commitPrice}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
            else if (e.key === "Escape") {
              e.preventDefault(); e.stopPropagation();
              cancelPriceRef.current = true;
              setPriceDraft(fmtPrice(origPriceRef.current, fr));
              onEditItem({ price: origPriceRef.current });
              e.currentTarget.blur();
            }
          }}
        />
      </span>
      {people.map((person, i) => (
        <button
          key={i}
          type="button"
          className="rc-w"
          disabled={readOnly}
          aria-pressed={Boolean(item.who[i])}
          aria-label={fr ? `${person} a pris ${item.name}` : `${person} had ${item.name}`}
          onClick={(e) => {
            e.stopPropagation();
            if (readOnly) return;
            const li = e.currentTarget.closest("li");
            if (item.who[i] && item.who.filter(Boolean).length <= 1) { shake(li); return; }
            pop(e.currentTarget, 0.8);
            onTogglePerson(i, e.currentTarget);
          }}
        >
          <span>{(person.trim()[0] ?? "?").toUpperCase()}</span>
        </button>
      ))}
      {removePresent ? (
        <button
          type="button"
          className="outil-row-x"
          data-closing={!showRemove || undefined}
          inert={!showRemove || undefined}
          disabled={!showRemove}
          aria-label={fr ? `Retirer ${item.name}` : `Remove ${item.name}`}
          onClick={(e) => { e.stopPropagation(); onRemoveItem(); }}
        >
          ×
        </button>
      ) : null}
    </li>
  );
}

interface BillPeopleBarProps {
  readonly people: readonly string[];
  readonly share: readonly number[];
  readonly payer: number;
  readonly fr: boolean;
  readonly currency?: CurrencyCode;
  readonly readOnly: boolean;
  readonly roving: ReturnType<typeof useRovingHighlight>;
  readonly isSelected: (id: string) => boolean;
  readonly onSelectPayer: (idx: number, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => void;
  readonly onRenamePerson: (idx: number, name: string) => void;
  readonly onAddPerson: () => void;
  readonly onRemovePerson: (idx: number) => void;
}

export function BillPeopleBar({
  people, share, payer, fr, currency, readOnly, roving, isSelected,
  onSelectPayer, onRenamePerson, onAddPerson, onRemovePerson,
}: BillPeopleBarProps) {
  const [edit, setEdit] = useState<{ i: number; v: string; orig: string } | null>(null);
  const cancelEditRef = useRef(false);
  const showRemove = people.length > 2 && !readOnly;
  const removePresent = usePanelPresence(showRemove, 180);
  const showAdd = people.length < 6 && !readOnly;
  const addPresent = usePanelPresence(showAdd, 180);

  return (
    <div className="rc-tot-wrap" data-no-drag="">
      <div
        ref={roving.containerRef}
        className="forma-roving-host rc-tot"
        data-count={people.length}
        onPointerMove={roving.onPointerMove}
        onPointerLeave={roving.onPointerLeave}
        onFocusCapture={roving.onFocusCapture}
        onBlurCapture={roving.onBlurCapture}
      >
        <RovingPill style={roving.pillStyle} className="rc-person-pill" />
        {people.map((person, i) => {
          const selId = `person:${i}`;
          const amountText = formatMoney(share[clamp(i, 0, Math.max(0, share.length - 1))] ?? 0, currency ?? (fr ? "EUR" : "USD"), fr ? "fr" : "en");
          return (
            <div
              key={i}
              data-person-idx={i}
              className="rc-person"
              data-payer={payer === i ? "true" : undefined}
              data-selected={isSelected(selId) ? "true" : undefined}
              onClick={(e) => { if (!(e.target as Element).closest("input, button")) onSelectPayer(i, e); }}
            >
              <div className="rc-person-head">
                <span className="rc-person-name-wrap" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="text" className="rc-person-in" maxLength={20} disabled={readOnly}
                    size={Math.max(3, Math.min((edit?.i === i ? edit.v : person).length, 14))}
                    aria-label={fr ? `Nom ${i + 1}` : `Participant ${i + 1}`}
                    value={edit?.i === i ? edit.v : person}
                    onFocus={() => { cancelEditRef.current = false; setEdit({ i, v: person, orig: person }); }}
                    onChange={(e) => { const v = e.target.value; setEdit((prev) => ({ i, v, orig: prev?.i === i ? prev.orig : person })); if (v.trim()) onRenamePerson(i, v.slice(0, 20)); }}
                    onBlur={() => {
                      if (cancelEditRef.current) { cancelEditRef.current = false; setEdit(null); return; }
                      const t = edit?.i === i ? edit.v.trim() : ""; setEdit(null); if (t) onRenamePerson(i, t.slice(0, 20));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                      else if (e.key === "Escape") {
                        e.preventDefault(); e.stopPropagation();
                        cancelEditRef.current = true;
                        const orig = edit?.i === i ? edit.orig : person;
                        onRenamePerson(i, orig);
                        setEdit(null);
                        e.currentTarget.blur();
                      }
                    }}
                  />
                </span>
                {removePresent ? (
                  <button
                    type="button" className="outil-row-x rc-person-x"
                    data-closing={!showRemove || undefined}
                    inert={!showRemove || undefined}
                    disabled={!showRemove}
                    aria-label={fr ? `Retirer ${person}` : `Remove ${person}`}
                    onClick={(e) => { e.stopPropagation(); onRemovePerson(i); }}
                  >×</button>
                ) : null}
              </div>
              <button
                type="button" className="rc-person-pay" aria-pressed={payer === i}
                aria-label={fr ? `${person} a payé, ${amountText}` : `${person} paid, ${amountText}`}
                onClick={(e) => { e.stopPropagation(); onSelectPayer(i, e); }}
              >
                <b className="num" data-ink=""><LiquidTime text={amountText} running={false} done={false} /></b>
              </button>
            </div>
          );
        })}
      </div>
      {addPresent ? (
        <button
          type="button"
          className="rc-add-person"
          data-testid="bill-add-person"
          data-closing={!showAdd || undefined}
          inert={!showAdd || undefined}
          disabled={!showAdd}
          aria-label={fr ? "Ajouter une personne" : "Add person"}
          onClick={onAddPerson}
        >+</button>
      ) : null}
    </div>
  );
}
