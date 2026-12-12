import { useId, useRef, useState, type CSSProperties } from "react";
import { Minus, Plus, Undo2 } from "lucide-react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";

const boundedDay = (value: number, max: number) => Number.isFinite(value) ? Math.min(max, Math.max(0, Math.round(value))) : 0;

export const DayMeasure = defineComponent({
  name: "DayMeasure",
  description: "An editable vertical day column. Drag the top of the drawn bar up or down to add or subtract days. Use for duration-as-height requests, never substitute a horizontal SliderControl. Bind value to a numeric $state declared before use. max is a positive integer (up to 365). Use 0 when no starting duration is provided. Add no redundant chart, slider or metric.",
  props: z.object({ title: z.string(), value: reactive(z.number()), max: z.number(), lang: z.enum(["fr", "en"]) }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const field = useStateField("days", props.value);
    const uid = useId();
    const max = Math.min(365, Math.max(1, Math.round(props.max) || 30));
    const value = boundedDay(field.value, max);
    const fr = props.lang === "fr";
    const readOnly = Boolean(host?.readOnly);
    const [undo, setUndo] = useState<number>();
    const grip = useRef<{ id: number; start: number } | null>(null);
    function write(next: number) {
      next = boundedDay(next, max);
      if (readOnly || next === value) return;
      if (grip.current === null) setUndo(value);
      field.setValue(next);
    }
    const label = fr ? "Durée en jours" : "Duration in days";
    const increment = fr ? "Ajouter un jour" : "Add a day";
    const decrement = fr ? "Retirer un jour" : "Remove a day";
    const day = fr ? value <= 1 ? "jour" : "jours" : value === 1 ? "day" : "days";
    return <section className="fm-measure" data-testid="day-measure" data-measure-days={value} aria-labelledby={uid + "-title"}
      {...bindSource?.()}>
      <div className="fm-measure-info">
        <h2 id={uid + "-title"}>{props.title}</h2>
        <div className="fm-measure-value" aria-hidden="true"><strong>{value}</strong><span>{day}</span></div>
        <div className="fm-measure-actions">
          <button type="button" className="forma-press" disabled={readOnly || value <= 0} onClick={() => write(value - 1)} aria-label={decrement}><Minus size={19}/></button>
          <button type="button" className="forma-press" disabled={readOnly || value >= max} onClick={() => write(value + 1)} aria-label={increment}><Plus size={19}/></button>
          <button type="button" className="forma-press" disabled={readOnly || undo === undefined} onClick={() => {
            if (undo === undefined) return;
            field.setValue(undo); setUndo(undefined);
          }} aria-label={fr ? "Annuler la modification de la durée" : "Undo the duration change"}><Undo2 size={17}/></button>
        </div>
      </div>
      <div className="fm-measure-scale" aria-hidden="true"><span>{max}</span><span>{Math.floor(max / 2)}</span><span>0</span></div>
      <div className="fm-measure-plot">
        <div className="fm-measure-guides" aria-hidden="true"><i/><i/><i/></div>
        <div className="fm-measure-bar" aria-hidden="true" style={{ "--fill": value / max } as CSSProperties}><span/></div>
        <div className="fm-measure-lens" aria-hidden="true" style={{ insetBlockEnd: "calc((100% - 44px) * " + value / max + ")" }}><span/><span/></div>
        <input type="range" min={0} max={max} step={1} value={value}
          dir="rtl" aria-label={label} aria-orientation="vertical" aria-valuetext={value + " " + day} disabled={readOnly}
          onPointerDown={(event) => {
            grip.current = { id: event.pointerId, start: value };
            setUndo(value); event.currentTarget.closest(".fm-measure")?.setAttribute("data-grab", "true");
          }}
          onPointerUp={(event) => {
            if (grip.current?.id === event.pointerId) grip.current = null;
            event.currentTarget.closest(".fm-measure")?.removeAttribute("data-grab");
          }}
          onBlur={(event) => { grip.current = null; event.currentTarget.closest(".fm-measure")?.removeAttribute("data-grab"); }}
          onPointerCancel={(event) => { grip.current = null; event.currentTarget.closest(".fm-measure")?.removeAttribute("data-grab"); }}
          onChange={event => write(event.currentTarget.valueAsNumber)}/>
      </div>
    </section>;
  },
});
