import type { CSSProperties } from "react";
import { action, defineComponent, useFormName, useTriggerAction } from "@openuidev/react-lang";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { z } from "zod";
import { clamp } from "../../format";
import { useComparisonSelection } from "./comparisonContext";
import { CheckGlyph } from "./CheckGlyph";

export const OptionRow = defineComponent({
  name: "OptionRow",
  description:
    'One option inside ComparisonBoard: name, already-formatted price (use @FormatCurrency), score 0–100, one highlight, one tradeoff, and an optional tag. Do not use outside ComparisonBoard.',
  props: z.object({
    id: z.string(),
    name: z.string(),
    price: z.string(),
    score: z.number(),
    highlight: z.string(),
    tradeoff: z.string(),
    tag: z.string().optional(),
    onSelect: action().optional(),
  }),
  component: ({ props, bindSource }) => {
    const selection = useComparisonSelection();
    const wave = useOpticalWave("signal");
    const triggerAction = useTriggerAction();
    const formName = useFormName();
    const selected = selection ? selection.selected === props.id : false;
    const press = props.onSelect;
    const handlePress = () => {
      if (selection) selection.select(props.id, press);
      else if (press) void triggerAction(props.name, formName, press);
    };
    const score = clamp(Number.isFinite(props.score) ? props.score : 0, 0, 100);

    return (
      <button
        {...(bindSource ? bindSource() : {})}
        type="button"
        role="radio"
        aria-checked={selected}
        onPointerDown={wave.onPointerDown}
        onClick={(event) => { if (!selected) wave.trigger(event); handlePress(); }}
        className={`forma-wave-row forma-row-hover relative flex w-full cursor-pointer items-start gap-3 px-4 py-3.5 text-left transition-colors duration-[180ms] active:bg-[var(--surface-hover)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)] ${
          selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"
        }`}
      >
        {selected ? (
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[2px] bg-[var(--signal)]" />
        ) : null}
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-[14px] font-medium leading-5 text-[var(--fg)]">{props.name}</span>
              {props.tag ? (
                <span className="shrink-0 rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
                  {props.tag}
                </span>
              ) : null}
            </span>
            <span className="shrink-0 text-[14px] font-semibold leading-5 tabular-nums text-[var(--fg)]">
              {props.price}
            </span>
          </span>
          <span className="line-clamp-2 text-[12.5px] leading-5 text-[var(--fg-muted)]">{props.highlight}</span>
          <span className="mt-1 flex items-center gap-2">
            <span aria-hidden="true" className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--surface-hover)]">
              <span
                className="forma-bar-grow block h-full w-full origin-left rounded-full bg-[var(--signal)] transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                style={{ transform: `scaleX(${score / 100})`, "--bar-scale": String(score / 100) } as CSSProperties}
              />
            </span>
            <span className="shrink-0 text-[12px] font-medium leading-4 tabular-nums text-[var(--fg-muted)]">
              {Math.round(score)}/100
            </span>
          </span>
          <span className="text-[12px] leading-4 text-[var(--fg-muted)]"><span aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--warning)] align-middle" />{props.tradeoff}</span>
        </span>
        <CheckGlyph checked={selected} shape="circle" className="mt-0.5" />
      </button>
    );
  },
});
