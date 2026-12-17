import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { ArrowDownToLine, Undo2 } from "lucide-react";
import { z } from "zod";
import { formatCentsValue } from "../../contextFunctions";
import { RatioTrace } from "../blocks/useFactTrace";
import { useFormaHost } from "../../hostContext";
import { budgetStatus, parseMoney, readBudget } from "./instrumentModel";

const envelope = z.object({ id: z.string(), label: z.string(), amount: z.number().nullable().optional(), group: z.string() });

function Amount({value, symbol, id, label, fr, locked, edit}: {
  value:number|null;symbol:string;id:string;label:string;fr:boolean;locked:boolean;edit:(amount:number|null)=>void;
}) {
  const [draft,setDraft]=useState<string>();
  const money = value===null ? "" : (value/100).toLocaleString(fr ? "fr-FR" : "en-US",{useGrouping:false,maximumFractionDigits:2});
  const input=draft ?? money;
  const amount=input.trim()==="" ? null : parseMoney(input);
  const valid=amount!==undefined;
  const accessible=(fr?"Montant de ":"Amount for ")+label+" ("+symbol+")";
  return <label className="fm-price" data-invalid={!valid}>
    <input type="text" inputMode="decimal" value={input} aria-label={accessible} aria-invalid={!valid}
      data-testid={"envelope-amount-"+id} disabled={locked} maxLength={18} placeholder="—"
      onFocus={e=>e.currentTarget.select()} onChange={e=>setDraft(e.currentTarget.value)}
      onBlur={()=>{
        if (amount===undefined || draft===undefined) return;
        if (amount!==null ? Math.round(amount*100)!==value : value!==null) edit(amount);
        setDraft(undefined);
      }}
      onKeyDown={e=>{
        if (e.key==="Enter") { e.preventDefault(); if (valid) e.currentTarget.blur(); }
        if (e.key==="Escape") { e.stopPropagation(); setDraft(undefined); }
      }}/>
    <span>{symbol}</span>
    {!valid && <small role="alert">{fr?"Montant invalide":"Invalid amount"}</small>}
  </label>;
}

