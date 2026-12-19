/* Outil 07 · Addition partagée (ticket dentelé, édition directe, ajout/retrait, copie résumé). */
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-argent.css";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { OutilFrame } from "../cadre/OutilFrame";
import { writeClipboardSafe } from "../cadre/outilFrameHelpers";
import { clamp, emitOutilToast, detectCurrency, formatMoney, pop } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "../temps/LiquidTime";
import { BillAddItemRow, BillItemRow, BillPeopleBar, BillUtilityFooter, pickNextPersonName } from "./BillSplitControls";
import { formatBillSummary, parseBillData, parseBillPaste, splitBill, type BillSplitState } from "./argentLogic";
import { useArgentToolState } from "./argentShared";
import { validateBillState } from "./argentState";

const TOOL_ID = "addition";

export const BillSplit = defineComponent({
  name: "BillSplit",
  description:
    'Receipt bill splitter ("Pizza margherita:13:1,0,0"). Edit place, names, dishes, prices inline; toggle initials per dish, pick tip 0/5/10%, click a person as payer.',
  props: z.object({
    place: z.string().default(""),
    people: z.array(z.string()).default([]),
    items: z.array(z.string()).default([]),
    tip: z.number().default(0),
    state: reactive(z.string()),
    lang: z.enum(["fr", "en"]).optional(),
  }),
  component: ({ props }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang ?? host?.lang ?? "fr";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const rawPeople = Array.isArray(props.people) ? props.people : [];
    const rawItems = Array.isArray(props.items) ? props.items : [];
    const initialTip = [0, 5, 10].includes(props.tip) ? props.tip : 0;
    const rawPlace = props.place.trim();
    const initialPlace = fr ? (rawPlace || "Chez Paulette") : (!rawPlace || rawPlace === "Chez Paulette" || /^addition$/i.test(rawPlace) ? "Bill" : rawPlace);
    const currency = host?.currency ?? detectCurrency([props.place, ...rawItems].join(" "), lang);
    const fmt = useCallback((n: number) => formatMoney(n, currency, lang), [currency, lang]);
    const propsSig = JSON.stringify({ place: props.place, people: rawPeople, items: rawItems, tip: initialTip, lang });
    const parsedInitial = useMemo(() => parseBillData(rawPeople, rawItems, lang), [propsSig, lang]);

    const validate = useCallback((raw: unknown) => validateBillState(raw, parsedInitial.people.length), [parsedInitial.people.length]);
    const fallback = useCallback(
      (): BillSplitState => ({ place: initialPlace, people: parsedInitial.people, items: parsedInitial.items, tip: initialTip, payer: 0 }),
      [initialPlace, parsedInitial, initialTip],
    );
    const [model, commit] = useArgentToolState(TOOL_ID, propsSig, field, readOnly, validate, fallback);

    const place = model.place ?? initialPlace;
    const people = model.people && model.people.length > 0 ? model.people : parsedInitial.people;
    const [placeDraft, setPlaceDraft] = useState(place);
    const editingPlace = useRef(false);
    useEffect(() => { if (!editingPlace.current) setPlaceDraft(place); }, [place]);

    const { share, total } = useMemo(
      () => splitBill(model.items, model.tip, model.payer, people.length),
      [model.items, model.tip, model.payer, people.length],
    );

    const orderedIds = useMemo(
      () => [...model.items.map((it) => `item:${it.id}`), ...people.map((_, i) => `person:${i}`)],
      [model.items, people],
    );
    const selection = useOutilSelection(orderedIds);
    const tipRoving = useRovingHighlight('[role="radio"]');
    const personRoving = useRovingHighlight(".rc-person");
    const clearSelection = selection.clearSelection;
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
        lines.push(`${p} : ${fmt(share[i] ?? 0)}${i === model.payer ? (fr ? " (a payé)" : " (paid)") : ""}`);
      });
      return lines.join("\n");
    }, [selection, model.items, model.payer, people, share, fr, fmt]);

    const canPaste = useCallback(
      (text: string) => !readOnly && parseBillPaste(text, people.length).length > 0,
      [readOnly, people.length],
    );
    const onPasteText = useCallback((text: string) => {
      const added = parseBillPaste(text, people.length);
      if (readOnly || added.length === 0) return;
      commit({ ...model, place, people, items: [...model.items, ...added] });
    }, [readOnly, people, place, model, commit]);

    const payerName = people[model.payer] ?? people[0] ?? "";
    const oweLine = useMemo(() => {
      const others = people
        .map((p, i) => {
          if (i === model.payer) return null;
          const amount = fmt(share[i] ?? 0);
          return fr
            ? `${p} ${model.payer === 0 ? "te doit" : `doit à ${payerName}`} ${amount}`
            : `${p} owes ${model.payer === 0 ? "you" : payerName} ${amount}`;
        })
        .filter(Boolean)
        .join(" · ");
      return `${payerName} ${fr ? "a payé" : "paid"}${others ? ` · ${others}` : ""}`;
    }, [people, model.payer, payerName, share, fr, fmt]);

    const handleAddItem = (name: string, price: number) => {
      const id = `item-${Date.now().toString(36)}-${model.items.length}`;
      commit({ ...model, place, people, items: [...model.items, { id, name, price, who: people.map(() => true) }] });
    };

    const handleRemoveItem = (id: string) => {
      if (model.items.length <= 1) return;
      commit({ ...model, place, people, items: model.items.filter((it) => it.id !== id) });
    };

    const handleRenamePerson = (idx: number, nextName: string) => {
      const nextPeople = people.map((p, i) => (i === idx ? nextName : p));
      commit({ ...model, place, people: nextPeople });
    };

    const handleAddPerson = () => {
      if (people.length >= 6) return;
      const nextPeople = [...people, pickNextPersonName(people, fr)];
      const nextItems = model.items.map((it) => ({ ...it, who: [...it.who, true] }));
      commit({ ...model, place, people: nextPeople, items: nextItems });
    };

    const handleRemovePerson = (removeIdx: number) => {
      if (people.length <= 2) return;
      const nextPeople = people.filter((_, idx) => idx !== removeIdx);
      const nextItems = model.items.map((it) => {
        const who = it.who.filter((_, idx) => idx !== removeIdx);
        if (!who.some(Boolean)) who[0] = true;
        return { ...it, who };
      });
      const nextPayer = model.payer === removeIdx ? 0 : model.payer > removeIdx ? model.payer - 1 : model.payer;
      commit({ ...model, place, people: nextPeople, items: nextItems, payer: clamp(nextPayer, 0, nextPeople.length - 1) });
    };

    const handleCopySummary = () => {
      const summary = formatBillSummary({ place, people, items: model.items, tip: model.tip, payer: model.payer, share, total, lang, currency });
      void writeClipboardSafe(summary);
      emitOutilToast(fr ? "Résumé copié" : "Summary copied");
    };

    const handleReset = () => {
      const resetState = fallback();
      setPlaceDraft(resetState.place ?? initialPlace);
      commit(resetState);
    };

    return (
      <OutilFrame
        toolId={TOOL_ID}
        title={fr ? "Addition partagée" : "Bill split"}
        ink="prussian"
        collapsedLabel={fmt(total)}
        selectedText={selectedText}
        canPaste={canPaste}
        onPasteText={onPasteText}
      >
        <div className="obj rc" data-sk-nocontour="">
          <span className="rc-slot" data-sk="" aria-hidden="true" />
          <div className="rc-paper" data-sk="">
            <div className="rc-top">
              <span className="rc-title-wrap" data-no-drag="">
                <input
                  type="text"
                  className="ttl rc-title rc-title-in"
                  data-ink=""
                  value={placeDraft}
                  maxLength={48}
                  disabled={readOnly}
                  aria-label={fr ? "Lieu" : "Place"}
                  onFocus={() => { editingPlace.current = true; }}
                  onChange={(e) => {
                    const v = e.target.value;
                    setPlaceDraft(v);
                    if (v.trim()) commit({ ...model, place: v.trim(), people });
                  }}
                  onBlur={() => {
                    editingPlace.current = false;
                    const t = placeDraft.trim();
                    if (t) { setPlaceDraft(t); commit({ ...model, place: t, people }); }
                    else setPlaceDraft(place);
                  }}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
                />
              </span>
              <span className="rc-sub">
                {model.items.length} {fr ? (model.items.length > 1 ? "plats" : "plat") : (model.items.length > 1 ? "items" : "item")} · {people.length} {fr ? (people.length > 1 ? "personnes" : "personne") : (people.length > 1 ? "people" : "person")}
              </span>
            </div>

            <ul className="rc-items" data-no-drag="">
              {model.items.map((it) => (
                <BillItemRow
                  key={it.id}
                  item={!fr && /^addition$/i.test(it.name.trim()) ? { ...it, name: "Bill" } : it}
                  people={people}
                  fr={fr}
                  readOnly={readOnly}
                  selected={selection.isSelected(`item:${it.id}`)}
                  canRemove={model.items.length > 1}
                  onToggleSelect={(e) => selection.toggleSelect(`item:${it.id}`, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey })}
                  onTogglePerson={(i) => {
                    const nextWho = it.who.map((v, idx) => (idx === i ? !v : v));
                    commit({ ...model, place, people, items: model.items.map((row) => (row.id === it.id ? { ...row, who: nextWho } : row)) });
                  }}
                  onEditItem={(patch) => commit({ ...model, place, people, items: model.items.map((row) => (row.id === it.id ? { ...row, ...patch } : row)) })}
                  onRemoveItem={() => handleRemoveItem(it.id)}
                />
              ))}
            </ul>

            <BillAddItemRow fr={fr} readOnly={readOnly} onAddItem={handleAddItem} />

            <div
              ref={tipRoving.containerRef}
              className="forma-roving-host rc-tip"
              onPointerMove={tipRoving.onPointerMove}
              onPointerLeave={tipRoving.onPointerLeave}
              onFocusCapture={tipRoving.onFocusCapture}
              onBlurCapture={tipRoving.onBlurCapture}
            >
              <RovingPill style={tipRoving.pillStyle} className="rc-tip-pill" />
              <span className="rc-tip-l">{fr ? "Pourboire" : "Tip"}</span>
              {[0, 5, 10].map((t) => (
                <button
                  key={t}
                  type="button"
                  className="chip"
                  role="radio"
                  disabled={readOnly}
                  aria-checked={model.tip === t}
                  onClick={(e) => { pop(e.currentTarget, 0.93); commit({ ...model, place, people, tip: t }); }}
                >
                  {fr ? `${t} %` : `${t}%`}
                </button>
              ))}
              <b className="num rc-total"><LiquidTime text={fmt(total)} running={false} done={false} /></b>
            </div>

            <BillPeopleBar
              people={people}
              share={share}
              payer={model.payer}
              fr={fr}
              currency={currency}
              readOnly={readOnly}
              roving={personRoving}
              isSelected={selection.isSelected}
              onSelectPayer={(i, e) => {
                selection.toggleSelect(`person:${i}`, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey });
                if (!e.ctrlKey && !e.metaKey && !e.shiftKey) commit({ ...model, place, people, payer: i });
              }}
              onRenamePerson={handleRenamePerson}
              onAddPerson={handleAddPerson}
              onRemovePerson={handleRemovePerson}
            />

            <div className="rc-owe" data-ink="">{oweLine}</div>
            <BillUtilityFooter fr={fr} readOnly={readOnly} onCopy={handleCopySummary} onReset={handleReset} />
          </div>
        </div>
      </OutilFrame>
    );
  },
});
