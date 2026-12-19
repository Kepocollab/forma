import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { defineComponent, isReactiveAssign, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { clamp, formatNumber } from "../../format";
import { useFormaHost } from "../../hostContext";
import { FormaRange } from "./FormaRange";
import { beginRangeTransaction } from "./formaRangeTransaction";

/** Live numeric slider reusing FormaRange + inline exact entry (flat field, no outer glow). */
export const SliderControl = defineComponent({
  name: "SliderControl",
  description:
    "Numeric slider bound to a $variable (name, label, value, min, max, step, optional prefix, optional unit).",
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
    const host = useFormaHost();
    const readOnly = Boolean(host?.readOnly);
    const fr = host?.lang === "fr";
    const binding = props.value;
    const direct = host?.workspaceId && !readOnly && isReactiveAssign(binding) && binding.expr.k === "StateRef"
      ? binding.target
      : undefined;

    const min = Number.isFinite(props.min) ? props.min : 0;
    const rawMax = Number.isFinite(props.max) ? props.max : min + 100;
    const max = rawMax > min ? rawMax : min + 1;
    const step = Number.isFinite(props.step) && props.step > 0 ? props.step : 1;
    const decimals = step < 1 ? Math.min(3, String(step).split(".")[1]?.length ?? 1) : 0;
    const current = clamp(Number.isFinite(field.value) ? field.value : min, min, max);
    const originRef = useRef<number | null>(null);
    if (originRef.current === null && Number.isFinite(field.value)) originRef.current = current;

    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState("");
    const cancelRef = useRef(false);
    const doneRef = useRef(false);
    const restoreFocusRef = useRef(false);
    const triggerRef = useRef<HTMLButtonElement | null>(null);

    useLayoutEffect(() => {
      if (!editing && restoreFocusRef.current) {
        restoreFocusRef.current = false;
        triggerRef.current?.focus({ preventScroll: true });
      }
    }, [editing]);

    const fieldRef = useRef(field);
    fieldRef.current = field;
    const writeValue = useCallback((next: number) => {
      fieldRef.current.setValue(clamp(next, min, max));
    }, [min, max]);

    const beginEdit = () => {
      if (readOnly) return;
      cancelRef.current = false;
      doneRef.current = false;
      setDraft(String(current));
      setEditing(true);
    };
    const commitEdit = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      setEditing(false);
      if (cancelRef.current) { cancelRef.current = false; return; }
      const parsed = Number.parseFloat(draft.replace(",", "."));
      if (draft.trim().length > 0 && Number.isFinite(parsed)) writeValue(parsed);
    };

    const formatted = formatNumber(current, decimals);
    const display = `${props.prefix ?? ""}${fr ? formatted.replace(".", ",") : formatted}`;
    const valueText = props.unit ? `${display} ${props.unit}` : display;

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        data-testid="forma-slider-control"
        className="forma-reveal flex flex-col gap-1.5 rounded-[16px] border border-[color:var(--line)] bg-[var(--surface-alt)] px-3.5 py-2.5"
      >
        <div className="flex min-h-8 items-center justify-between gap-2">
          <span title={props.label} className="min-w-0 truncate text-[13px] font-medium leading-4 text-[var(--fg)]">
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
              aria-label={props.label}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setDraft(event.currentTarget.value)}
              onBlur={commitEdit}
              onKeyDown={(event) => {
                if (event.key === "Enter") { event.preventDefault(); restoreFocusRef.current = true; commitEdit(); }
                else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancelRef.current = true; restoreFocusRef.current = true; setEditing(false); }
              }}
              className="forma-field-flat min-h-9 w-24 shrink-0 rounded-[8px] border border-[color:var(--control-edge)] bg-[var(--surface)] px-2 py-0.5 text-right text-[13px] font-semibold tabular-nums text-[var(--fg)] outline-none"
            />
          ) : (
            <button
              ref={triggerRef}
              type="button"
              disabled={readOnly}
              onClick={beginEdit}
              aria-label={`${props.label}: ${valueText}`}
              className="forma-focus-glow inline-flex min-h-8 shrink-0 cursor-text items-baseline gap-1 rounded-[8px] border border-[color:var(--line)] bg-[var(--surface)] px-2.5 py-0.5 text-[13px] font-semibold leading-5 tabular-nums text-[var(--fg)] transition-colors duration-150 hover:border-[color:var(--line-strong)] hover:bg-[var(--surface-hover)] disabled:cursor-default"
            >
              <span>{display}</span>
              {props.unit ? <span className="text-[12px] font-medium text-[var(--fg-muted)]">{props.unit}</span> : null}
            </button>
          )}
        </div>
        <FormaRange
          key={direct && host ? `${host.workspaceId}:${direct}` : props.name}
          beginGesture={direct && host && Number.isFinite(field.value) ? (invalidate) => beginRangeTransaction({
            owner: host.workspaceId,
            key: direct,
            startValue: field.value,
            write: field.setValue,
            invalidate,
          }) : undefined}
          min={min}
          max={max}
          step={step}
          value={current}
          defaultValue={originRef.current ?? undefined}
          disabled={readOnly}
          ariaLabel={props.label}
          ariaValuetext={valueText}
          onChange={writeValue}
        />
      </div>
    );
  },
});
