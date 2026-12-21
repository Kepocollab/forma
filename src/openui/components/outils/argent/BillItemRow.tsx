/* Inline editable item row extracted from BillSplitControls to keep files <= 260 lines. */
import { useEffect, useRef, useState } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import { parseNum, pop, shake } from "../cadre/outilKit";
import type { BillItemData } from "./argentLogic";

export function fmtBillPrice(v: number, fr: boolean): string {
  const clean = Math.abs(v) < 0.0005 ? 0 : Math.round(v * 100) / 100;
  const raw = clean.toFixed(2);
  return fr ? raw.replace(".", ",") : raw;
}

export interface BillItemRowProps {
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
  const [priceDraft, setPriceDraft] = useState(fmtBillPrice(item.price, fr));
  const editingName = useRef(false);
  const editingPrice = useRef(false);
  const cancelNameRef = useRef(false);
  const cancelPriceRef = useRef(false);
  const origNameRef = useRef(item.name);
  const origPriceRef = useRef(item.price);
  const showRemove = canRemove && !readOnly;
  const removePresent = usePanelPresence(showRemove, 180);

  useEffect(() => { if (!editingName.current) setNameDraft(item.name); }, [item.name]);
  useEffect(() => { if (!editingPrice.current) setPriceDraft(fmtBillPrice(item.price, fr)); }, [item.price, fr]);

  const commitPrice = () => {
    editingPrice.current = false;
    if (cancelPriceRef.current) {
      cancelPriceRef.current = false;
      setPriceDraft(fmtBillPrice(origPriceRef.current, fr));
      return;
    }
    const parsed = parseNum(priceDraft);
    if (Number.isFinite(parsed) && parsed > 0) {
      const rounded = Math.round(parsed * 100) / 100;
      onEditItem({ price: rounded });
      setPriceDraft(fmtBillPrice(rounded, fr));
    } else {
      setPriceDraft(fmtBillPrice(item.price, fr));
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
              setPriceDraft(fmtBillPrice(origPriceRef.current, fr));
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
