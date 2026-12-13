import { useId, useState, type CSSProperties } from "react";
import { Minus, Plus, Undo2 } from "lucide-react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { dayStatus } from "./instrumentModel";

import { boundDay, ticksForDays, useDayGrip } from "./useDayGrip";

export const DayMeasure = defineComponent({
  name: "DayMeasure",
  description: "An editable vertical day column. Drag the top of the drawn bar up or down to add or subtract days. Use for duration-as-height requests, never substitute a horizontal SliderControl. Bind value to a numeric $state declared before use. max is a positive integer (up to 365). Use 0 when no starting duration is provided. For deadlines, add explicit milestones with daysBefore and a separate JSON string state for checked items. Never invent milestones. Add no redundant chart, slider or metric.",
  props: z.object({ title: z.string(), value: reactive(z.number()), max: z.number(), lang: z.enum(["fr", "en"]),
    milestones:z.array(z.object({id:z.string(), label:z.string(), daysBefore:z.number()})).optional(),
    completed:reactive(z.string().optional()) }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const field = useStateField("days", props.value);
    const progress = useStateField("milestoneFlags", props.completed);
    const uid = useId();
    const max = Math.min(365, Math.max(1, Math.round(props.max) || 30));
    const value = Math.round(boundDay(field.value,max));
    const fr = props.lang === "fr";
    const readOnly = Boolean(host?.readOnly);
    const [undo, setUndo] = useState<number>();
    const [draft, setDraft] = useState<string>();
    function write(next: number) {
      next = Math.round(boundDay(next,max));
      if (readOnly || next===value) return;
      setUndo(value);
      field.setValue(next);
    }
    const grip=useDayGrip(value,max,readOnly,write);
    const visible=Math.round(grip.visual);
    const milestones=dayStatus(props.milestones??[],visible,progress.value);
    const late=milestones.filter(m=>m.late>0).sort((a,b)=>b.late-a.late);
    const first=late[0];
    const ticks=ticksForDays(max);
    const label = fr ? "Durée en jours" : "Duration in days";
    const increment = fr ? "Ajouter un jour" : "Add a day";
    const decrement = fr ? "Retirer un jour" : "Remove a day";
    const day = fr ? visible === 1 ? "jour" : "jours" : visible === 1 ? "day" : "days";
    return <section className="fm-measure" data-testid="day-measure" data-measure-days={visible} data-grab={grip.held} data-disabled={readOnly}
      aria-labelledby={uid + "-title"} {...bindSource?.()}>
      <div className="fm-measure-unit">
      <div className="fm-measure-info">
        <h2 id={uid + "-title"}>{props.title}</h2>
        <div className="fm-measure-value">
          <input type="text" inputMode="numeric" aria-label={fr?"Saisir une durée en jours":"Enter duration in days"}
            aria-invalid={draft!==undefined && (!/^\d{1,3}$/.test(draft) || Number(draft)>max)}
            style={{inlineSize:Math.max(1.3, String(draft??visible).length*.65)+"em"}}
            value={draft??String(visible)} disabled={readOnly} maxLength={3}
            onFocus={event=>event.currentTarget.select()} onChange={event=>setDraft(event.currentTarget.value)}
            onBlur={()=>{
              if (draft!==undefined && /^\d{1,3}$/.test(draft) && Number(draft)<=max) write(Number(draft));
              setDraft(undefined);
            }} onKeyDown={event=>{
              if (event.key==="Enter") { event.preventDefault(); event.currentTarget.blur(); }
              if (event.key==="Escape") { event.stopPropagation(); setDraft(undefined); }
            }}/>
          <span>{day}</span>
        </div>
        <div className="fm-measure-actions">
          <button type="button" className="forma-press" disabled={readOnly || value <= 0} onClick={() => write(value - 1)} aria-label={decrement}><Minus size={19}/></button>
          <button type="button" className="forma-press" disabled={readOnly || value >= max} onClick={() => write(value + 1)} aria-label={increment}><Plus size={19}/></button>
          <button type="button" className="forma-press" disabled={readOnly || undo === undefined} onClick={() => {
            if (undo === undefined) return;
            field.setValue(undo); setUndo(undefined);
          }} aria-label={fr ? "Annuler la modification de la durée" : "Undo the duration change"}><Undo2 size={17}/></button>
        </div>
      </div>
      <div className="fm-measure-plot" style={{"--fill":grip.visual/max} as CSSProperties}>
        <div className="fm-measure-axis" aria-hidden="true" ref={grip.axis}>
          {ticks.map(({n,major})=><span key={n} data-major={major} className="fm-measure-tick"
            style={{insetBlockEnd:(n/max*100)+"%"}}>{major && <b>{n}</b>}</span>)}
          <div className="fm-measure-trough"><i className="fm-measure-bar"/></div>
        </div>
        <div className="fm-measure-hit" {...grip.plotEvents} aria-hidden="true">
          <div className="fm-measure-lens" ref={grip.plate}>
            <svg className="fm-measure-grip" width="34" height="14" viewBox="0 0 34 14" fill="none" aria-hidden="true">
              <path d="M2 3v8 M7 2v10 M12 2v10 M17 2v10 M22 2v10 M27 2v10 M32 3v8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
          </div>
        </div>
        <input ref={grip.slider} type="range" min={0} max={max} step={1} value={visible}
          dir="rtl" aria-label={label} aria-orientation="vertical" aria-valuetext={visible+" "+day} disabled={readOnly}
          onBlur={grip.cancel}
          onKeyDown={event=>{
            if (event.key==="Escape" && grip.held) { event.preventDefault(); event.stopPropagation(); grip.cancel(); }
          }} onChange={event=>{grip.cancel();write(event.currentTarget.valueAsNumber);}}/>
      </div>
      </div>
      {milestones.length>0 && <div className="fm-marks">
        <p data-testid="day-impact" data-late={late.length} role="status" className="fm-impact" key={first?.id || "clear"}>
          {first ? first.label+(fr?" : ":" · ")+first.late+(fr ? first.late===1?" jour de retard":" jours de retard" :
            first.late===1?" day late":" days late") : milestones.every(m=>m.done) ?
            fr?"Tout est terminé":"All done" : fr?"Aucune étape en retard":"No overdue steps"}
        </p>
        {milestones.map(m=><label key={m.id} data-done={m.done} data-late={m.late>0}>
          <input type="checkbox" checked={m.done} disabled={readOnly} data-testid={"milestone-"+m.id} onChange={()=>{
            if(readOnly) return;
            progress.setValue(JSON.stringify(Object.fromEntries(milestones.map(n=>[n.id, n.id===m.id ? !n.done : n.done]))));
          }}/>
          <span>{m.label}</span>
          <small>{fr?"J":"D"}{m.daysBefore>0?"−"+m.daysBefore:"0"}</small>
          {m.late>0 && m.id!==first?.id && <small>{m.late}{fr?" j de retard":" d late"}</small>}
        </label>)}
      </div>}
    </section>;
  },
});
