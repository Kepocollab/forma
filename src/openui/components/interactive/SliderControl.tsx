import { useCallback, useRef, useState } from "react";
import { defineComponent, isReactiveAssign, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { clamp, formatNumber } from "../../format";
import { MeasureEntry } from "./MeasureEntry";
import { FormaRange } from "./FormaRange";
import { useFormaHost } from "../../hostContext";
import { beginRangeTransaction } from "./formaRangeTransaction";

const financialControl = /[€$£¥₹]|\b(?:EUR|USD|CAD|GBP|CHF|JPY|price|cost|loan|borrow|interest|savings|budget|rent|mortgage|income|expenses?|debt|tax|prix|cout|loyer|credit|hypotheque|epargne|interet|revenu|depenses?|taxe|dette|mensualite)\b/iu;

export const SliderControl = defineComponent({
  name: "SliderControl",
  description:
    "A live numeric slider. Bind value to a $variable: dragging writes the number back to $state immediately, so other blocks update while the user drags. min, max and step are numbers; prefix and unit are display-only.",
  props: z.object({
    name: z.string(),
    label: z.string(),
    value: reactive(z.number()),
    min: z.number(),
    max: z.number(),
    step: z.number(),
    prefix: z.string().optional(),
    unit: z.string().optional(),
  }),
  component: ({ props, bindSource, statementId }) => {
    const field = useStateField(props.name, props.value);
    const host = useFormaHost();
    const binding = props.value;
    const financial = [props.name, props.label, props.prefix, props.unit].filter(Boolean).join(" ").normalize("NFD").replace(/\p{M}/gu, "");
    const direct = host?.workspaceId && !host.readOnly && !financialControl.test(financial)
      && isReactiveAssign(binding) && binding.expr.k === "StateRef" && binding.expr.n === "$value" ? binding.target : undefined;
    const min = Number.isFinite(props.min) ? props.min : 0;
    const rawMax = Number.isFinite(props.max) ? props.max : min + 100;
    const max = rawMax > min ? rawMax : min + 1;
    const step = Number.isFinite(props.step) && props.step > 0 ? props.step : 1;
    const raw = Number.isFinite(field.value) ? field.value : min;
    const current = clamp(raw, min, max);
    const originRef = useRef<number | null>(null);
    if (originRef.current === null && Number.isFinite(field.value)) originRef.current = current;
    const decimals = Number.isInteger(step) ? 0 : 2;
    const readout = `${props.prefix ?? ""}${formatNumber(current, decimals)}`;
    const [editing, setEditing] = useState(false);
    const opener=useRef<HTMLButtonElement>(null);
    const label=host?.lang==="fr" ? "Modifier "+props.label : `Edit ${props.label} value`;
    const setValueRef = useRef(field.setValue);
    setValueRef.current = field.setValue;
    const handleRangeChange = useCallback((next: number) => setValueRef.current(next), []);

    const closeEdit=(restore:boolean)=>{
      setEditing(false);
      if (restore) requestAnimationFrame(()=>opener.current?.focus({preventScroll:true}));
    };

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        data-measure-control="" className="forma-reveal fm-control py-1.5"
      >
        <div data-measure-heading="" className="flex-nowrap gap-2" style={{ minBlockSize: 34 }}>
          <span title={props.label} className="truncate">
            {props.label}
          </span>
          {editing ? (
            <MeasureEntry name={props.label} label={label} unit={props.unit} prefix={props.prefix}
              field={direct} statement={statementId} min={min} max={max} step={step}
              value={current} write={handleRangeChange} close={closeEdit} />
          ) : (
            <button
              type="button"
              ref={opener} data-number-readout=""
              onClick={()=>setEditing(true)}
              title={host?.lang==="fr"?"Saisir la valeur exacte":"Click to type exact value"}
              aria-label={label}
              style={{ minHeight: 30, backgroundImage: "none" }}
              className="forma-focus-glow fm-readout inline-flex shrink-0 items-baseline justify-end rounded-[8px] border border-[color:var(--line)] bg-[var(--surface-alt)] px-2.5 py-0.5 text-[15px] transition-colors duration-150 hover:border-[color:var(--line-strong)] hover:bg-[var(--surface-hover)]"
            >
              {readout}
              {props.unit ? (
                <span>{props.unit}</span>
              ) : null}
            </button>
          )}
        </div>
        <FormaRange
          key={direct ? `${host!.workspaceId}:${direct}` : props.name}
          beginGesture={direct && host && Number.isFinite(field.value) ? invalidate => beginRangeTransaction({
            owner: host.workspaceId, key: direct, startValue: field.value, write: field.setValue, invalidate,
          }) : undefined}
          min={min}
          max={max}
          step={step}
          value={current}
          defaultValue={originRef.current ?? undefined}
          ariaLabel={props.label}
          ariaValuetext={props.unit ? `${readout} ${props.unit}` : readout}
          onChange={handleRangeChange}
        />
      </div>
    );
  },
});
