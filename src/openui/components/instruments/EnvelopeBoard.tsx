import { useId, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { ArrowDownToLine, Undo2 } from "lucide-react";
import { z } from "zod";
import { formatCentsValue } from "../../contextFunctions";
import { useFormaHost } from "../../hostContext";

const envelope = z.object({ id: z.string(), label: z.string(), amount: z.number().nullable(), group: z.string() });
type MoveState = Record<string, string>;
function moves(raw: string): MoveState {
  try {
    const data: unknown = JSON.parse(raw);
    if (data && typeof data === "object" && !Array.isArray(data)) {
      return Object.fromEntries(Object.entries(data).filter(([id,value]) => /^[a-z0-9_-]{1,32}$/i.test(id) && typeof value === "string"));
    }
  } catch { /* No move applied. */ }
  return {};
}
const cents = (n: number | null) => n !== null && Number.isFinite(n) && Math.abs(n) <= 1e9 ? Math.round(n * 100) : null;

export const EnvelopeBoard = defineComponent({
  name: "EnvelopeBoard",
  description: "Move budget envelopes between groups by dragging, or selecting the envelope then a destination. Totals update without changing any amount. Supply only names and amounts the user gave, null for unknown amounts, 2–4 short group names, one currency and a blank JSON-string state. Never invent transactions.",
  props: z.object({ title: z.string(), entries: z.array(envelope), groups: z.array(z.string()),
    currency: z.enum(["€","$","£"]), state: reactive(z.string()), lang: z.enum(["fr","en"]) }),
  component: ({ props, bindSource }) => {
    const field = useStateField("envelopeMoves", props.state);
    const host = useFormaHost(), readOnly = Boolean(host?.readOnly);
    const uid = useId();
    const groups = [...new Set(props.groups.map(g => g.trim().slice(0,40)).filter(Boolean))].slice(0,4);
    const entries = props.entries.slice(0,24).filter((entry,i,all) => /^[a-z0-9_-]{1,32}$/i.test(entry.id) &&
      groups.includes(entry.group) && all.findIndex(e => e.id === entry.id) === i);
    const state = moves(field.value);
    const where = (item: typeof entries[number]) => Object.hasOwn(state, item.id) && groups.includes(state[item.id]!) ? state[item.id]! : item.group;
    const [active, setActive] = useState("");
    const [hover, setHover] = useState("");
    const [message,setMessage] = useState("");
    const [undo,setUndo] = useState<string>();
    const grip = useRef("");
    const fr = props.lang === "fr";
    function move(id: string, group: string) {
      const row = entries.find(item => item.id === id);
      if (readOnly || !row || !groups.includes(group) || where(row) === group) return;
      setUndo(field.value); field.setValue(JSON.stringify({ ...state, [id]: group }));
      setActive(""); setHover(""); setMessage(row.label + (fr ? " dans " : " moved to ") + group);
    }
    const selected = entries.find(item => item.id === active);
    return <section className="fm-envelope" data-testid="envelope-board" aria-labelledby={uid} {...bindSource?.()}>
      <div className="fm-instrument-head"><h2 id={uid}>{props.title}</h2>
        {undo !== undefined && !readOnly && <button className="forma-press fm-plain" type="button" aria-label={fr ? "Annuler le déplacement" : "Undo move"}
          onClick={() => { field.setValue(undo); setUndo(undefined); setMessage(""); }}><Undo2 size={17}/></button>}
      </div>
      {!entries.length && <p className="fm-instrument-note">{fr ? "Aucune enveloppe à répartir." : "No envelopes to sort."}</p>}
      <div className="fm-envelope-lanes">
        {groups.map(group => {
          const cards = entries.filter(row => where(row) === group);
          const numbers = cards.map(row => cents(row.amount));
          const total = numbers.reduce<number>((sum,n) => sum + (n ?? 0),0);
          return <div key={group} className="fm-envelope-lane" data-drop={hover === group || undefined}
            onDragOver={event => { if (!grip.current || readOnly) return; event.preventDefault(); setHover(group); }}
            onDragLeave={event => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setHover(""); }}
            onDrop={event => { if (!grip.current || readOnly) return; event.preventDefault(); move(grip.current,group); grip.current=""; }}>
            <div className="fm-envelope-head">
              <h3>{group}</h3><span>{numbers.includes(null) ? "—" : formatCentsValue(total,props.currency)}</span>
            </div>
            {cards.map(row => <button key={row.id} type="button" className="forma-press fm-envelope-card"
              draggable={!readOnly} aria-pressed={active === row.id} disabled={readOnly} onClick={() => setActive(active === row.id ? "" : row.id)}
              onDragStart={event => { grip.current=row.id; setActive(row.id); event.dataTransfer.effectAllowed="move"; event.dataTransfer.setData("text/plain",row.id); }}
              onDragEnd={() => { grip.current=""; setHover(""); }}>
              <span>{row.label}</span><strong>{cents(row.amount) === null ? "—" : formatCentsValue(cents(row.amount)!,props.currency)}</strong>
            </button>)}
            {selected && where(selected) !== group && !readOnly && <button type="button" className="forma-press fm-drop" onClick={() => move(selected.id,group)}
              aria-label={fr ? "Déplacer dans " + group : "Move into " + group}><ArrowDownToLine size={15}/>{fr ? "Placer ici" : "Move here"}</button>}
          </div>;
        })}
      </div>
      <p className="sr-only" role="status">{message}</p>
    </section>;
  },
});
