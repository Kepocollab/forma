/* People bar & inline advance payment inputs for BillSplit. */
import "@/styles/outils-bill-edit.css";
import { useEffect, useRef, useState } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, type useRovingHighlight } from "@/hooks/useRovingHighlight";
import { CURRENCY_SYMBOL, clamp, formatMoney, parseNum, type CurrencyCode } from "../cadre/outilKit";
import { LiquidTime } from "../temps/LiquidTime";
import { fmtBillPrice } from "./BillItemRow";

export { BillAddItemRow, BillUtilityFooter } from "./BillActions";
export { BillItemRow } from "./BillItemRow";

const EXTRA_NAMES_EN = ["Maya", "Leo", "Sam", "Nora", "Alex", "Jade", "Eli", "Zoe"] as const;
const EXTRA_NAMES_FR = ["Léa", "Noé", "Sam", "Inès", "Alex", "Zoé", "Tom", "Mia"] as const;

export function pickNextPersonName(existing: readonly string[], fr: boolean): string {
  const used = new Set(existing.map((n) => n.trim().toLowerCase()));
  const pool = fr ? EXTRA_NAMES_FR : EXTRA_NAMES_EN;
  return pool.find((name) => !used.has(name.toLowerCase())) ?? (fr ? "Ami" : "Guest");
}

function fmtAdvanceDraft(v: number, fr: boolean): string {
  if (!(v > 0.004)) return "";
  return Number.isInteger(v) ? String(v) : fmtBillPrice(v, fr);
}

interface BillPersonAdvanceProps {
  readonly person: string;
  readonly paidVal: number;
  readonly netVal: number;
  readonly closing: boolean;
  readonly fr: boolean;
  readonly currency: CurrencyCode;
  readonly readOnly: boolean;
  readonly onEditPaid: (amount: number) => void;
}

function BillPersonAdvance({ person, paidVal, netVal, closing, fr, currency, readOnly, onEditPaid }: BillPersonAdvanceProps) {
  const [draft, setDraft] = useState(() => fmtAdvanceDraft(paidVal, fr));
  const editing = useRef(false);
  const cancelRef = useRef(false);
  const origRef = useRef(paidVal);
  const sym = CURRENCY_SYMBOL[currency];
  const leading = currency === "USD" || currency === "GBP" || !fr;
  const fmt = (n: number) => formatMoney(n, currency, fr ? "fr" : "en");

  useEffect(() => { if (!editing.current) setDraft(fmtAdvanceDraft(paidVal, fr)); }, [paidVal, fr]);

  const commit = () => {
    editing.current = false;
    if (cancelRef.current) {
      cancelRef.current = false;
      setDraft(fmtAdvanceDraft(origRef.current, fr));
      return;
    }
    const clean = draft.trim();
    if (!clean) { onEditPaid(0); setDraft(""); return; }
    const parsed = parseNum(clean);
    if (Number.isFinite(parsed) && parsed >= 0) {
      const rounded = Math.round(parsed * 100) / 100;
      onEditPaid(rounded);
      setDraft(fmtAdvanceDraft(rounded, fr));
    } else {
      setDraft(fmtAdvanceDraft(paidVal, fr));
    }
  };

  const netText = netVal > 0.004 ? `+${fmt(netVal)}` : netVal < -0.004 ? `−${fmt(-netVal)}` : "";
  const netKind = netVal > 0.004 ? "credit" : netVal < -0.004 ? "owe" : undefined;
  const netPresent = usePanelPresence(Boolean(netText), 160);
  const lastNetRef = useRef({ text: netText, kind: netKind, val: netVal });
  if (netText) lastNetRef.current = { text: netText, kind: netKind, val: netVal };

  return (
    <div className="rc-paid-box" data-closing={closing || undefined} inert={closing || undefined} onClick={(e) => e.stopPropagation()}>
      <label className="rc-paid-row">
        <span className="rc-paid-lbl">{fr ? "Avancé" : "Paid"}</span>
        <span className="rc-paid-field">
          {leading ? <span className="rc-paid-sym" aria-hidden="true">{sym}</span> : null}
          <input
            type="text"
            inputMode="decimal"
            className="num rc-paid-in"
            data-testid="bill-paid-input"
            value={draft}
            placeholder="0"
            disabled={readOnly}
            aria-label={fr ? `Avance payée par ${person}` : `Amount already paid by ${person}`}
            onFocus={() => { editing.current = true; cancelRef.current = false; origRef.current = paidVal; }}
            onChange={(e) => {
              const v = e.target.value;
              setDraft(v);
              const clean = v.trim();
              if (!clean) { onEditPaid(0); return; }
              const parsed = parseNum(clean);
              if (Number.isFinite(parsed) && parsed >= 0) onEditPaid(Math.round(parsed * 100) / 100);
            }}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
              else if (e.key === "Escape") {
                e.preventDefault(); e.stopPropagation();
                cancelRef.current = true;
                onEditPaid(origRef.current);
                setDraft(fmtAdvanceDraft(origRef.current, fr));
                e.currentTarget.blur();
              }
            }}
          />
          {!leading ? <span className="rc-paid-sym" aria-hidden="true">{sym}</span> : null}
        </span>
      </label>
      {netPresent ? (
        <span className="num rc-net" data-kind={netText ? netKind : lastNetRef.current.kind} data-closing={!netText || undefined} aria-hidden={!netText || undefined}
          aria-label={lastNetRef.current.val > 0.004 ? (fr ? `Crédit ${lastNetRef.current.text}` : `Credit ${lastNetRef.current.text}`) : (fr ? `Reste ${lastNetRef.current.text}` : `Owes ${lastNetRef.current.text}`)}>
          <LiquidTime text={netText || lastNetRef.current.text} running={false} done={false} />
        </span>
      ) : null}
    </div>
  );
}

