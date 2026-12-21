/* Outil 07 · Addition partagée (ticket dentelé, édition directe, avances nettes, ajout/retrait, copie résumé). */
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-argent.css";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { OutilFrame } from "../cadre/OutilFrame";
import { writeClipboardSafe } from "../cadre/outilFrameHelpers";
import { clamp, emitOutilToast, detectCurrency, flip, formatMoney, pop } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "../temps/LiquidTime";
import { BillAddItemRow, BillItemRow, BillPeopleBar, BillUtilityFooter, pickNextPersonName } from "./BillSplitControls";
import { exitBillElThenFlip } from "./billSplitMotion";
import {
  buildBillSettlementDisplay, formatBillSummary, hasPositiveAdvances, normalizePaidAmounts,
  parseBillData, parseBillPaste, splitBill, stripPaidField, type BillSplitState,
} from "./argentLogic";
import { useArgentToolState } from "./argentShared";
import { validateBillState } from "./argentState";

const TOOL_ID = "addition";
const BASE_TIPS = [0, 5, 10] as const;
const normalizeTip = (raw: unknown): number => (typeof raw === "number" && Number.isFinite(raw) ? clamp(Math.round(raw), 0, 25) : 0);

export const BillSplit = defineComponent({
  name: "BillSplit",
  description:
    'Receipt bill splitter ("Pizza margherita:13:1,0,0"). Edit place, names, dishes, prices inline; toggle initials per dish, pick tip 0-25%, track optional alreadyPaid advances per person for exact net settlement.',
  props: z.object({
    place: z.string().default(""),
    people: z.array(z.string()).default([]),
    items: z.array(z.string()).default([]),
    tip: z.number().default(0),
    state: reactive(z.string()),
    lang: z.enum(["fr", "en"]).optional(),
    alreadyPaid: z.array(z.number()).optional(),
  }),
  component: ({ props }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "en";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const rawPeople = Array.isArray(props.people) ? props.people : [];
    const rawItems = Array.isArray(props.items) ? props.items : [];
    const rawPaid = Array.isArray(props.alreadyPaid) ? props.alreadyPaid : [];
    const initialTip = normalizeTip(props.tip);
    const rawPlace = props.place.trim();
    const initialPlace = fr
      ? (rawPlace || (rawItems.length > 0 ? "Chez Paulette" : "Addition"))
      : (!rawPlace || rawPlace === "Chez Paulette" || /^addition$/i.test(rawPlace) ? "Bill" : rawPlace);
    const currency = host?.currency ?? detectCurrency([props.place, ...rawItems].join(" "), lang);
    const fmt = useCallback((n: number) => formatMoney(n, currency, lang), [currency, lang]);
    const propsSig = JSON.stringify({ place: props.place, people: rawPeople, items: rawItems, tip: initialTip, lang, alreadyPaid: rawPaid });
    const parsedInitial = useMemo(() => parseBillData(rawPeople, rawItems, lang), [propsSig, lang]);
    const initialPaid = useMemo(
      () => (hasPositiveAdvances(rawPaid) ? normalizePaidAmounts(rawPaid, parsedInitial.people.length) : undefined),
      [propsSig, parsedInitial.people.length],
    );

    const validate = useCallback((raw: unknown) => validateBillState(raw, parsedInitial.people.length), [parsedInitial.people.length]);
    const fallback = useCallback((): BillSplitState => ({
      place: initialPlace, people: parsedInitial.people, items: parsedInitial.items, tip: initialTip, payer: 0,
      ...(initialPaid ? { paid: initialPaid } : {}),
    }), [initialPlace, parsedInitial, initialTip, initialPaid]);
    const [model, commit] = useArgentToolState(TOOL_ID, propsSig, field, readOnly, validate, fallback);

    const place = model.place ?? initialPlace;
    const people = model.people && model.people.length > 0 ? model.people : parsedInitial.people;
    const activeTip = normalizeTip(model.tip);
    const tipOptions = useMemo(() => Array.from(new Set<number>([...BASE_TIPS, ...(initialTip > 0 ? [initialTip] : []), ...(activeTip > 0 ? [activeTip] : [])])).sort((a, b) => a - b), [initialTip, activeTip]);
    const [placeDraft, setPlaceDraft] = useState(place);
    const [advancesOpen, setAdvancesOpen] = useState(false);
    const editingPlace = useRef(false);
    const cancelPlaceRef = useRef(false);
    const origPlaceRef = useRef(place);
    const itemsRef = useRef<HTMLUListElement | null>(null);
    const exitAnimsRef = useRef(new Set<Animation>());
    const exitingKeysRef = useRef(new Set<string>());
    useEffect(() => { if (!editingPlace.current) setPlaceDraft(place); }, [place]);
    useEffect(() => () => { exitAnimsRef.current.forEach((a) => a.cancel()); exitAnimsRef.current.clear(); }, []);

    const { share, total } = useMemo(() => splitBill(model.items, activeTip, model.payer, people.length), [model.items, activeTip, model.payer, people.length]);
    const { header: oweHeader, clauses: oweClauses, settlement } = useMemo(
      () => buildBillSettlementDisplay(people, share, total, model.payer, model.paid, lang, fmt),
      [people, share, total, model.payer, model.paid, lang, fmt],
    );
    const showAdvances = settlement.hasAdvances || advancesOpen;

    const orderedIds = useMemo(
      () => [...model.items.map((it) => `item:${it.id}`), ...people.map((_, i) => `person:${i}`)],
      [model.items, people],
    );
    const selection = useOutilSelection(orderedIds);
    const tipRoving = useRovingHighlight('[role="radio"]');
    const personRoving = useRovingHighlight(".rc-person");
    const clearSelection = selection.clearSelection;
    const getItemRows = useCallback(() => Array.from(itemsRef.current?.querySelectorAll<HTMLElement>("li") ?? []), []);
    const getPersonCards = useCallback(() => Array.from(personRoving.containerRef.current?.querySelectorAll<HTMLElement>(".rc-person") ?? []), [personRoving.containerRef]);

    useEffect(() => {
      if (typeof window === "undefined") return;
      const onDown = (e: PointerEvent) => {
        const target = e.target instanceof Element ? e.target : null;
        if (!target?.closest(".rc-items li, .rc-person, .outil-ctx-menu")) clearSelection();
      };
      window.addEventListener("pointerdown", onDown, true);
      return () => window.removeEventListener("pointerdown", onDown, true);
    }, [clearSelection]);

    const selectedText = useMemo(() => {
      if (!selection.hasSelection) return "";
      const lines: string[] = [];
      model.items.forEach((it) => {
        if (!selection.isSelected(`item:${it.id}`)) return;
        const who = people.filter((_, i) => it.who[i]).join(", ");
        lines.push(`${it.name} · ${fmt(it.price)} (${who})`);
      });
      people.forEach((p, i) => {
        if (!selection.isSelected(`person:${i}`)) return;
        const pPaid = settlement.paid[i] ?? 0;
        const note = settlement.hasAdvances
          ? (pPaid > 0.004 ? ` (${fr ? "avancé" : "paid"} ${fmt(pPaid)})` : "")
          : (i === model.payer ? (fr ? " (a payé)" : " (paid)") : "");
        lines.push(`${p} : ${fmt(share[i] ?? 0)}${note}`);
      });
      return lines.join("\n");
    }, [selection, model.items, model.payer, people, share, settlement, fr, fmt]);

    const canPaste = useCallback((text: string) => !readOnly && parseBillPaste(text, people.length).length > 0, [readOnly, people.length]);
    const onPasteText = useCallback((text: string) => {
      const added = parseBillPaste(text, people.length);
      if (readOnly || added.length === 0) return;
      flip(getItemRows, () => flushSync(() => commit({ ...model, place, people, items: [...model.items, ...added] })));
    }, [readOnly, people, place, model, commit, getItemRows]);

    const itemsWord = fr ? (model.items.length > 1 ? "plats" : "plat") : (model.items.length === 1 ? "item" : "items");
    const peopleWord = fr ? (people.length > 1 ? "personnes" : "personne") : (people.length === 1 ? "person" : "people");
    const subLabel = `${model.items.length} ${itemsWord} · ${people.length} ${peopleWord}`;

    const handleAddItem = (name: string, price: number) => {
      const id = `item-${Date.now().toString(36)}-${model.items.length}`;
      flip(getItemRows, () => flushSync(() => commit({ ...model, place, people, items: [...model.items, { id, name, price, who: people.map(() => true) }] })));
    };

    const handleRemoveItem = (id: string) => {
      const key = `item:${id}`;
      if (model.items.length === 0 || exitingKeysRef.current.has(key)) return;
      exitingKeysRef.current.add(key);
      const rowEl = itemsRef.current?.querySelector<HTMLElement>(`li[data-item-id="${CSS.escape(id)}"]`) ?? null;
      exitBillElThenFlip(
        getItemRows, rowEl,
        [{ opacity: 1, transform: "translate3d(0, 0, 0)" }, { opacity: 0, transform: "translate3d(-10px, 0, 0)" }],
        () => flushSync(() => { exitingKeysRef.current.delete(key); commit({ ...model, place, people, items: model.items.filter((it) => it.id !== id) }); }),
        (a) => exitAnimsRef.current.add(a), (a) => exitAnimsRef.current.delete(a),
      );
    };

    const handleRenamePerson = (idx: number, nextName: string) => {
      commit({ ...model, place, people: people.map((p, i) => (i === idx ? nextName : p)) });
    };

    const handleEditPaid = (idx: number, amount: number) => {
      const nextPaid = normalizePaidAmounts(model.paid, people.length);
      nextPaid[idx] = Math.max(0, Math.round(amount * 100) / 100);
      commit({ ...stripPaidField(model), place, people, ...(hasPositiveAdvances(nextPaid) ? { paid: nextPaid } : {}) });
    };

    const handleAddPerson = () => {
      if (people.length >= 6) return;
      const nextPeople = [...people, pickNextPersonName(people, fr)];
      const nextItems = model.items.map((it) => ({ ...it, who: [...it.who, true] }));
      const nextPaid = model.paid ? [...normalizePaidAmounts(model.paid, people.length), 0] : undefined;
      flip(getPersonCards, () => flushSync(() => commit({ ...model, place, people: nextPeople, items: nextItems, ...(nextPaid ? { paid: nextPaid } : {}) })));
    };

    const handleRemovePerson = (removeIdx: number) => {
      const key = `person:${removeIdx}`;
      if (people.length <= 2 || Array.from(exitingKeysRef.current).some((k) => k.startsWith("person:"))) return;
      exitingKeysRef.current.add(key);
      const cardEl = personRoving.containerRef.current?.querySelector<HTMLElement>(`.rc-person[data-person-idx="${removeIdx}"]`) ?? null;
      exitBillElThenFlip(
        getPersonCards, cardEl,
        [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.9)" }],
        () => flushSync(() => {
          exitingKeysRef.current.delete(key);
          const nextPeople = people.filter((_, idx) => idx !== removeIdx);
          const nextItems = model.items.map((it) => { const who = it.who.filter((_, idx) => idx !== removeIdx); if (!who.some(Boolean)) who[0] = true; return { ...it, who }; });
          const nextPayer = model.payer === removeIdx ? 0 : model.payer > removeIdx ? model.payer - 1 : model.payer;
          const nextPaid = model.paid ? normalizePaidAmounts(model.paid, people.length).filter((_, idx) => idx !== removeIdx) : undefined;
          commit({ ...stripPaidField(model), place, people: nextPeople, items: nextItems, payer: clamp(nextPayer, 0, nextPeople.length - 1), ...(nextPaid && hasPositiveAdvances(nextPaid) ? { paid: nextPaid } : {}) });
        }),
        (a) => exitAnimsRef.current.add(a), (a) => exitAnimsRef.current.delete(a),
      );
    };

    const handleCopySummary = () => {
      void writeClipboardSafe(formatBillSummary({ place, people, items: model.items, tip: activeTip, payer: model.payer, share, total, lang, currency, paid: model.paid }));
      emitOutilToast(fr ? "Résumé copié" : "Summary copied");
    };

    const handleReset = () => { const resetState = fallback(); setPlaceDraft(resetState.place ?? initialPlace); setAdvancesOpen(false); commit(resetState); };

    return (
      <OutilFrame toolId={TOOL_ID} title={fr ? "Addition partagée" : "Bill split"} ink="prussian" collapsedLabel={fmt(total)} selectedText={selectedText} canPaste={canPaste} onPasteText={onPasteText}>
        <div className="obj rc" data-sk-nocontour="">
          <span className="rc-slot" data-sk="" aria-hidden="true" />
          <div className="rc-paper" data-sk="">
            <div className="rc-top">
              <span className="rc-title-wrap" data-no-drag="">
                <input
                  type="text" className="ttl rc-title rc-title-in" data-ink="" value={placeDraft} maxLength={48} disabled={readOnly} aria-label={fr ? "Lieu" : "Place"}
                  onFocus={() => { editingPlace.current = true; cancelPlaceRef.current = false; origPlaceRef.current = place; }}
                  onChange={(e) => { const v = e.target.value; setPlaceDraft(v); if (v.trim()) commit({ ...model, place: v.trim(), people }); }}
                  onBlur={() => {
                    editingPlace.current = false;
                    if (cancelPlaceRef.current) { cancelPlaceRef.current = false; setPlaceDraft(origPlaceRef.current); return; }
                    const t = placeDraft.trim(); if (t) { setPlaceDraft(t); commit({ ...model, place: t, people }); } else setPlaceDraft(place);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelPlaceRef.current = true; setPlaceDraft(origPlaceRef.current); commit({ ...model, place: origPlaceRef.current, people }); e.currentTarget.blur(); }
                  }}
                />
              </span>
              <span className="rc-sub" aria-label={subLabel}>
                <LiquidTime text={String(model.items.length)} running={false} done={false} /> {itemsWord} · <LiquidTime text={String(people.length)} running={false} done={false} /> {peopleWord}
              </span>
            </div>

            <ul ref={itemsRef} className="rc-items" data-no-drag="">
              {model.items.map((it) => (
                <BillItemRow
                  key={it.id}
                  item={!fr && /^addition$/i.test(it.name.trim()) ? { ...it, name: "Bill" } : it}
                  people={people} fr={fr} readOnly={readOnly} selected={selection.isSelected(`item:${it.id}`)} canRemove={model.items.length > 0}
                  onToggleSelect={(e) => selection.toggleSelect(`item:${it.id}`, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey })}
                  onTogglePerson={(i) => { const nextWho = it.who.map((v, idx) => (idx === i ? !v : v)); commit({ ...model, place, people, items: model.items.map((row) => (row.id === it.id ? { ...row, who: nextWho } : row)) }); }}
                  onEditItem={(patch) => commit({ ...model, place, people, items: model.items.map((row) => (row.id === it.id ? { ...row, ...patch } : row)) })}
                  onRemoveItem={() => handleRemoveItem(it.id)}
                />
              ))}
            </ul>

            <BillAddItemRow fr={fr} readOnly={readOnly} onAddItem={handleAddItem} />

            <div ref={tipRoving.containerRef} className="forma-roving-host rc-tip" role="radiogroup" aria-label={fr ? "Pourboire" : "Tip"}
              onPointerMove={tipRoving.onPointerMove} onPointerLeave={tipRoving.onPointerLeave} onFocusCapture={tipRoving.onFocusCapture} onBlurCapture={tipRoving.onBlurCapture}>
              <RovingPill style={tipRoving.pillStyle} className="rc-tip-pill" />
              <span className="rc-tip-l">{fr ? "Pourboire" : "Tip"}</span>
              {tipOptions.map((t) => (
                <button key={t} type="button" className="chip num" role="radio" disabled={readOnly} aria-checked={activeTip === t}
                  onClick={(e) => { pop(e.currentTarget, 0.93); commit({ ...model, place, people, tip: t }); }}>
                  {fr ? `${t} %` : `${t}%`}
                </button>
              ))}
              <b className="num rc-total"><LiquidTime text={fmt(total)} running={false} done={false} /></b>
            </div>

            <BillPeopleBar
              people={people} share={share} payer={model.payer} paid={settlement.paid} net={settlement.net} showAdvances={showAdvances}
              fr={fr} currency={currency} readOnly={readOnly} roving={personRoving} isSelected={selection.isSelected}
              onSelectPayer={(i, e) => { selection.toggleSelect(`person:${i}`, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey }); if (!e.ctrlKey && !e.metaKey && !e.shiftKey) commit({ ...model, place, people, payer: i }); }}
              onRenamePerson={handleRenamePerson} onEditPaid={handleEditPaid} onAddPerson={handleAddPerson} onRemovePerson={handleRemovePerson}
            />

            <div className="forma-liquid-expand" data-open={oweHeader || oweClauses.length > 0 ? "true" : "false"} aria-hidden={!(oweHeader || oweClauses.length > 0) || undefined}>
              <div className="forma-liquid-inner">
                <div className="rc-owe" data-ink="">
                  {oweHeader ? <span className="rc-owe-payer">{oweHeader}</span> : null}
                  {oweClauses.map((d) => <span key={d.key} className="rc-owe-item" aria-label={d.label}>{d.before}{d.amount ? <LiquidTime text={d.amount} running={false} done={false} /> : null}{d.after}</span>)}
                </div>
              </div>
            </div>
            <BillUtilityFooter
              fr={fr} readOnly={readOnly} advancesOpen={showAdvances}
              onToggleAdvances={!settlement.hasAdvances ? () => setAdvancesOpen((prev) => !prev) : undefined}
              onCopy={handleCopySummary} onReset={handleReset}
            />
          </div>
        </div>
      </OutilFrame>
    );
  },
});
