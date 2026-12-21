import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { defineComponent, isReactiveAssign, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { clamp, formatNumber } from "../../format";
import { useFormaHost } from "../../hostContext";
import { FormaRange } from "./FormaRange";
import { beginRangeTransaction } from "./formaRangeTransaction";
import { LiquidValue, useRangeDragActive } from "./interactiveMotion";

function formatBoundValue(
  raw: number,
  decimals: number,
  fr: boolean,
  prefix?: string,
  unit?: string,
): { num: string; unitText: string; full: string; tightUnit: boolean } {
  const formatted = formatNumber(raw, decimals);
  const num = `${prefix ?? ""}${fr ? formatted.replace(".", ",") : formatted}`;
  const unitText = unit?.trim() ?? "";
  const tightUnit = !fr && (unitText === "%" || unitText === "°" || unitText === "x" || unitText === "×");
  const full = unitText ? (tightUnit ? `${num}${unitText}` : `${num} ${unitText}`) : num;
  return { num, unitText, full, tightUnit };
}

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
    const rangeDrag = useRangeDragActive();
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

    const currentFmt = formatBoundValue(current, decimals, fr, props.prefix, props.unit);
    const minFmt = formatBoundValue(min, decimals, fr, props.prefix, props.unit);
    const maxFmt = formatBoundValue(max, decimals, fr, props.prefix, props.unit);
    const valueText = currentFmt.full;

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        data-testid="forma-slider-control"
        className="forma-reveal flex flex-col gap-1.5 rounded-[16px] border border-[color:var(--line)] bg-[var(--surface-alt)] px-3.5 py-2.5"
      >
        <div className="flex min-h-7 items-center justify-between gap-2 [@media(pointer:coarse)]:min-h-11">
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
              className="forma-field-flat h-7 max-[639px]:h-11 w-24 shrink-0 self-center rounded-[8px] border border-[color:var(--control-edge)] bg-[var(--surface)] px-2 text-right text-[13px] max-sm:text-[16px] font-semibold leading-none tabular-nums text-[var(--fg)] outline-none [@media(pointer:coarse)]:h-11"
            />
          ) : (
            <button
              ref={triggerRef}
              type="button"
              disabled={readOnly}
              onClick={beginEdit}
              aria-label={`${props.label}: ${valueText}`}
              className="forma-press forma-focus-glow inline-flex h-7 max-[639px]:h-11 shrink-0 cursor-text items-center justify-center self-center rounded-[8px] border border-[color:var(--line)] bg-[var(--surface)] px-2.5 text-[13px] font-semibold leading-none tabular-nums text-[var(--fg)] transition-colors duration-150 disabled:cursor-default motion-reduce:transition-none [@media(hover:hover)]:hover:border-[color:var(--line-strong)] [@media(hover:hover)]:hover:bg-[var(--surface-hover)] [@media(pointer:coarse)]:h-11"
            >
              <span className={`inline-flex items-baseline leading-none ${currentFmt.tightUnit ? "gap-0" : "gap-1"}`}>
                <span><LiquidValue text={currentFmt.num} active={!rangeDrag.dragging} /></span>
                {currentFmt.unitText ? <span className="text-[12px] font-medium text-[var(--fg-muted)]">{currentFmt.unitText}</span> : null}
              </span>
            </button>
          )}
        </div>
        <div onPointerDownCapture={rangeDrag.onPointerDownCapture}>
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
        <div aria-hidden="true" className="-mt-1.5 flex items-center justify-between px-[9px] text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
          <span>{minFmt.full}</span>
          <span>{maxFmt.full}</span>
        </div>
      </div>
    );
  },
});
