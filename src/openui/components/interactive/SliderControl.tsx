import type { CSSProperties } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { clamp, formatNumber } from "../../format";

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
    const fill = ((current - min) / (max - min)) * 100;
    const decimals = Number.isInteger(step) ? 0 : 2;
    const readout = `${props.prefix ?? ""}${formatNumber(current, decimals)}`;
    const fillStyle = { "--fill": `${fill}%` } as CSSProperties;

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        className="forma-reveal flex flex-col gap-2.5 rounded-[14px] bg-[var(--surface-alt)] p-4"
      >
        <div className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
            {props.label}
          </span>
          <span className="shrink-0 text-[13px] font-semibold leading-5 tabular-nums text-[var(--fg)]">
            {readout}
            {props.unit ? (
              <span className="ml-0.5 text-[11px] font-normal text-[var(--fg-muted)]">{props.unit}</span>
            ) : null}
          </span>
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={current}
          style={fillStyle}
          aria-label={props.label}
          aria-valuetext={props.unit ? `${readout} ${props.unit}` : readout}
          onChange={(event) => field.setValue(Number(event.currentTarget.value))}
          className="forma-range w-full cursor-pointer"
        />
        <div className="flex items-center justify-between text-[11px] leading-4 tabular-nums text-[var(--fg-muted)]">
          <span>{`${props.prefix ?? ""}${formatNumber(min)}`}</span>
          <span>{`${props.prefix ?? ""}${formatNumber(max)}`}</span>
        </div>
      </div>
    );
  },
});
