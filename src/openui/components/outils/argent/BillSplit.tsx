/* Outil 07 · Addition partagée (ticket dentelé, attribution par initiales, arrondi au payeur). */
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo } from "react";
import { z } from "zod";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils-argent.css";
import { parseBillData, parseBillPaste, splitBill } from "./argentLogic";
import { useArgentToolState } from "./argentShared";
import { validateBillState } from "./argentState";
import { OutilFrame } from "../cadre/OutilFrame";
import { eur, num, pop, shake } from "../cadre/outilKit";
import { useOutilSelection } from "../cadre/outilSelection";
import { LiquidTime } from "../temps/LiquidTime";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";

const TOOL_ID = "addition";

export const BillSplit = defineComponent({
  name: "BillSplit",
  description:
    'Receipt bill splitter ("Pizza margherita:13:1,0,0"). Toggle person initials per dish, pick tip 0/5/10%, click a person as payer.',
  props: z.object({
    place: z.string().default("Chez Paulette"),
    people: z.array(z.string()).default([]),
    items: z.array(z.string()).default([]),
    tip: z.number().default(0),
    state: reactive(z.string()),
    lang: z.enum(["fr", "en"]).default("fr"),
  }),
  component: ({ props }) => {
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const lang = props.lang === "en" ? "en" : "fr";
    const fr = lang === "fr";
    const field = useStateField("state", props.state);
    const rawPeople = Array.isArray(props.people) ? props.people : [];
    const rawItems = Array.isArray(props.items) ? props.items : [];
    const initialTip = [0, 5, 10].includes(props.tip) ? props.tip : 0;
    const propsSig = JSON.stringify({ place: props.place, people: rawPeople, items: rawItems, tip: initialTip, lang });
    const parsedInitial = useMemo(() => parseBillData(rawPeople, rawItems, lang), [propsSig, lang]);
    const people = parsedInitial.people;

    const validate = useCallback((raw: unknown) => validateBillState(raw, people.length), [people.length]);
    const fallback = useCallback(() => ({ items: parsedInitial.items, tip: initialTip, payer: 0 }), [parsedInitial, initialTip]);
    const [model, commit] = useArgentToolState(TOOL_ID, propsSig, field, readOnly, validate, fallback);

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
        lines.push(`${it.name} · ${eur(it.price)} (${who})`);
      });
      people.forEach((p, i) => {
        if (!selection.isSelected(`person:${i}`)) return;
        const suffix = i === model.payer ? (fr ? " (a payé)" : " (paid)") : "";
        lines.push(`${p} : ${eur(share[i] ?? 0)}${suffix}`);
      });
      return lines.join("\n");
    }, [selection, model.items, model.payer, people, share, fr]);

    const canPaste = useCallback(
      (text: string) => !readOnly && parseBillPaste(text, people.length).length > 0,
      [readOnly, people.length],
    );
    const onPasteText = useCallback((text: string) => {
      const added = parseBillPaste(text, people.length);
      if (readOnly || added.length === 0) return;
      commit({ ...model, items: [...model.items, ...added] });
    }, [readOnly, people.length, model, commit]);

    const payerName = people[model.payer] ?? people[0] ?? "";
    const oweLine = useMemo(() => {
      const others = people
        .map((p, i) => {
          if (i === model.payer) return null;
          const amount = eur(share[i] ?? 0);
          return fr
            ? `${p} ${model.payer === 0 ? "te doit" : `doit à ${payerName}`} ${amount}`
            : `${p} owes ${model.payer === 0 ? "you" : payerName} ${amount}`;
        })
        .filter(Boolean)
        .join(" · ");
      return `${payerName} ${fr ? "a payé" : "paid"}${others ? ` · ${others}` : ""}`;
    }, [people, model.payer, payerName, share, fr]);

    const rowGridStyle = { gridTemplateColumns: `1fr 40px repeat(${people.length}, 26px)` };

    return (
      <OutilFrame
        toolId={TOOL_ID}
        title={fr ? "Addition partagée" : "Bill split"}
        ink="prussian"
        collapsedLabel={eur(total)}
        selectedText={selectedText}
        canPaste={canPaste}
        onPasteText={onPasteText}
      >
        <div className="obj rc" data-sk-nocontour="">
          <span className="rc-slot" data-sk="" aria-hidden="true" />
          <div className="rc-paper" data-sk="">
            <div className="rc-top">
              <span className="ttl rc-title" data-ink="">{props.place || "Chez Paulette"}</span>
              <span className="rc-sub">
                {model.items.length} {fr ? (model.items.length > 1 ? "plats" : "plat") : (model.items.length > 1 ? "items" : "item")} · {people.length} {fr ? (people.length > 1 ? "personnes" : "personne") : (people.length > 1 ? "people" : "person")}
              </span>
            </div>

            <ul className="rc-items" data-no-drag="">
              {model.items.map((it) => {
                const rowSelId = `item:${it.id}`;
                return (
                  <li
                    key={it.id}
                    style={rowGridStyle}
                    data-selected={selection.isSelected(rowSelId) ? "true" : undefined}
                    onClick={(e) => selection.toggleSelect(rowSelId, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey })}
                  >
                    <span className="rc-n">{it.name}</span>
                    <span className="num rc-p">{num(it.price)}</span>
                    {people.map((person, i) => (
                      <button
                        key={i}
                        type="button"
                        className="rc-w"
                        disabled={readOnly}
                        aria-pressed={Boolean(it.who[i])}
                        aria-label={fr ? `${person} a pris ${it.name}` : `${person} had ${it.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (readOnly) return;
                          const li = e.currentTarget.closest("li");
                          if (it.who[i] && it.who.filter(Boolean).length <= 1) { shake(li); return; }
                          pop(e.currentTarget, 0.8);
                          const nextWho = it.who.map((v, idx) => (idx === i ? !v : v));
                          commit({ ...model, items: model.items.map((row) => (row.id === it.id ? { ...row, who: nextWho } : row)) });
                        }}
                      >
                        <span>{person[0] ?? "?"}</span>
                      </button>
                    ))}
                  </li>
                );
              })}
            </ul>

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
                  onClick={(e) => { pop(e.currentTarget, 0.93); commit({ ...model, tip: t }); }}
                >
                  {t} %
                </button>
              ))}
              <b className="num rc-total"><LiquidTime text={eur(total)} running={false} done={false} /></b>
            </div>

            <div
              ref={personRoving.containerRef}
              className="forma-roving-host rc-tot"
              onPointerMove={personRoving.onPointerMove}
              onPointerLeave={personRoving.onPointerLeave}
              onFocusCapture={personRoving.onFocusCapture}
              onBlurCapture={personRoving.onBlurCapture}
            >
              <RovingPill style={personRoving.pillStyle} className="rc-person-pill" />
              {people.map((person, i) => {
                const selId = `person:${i}`;
                return (
                  <button
                    key={i}
                    type="button"
                    className="rc-person"
                    disabled={readOnly}
                    aria-pressed={model.payer === i}
                    data-selected={selection.isSelected(selId) ? "true" : undefined}
                    onClick={(e) => {
                      selection.toggleSelect(selId, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey });
                      if (!e.ctrlKey && !e.metaKey && !e.shiftKey) commit({ ...model, payer: i });
                    }}
                  >
                    <span>{person}</span>
                    <b className="num" data-ink="">
                      <LiquidTime text={eur(share[i] ?? 0)} running={false} done={false} />
                    </b>
                  </button>
                );
              })}
            </div>

            <div className="rc-owe" data-ink="">{oweLine}</div>
          </div>
        </div>
      </OutilFrame>
    );
  },
});