interface BillPeopleBarProps {
  readonly people: readonly string[];
  readonly share: readonly number[];
  readonly payer: number;
  readonly paid?: readonly number[];
  readonly net?: readonly number[];
  readonly showAdvances?: boolean;
  readonly fr: boolean;
  readonly currency?: CurrencyCode;
  readonly readOnly: boolean;
  readonly roving: ReturnType<typeof useRovingHighlight>;
  readonly isSelected: (id: string) => boolean;
  readonly onSelectPayer: (idx: number, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => void;
  readonly onRenamePerson: (idx: number, name: string) => void;
  readonly onEditPaid?: (idx: number, amount: number) => void;
  readonly onAddPerson: () => void;
  readonly onRemovePerson: (idx: number) => void;
}

export function BillPeopleBar({
  people, share, payer, paid, net, showAdvances = false, fr, currency, readOnly, roving, isSelected,
  onSelectPayer, onRenamePerson, onEditPaid, onAddPerson, onRemovePerson,
}: BillPeopleBarProps) {
  const [edit, setEdit] = useState<{ i: number; v: string; orig: string } | null>(null);
  const cancelEditRef = useRef(false);
  const showRemove = people.length > 2 && !readOnly;
  const removePresent = usePanelPresence(showRemove, 180);
  const showAdd = people.length < 6 && !readOnly;
  const addPresent = usePanelPresence(showAdd, 180);
  const advancesPresent = usePanelPresence(showAdvances, 170);
  const activeCurrency: CurrencyCode = currency ?? (fr ? "EUR" : "USD");

  return (
    <div className="rc-tot-wrap" data-no-drag="">
      <div
        ref={roving.containerRef}
        className="forma-roving-host rc-tot"
        data-count={people.length}
        data-advances={showAdvances ? "true" : undefined}
        onPointerMove={roving.onPointerMove}
        onPointerLeave={roving.onPointerLeave}
        onFocusCapture={roving.onFocusCapture}
        onBlurCapture={roving.onBlurCapture}
      >
        <RovingPill style={roving.pillStyle} className="rc-person-pill" />
        {people.map((person, i) => {
          const selId = `person:${i}`;
          const amountText = formatMoney(share[clamp(i, 0, Math.max(0, share.length - 1))] ?? 0, activeCurrency, fr ? "fr" : "en");
          const paidVal = paid?.[i] ?? 0;
          const netVal = net?.[i] ?? 0;
          const isHighlightPayer = showAdvances ? paidVal > 0.004 : payer === i;
          return (
            <div
              key={i}
              data-person-idx={i}
              className="rc-person"
              data-payer={isHighlightPayer ? "true" : undefined}
              data-selected={isSelected(selId) ? "true" : undefined}
              onClick={(e) => { if (!(e.target as Element).closest("input, button, label")) onSelectPayer(i, e); }}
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
                type="button" className="rc-person-pay" aria-pressed={isHighlightPayer}
                aria-label={fr ? `${person} : part ${amountText}` : `${person}: share ${amountText}`}
                onClick={(e) => { e.stopPropagation(); onSelectPayer(i, e); }}
              >
                <b className="num" data-ink=""><LiquidTime text={amountText} running={false} done={false} /></b>
              </button>
              {advancesPresent && onEditPaid ? (
                <BillPersonAdvance
                  person={person}
                  paidVal={paidVal}
                  netVal={netVal}
                  closing={!showAdvances}
                  fr={fr}
                  currency={activeCurrency}
                  readOnly={readOnly}
                  onEditPaid={(amt) => onEditPaid(i, amt)}
                />
              ) : null}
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
