import { useCallback, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { clamp, formatNumber } from "../../format";
import { FormaRange } from "./FormaRange";

/** Parse "1,250" / "$1,250" / "24%" / "36 months" into a finite number. */
function parseNumeric(input: string): number | null {
  const cleaned = input.replace(/[^0-9.+-]/g, "");
  if (cleaned.length === 0) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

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
  component: ({ props, bindSource }) => {
    const field = useStateField(props.name, props.value);
    const min = Number.isFinite(props.min) ? props.min : 0;
    const rawMax = Number.isFinite(props.max) ? props.max : min + 100;
    const max = rawMax > min ? rawMax : min + 1;
    const step = Number.isFinite(props.step) && props.step > 0 ? props.step : 1;
    const raw = Number.isFinite(field.value) ? field.value : min;
    const current = clamp(raw, min, max);
    const decimals = Number.isInteger(step) ? 0 : 2;
    const readout = `${props.prefix ?? ""}${formatNumber(current, decimals)}`;
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(String(current));
    const cancelRef = useRef(false);
    const doneRef = useRef(false);
    const setValueRef = useRef(field.setValue);
    setValueRef.current = field.setValue;
    const handleRangeChange = useCallback((next: number) => setValueRef.current(next), []);

    const beginEdit = () => {
      cancelRef.current = false;
      doneRef.current = false;
      setDraft(String(current));
      setEditing(true);
    };
    const commit = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      if (cancelRef.current) {
        cancelRef.current = false;
        setEditing(false);
        return;
      }
      const parsed = parseNumeric(draft);
      if (parsed !== null) field.setValue(clamp(parsed, min, max));
      setEditing(false);
    };
    const cancel = () => {
      cancelRef.current = true;
      setEditing(false);
    };

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        className="forma-reveal flex flex-col gap-1 rounded-[12px] border border-transparent bg-[var(--surface-alt)] px-3.5 py-3 transition-colors duration-[180ms] hover:border-[color:var(--line)] focus-within:border-[color:var(--line-strong)]"
      >
        <div className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-[13px] font-medium leading-4 text-[var(--fg-muted)]">
            {props.label}
          </span>
          {editing ? (
            <input
              type="number"
              inputMode="decimal"
              min={min}
              max={max}
              step={step}
              value={draft}
              autoFocus
              aria-label={`Edit ${props.label} value`}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setDraft(event.currentTarget.value)}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commit();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  cancel();
                }
              }}
              className="w-[6.5rem] shrink-0 rounded-[6px] border border-[color:var(--line-strong)] bg-[var(--surface)] px-1.5 py-0.5 text-right text-[14px] font-semibold leading-5 tabular-nums text-[var(--fg)] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
            />
          ) : (
            <button
              type="button"
              onClick={beginEdit}
              title="Click to type exact value"
              aria-label={`Edit ${props.label} value`}
              className="group/readout shrink-0 cursor-text rounded-[4px] text-[14px] font-semibold leading-5 tracking-[-0.015em] tabular-nums text-[var(--fg)] underline decoration-transparent decoration-1 underline-offset-[3px] transition-colors duration-150 hover:decoration-[color:var(--line-strong)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
            >
              {readout}
              {props.unit ? (
                <span className="ml-0.5 text-[12px] font-normal text-[var(--fg-muted)]">{props.unit}</span>
              ) : null}
            </button>
          )}
        </div>
        <FormaRange
          min={min}
          max={max}
          step={step}
          value={current}
          ariaLabel={props.label}
          ariaValuetext={props.unit ? `${readout} ${props.unit}` : readout}
          onChange={handleRangeChange}
        />
        <div className="-mt-1 flex items-center justify-between text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
          <span>{`${props.prefix ?? ""}${formatNumber(min)}`}</span>
          <span>{`${props.prefix ?? ""}${formatNumber(max)}`}</span>
        </div>
      </div>
    );
  },
});