export const EnvelopeBoard = defineComponent({
  name: "EnvelopeBoard",
  description: "Move budget envelopes between groups by dragging, or selecting the envelope then a destination. Moving never changes a price. Edit prices to update the remaining budget. Only provide the last limit when the spending cap is explicit, in the same currency. Supply only names and amounts the user gave, null for unknown amounts, 2–4 short group names, one currency and a blank JSON-string state. Never invent transactions.",
  props: z.object({ title: z.string(), entries: z.array(envelope), groups: z.array(z.string()),
    currency: z.enum(["€","$","£"]), state: reactive(z.string()), lang: z.enum(["fr","en"]), limit:z.number().optional() }),
  component: ({ props, bindSource }) => {
    const field = useStateField("envelopeMoves", props.state);
    const host = useFormaHost(), readOnly = Boolean(host?.readOnly);
    const uid = useId();
    const groups = [...new Set(props.groups.map(g => g.trim().slice(0,40)).filter(Boolean))].slice(0,4);
    const entries = props.entries.slice(0,24).filter((entry,i,all) => /^[a-z0-9_-]{1,64}$/i.test(entry.id) && !Object.hasOwn(Object.prototype,entry.id) &&
      groups.includes(entry.group) && all.findIndex(e => e.id === entry.id) === i).map(row=>({...row,amount:row.amount??null}));
    const state = readBudget(field.value);
    const summary = budgetStatus(entries,props.limit,state);
    const partial = entries.length!==props.entries.length || !!entries.length && summary.total===null;
    const available = partial ? null : summary.remaining;
    const ratio=summary.cap!==null && summary.cap>0 && available!==null ? Math.max(0,Math.min(1,available/summary.cap)) : null;
    const where = (item: typeof entries[number]) => Object.hasOwn(state.moves, item.id) && groups.includes(state.moves[item.id]!) ? state.moves[item.id]! : item.group;
    const [active, setActive] = useState("");
    const [hover, setHover] = useState("");
    const [message,setMessage] = useState("");
    const [undo,setUndo] = useState<string>();
    const grip = useRef("");
    const lanesRef = useRef<HTMLDivElement>(null);
    const prevRects = useRef(new Map<string, { left: number; top: number }>());
    const flipAnims = useRef(new Map<string, Animation>());
    const fr = props.lang === "fr";
    useEffect(() => () => { flipAnims.current.forEach((a) => a.cancel()); flipAnims.current.clear(); }, []);
    useLayoutEffect(() => {
      const box = lanesRef.current;
      if (!box) return;
      const boxRect = box.getBoundingClientRect();
      const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
      const nextMap = new Map<string, { left: number; top: number }>();
      const moves: Array<{ id: string; el: HTMLElement; dx: number; dy: number }> = [];
      for (const el of box.querySelectorAll<HTMLElement>("[data-envelope-id]")) {
        const id = el.dataset.envelopeId;
        if (!id) continue;
        const r = el.getBoundingClientRect();
        const cur = { left: r.left - boxRect.left, top: r.top - boxRect.top };
        nextMap.set(id, cur);
        if (reduce) continue;
        const prev = prevRects.current.get(id);
        if (!prev) continue;
        const dx = prev.left - cur.left, dy = prev.top - cur.top;
        if (Math.hypot(dx, dy) >= 2) moves.push({ id, el, dx, dy });
      }
      prevRects.current = nextMap;
      for (const { id, el, dx, dy } of moves) {
        if (typeof el.animate !== "function") continue;
        flipAnims.current.get(id)?.cancel();
        try {
          const anim = el.animate([{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }], { duration: 280, easing: "cubic-bezier(0.45, 0, 0.15, 1)" });
          flipAnims.current.set(id, anim);
        } catch { /* Ignore unsupported keyframes in JSDOM. */ }
      }
    });
    function move(id: string, group: string) {
      const row = entries.find(item => item.id === id);
      if (readOnly || !row || !groups.includes(group) || where(row) === group) return;
      setUndo(field.value); field.setValue(JSON.stringify({ ...state, moves:{ ...state.moves,[id]:group } }));
      setActive(""); setHover(""); setMessage(row.label + (fr ? " dans " : " moved to ") + group);
    }
    const selected = entries.find(item => item.id === active);
    return <section className="fm-envelope" data-testid="envelope-board" aria-labelledby={uid} {...bindSource?.()}>
      <div className="fm-instrument-head"><h2 id={uid}>{props.title}</h2>
        {!readOnly && <button className="forma-press fm-plain" type="button" data-testid="envelope-undo" disabled={undo===undefined}
          aria-label={fr ? "Annuler dans le budget" : "Undo budget change"}
          onClick={() => { if (undo!==undefined) field.setValue(undo); setUndo(undefined); setMessage("");setActive(""); }}><Undo2 size={17}/></button>}
      </div>
      {summary.cap!==null && <div className="fm-balance" data-over={available!==null && available<0}>
        <output data-testid="envelope-remaining" aria-live="polite" aria-atomic="true">
          <strong>{available===null?"—":formatCentsValue(available,props.currency)}</strong>
          {available===null ? fr?"Budget incomplet":"Incomplete budget" : available<0 ? fr?"Dépassement":"Over budget" : fr?"disponibles":"available"}
        </output>
        <span>{fr?"Sur ":"Of "}{formatCentsValue(summary.cap,props.currency)}</span>
        {ratio!==null && <span className="fm-balance-gauge" aria-hidden="true">
          <i style={{transform:"scaleX("+ratio+")"}}/><RatioTrace ratio={ratio}/>
        </span>}
      </div>}
      {partial && <p className="fm-instrument-note" role="status">{entries.length!==props.entries.length ?
        fr?"Certaines lignes sont illisibles. Totaux partiels.":"Some entries could not be read. Partial totals." :
        fr?"Renseigne les montants manquants pour obtenir le total.":"Enter the missing prices to see the total."}</p>}
      {!entries.length && <p className="fm-instrument-note">{fr ? "Aucune enveloppe à répartir." : "No envelopes to sort."}</p>}
      <div ref={lanesRef} className="fm-envelope-lanes">
        {groups.map(group => {
          const cards = entries.filter(row => where(row) === group);
          const numbers = cards.map(summary.amount);
          const total = numbers.reduce<number>((sum,n) => sum + (n ?? 0),0);
          return <div key={group} className="fm-envelope-lane" data-drop={hover === group || undefined}
            onDragOver={event => { if (!grip.current || readOnly) return; event.preventDefault(); setHover(group); }}
            onDragLeave={event => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setHover(""); }}
            onDrop={event => { if (!grip.current || readOnly) return; event.preventDefault(); move(grip.current,group); grip.current=""; }}>
            <div className="fm-envelope-head">
              <h3>{group}</h3><span>{numbers.includes(null) ? fr?"Total incomplet":"Incomplete total" : formatCentsValue(total,props.currency)}</span>
            </div>
            {cards.map(row => <div key={row.id} data-envelope-id={row.id} className="fm-envelope-row"><button type="button" className="forma-press fm-envelope-card"
              data-testid={"envelope-entry-"+row.id}
              draggable={!readOnly} aria-pressed={active === row.id} disabled={readOnly} onClick={() => setActive(active === row.id ? "" : row.id)}
              onDragStart={event => { grip.current=row.id; setActive(row.id); event.dataTransfer.effectAllowed="move"; event.dataTransfer.setData("text/plain",row.id); }}
              onDragEnd={() => { grip.current=""; setHover(""); }}>
              <span>{row.label}</span>
            </button>
              <Amount id={row.id} value={summary.amount(row)} label={row.label} fr={fr} locked={readOnly} symbol={props.currency}
                edit={amount=>{
                  if (readOnly) return;
                  setUndo(field.value);
                  field.setValue(JSON.stringify({...state, amounts:{ ...state.amounts,[row.id]:amount }}));
                }}/>
            </div>)}
            {selected && where(selected) !== group && !readOnly && <button type="button" className="forma-press fm-drop" data-primary="true" onClick={() => move(selected.id,group)}
              aria-label={fr ? "Déplacer dans " + group : "Move into " + group}><ArrowDownToLine size={15}/>{fr ? "Placer ici" : "Move here"}</button>}
          </div>;
        })}
      </div>
      <p className="sr-only" role="status">{message}</p>
    </section>;
  },
});
