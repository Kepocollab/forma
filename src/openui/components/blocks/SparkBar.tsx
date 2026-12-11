import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { clamp, formatNumber } from "../../format";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";

export const SparkBar = defineComponent({
  name: "SparkBar",
  description:
    "A labelled ratio bar: current vs target as a horizontal bar plus a whole-percent readout. Use for savings goals, budget use, or completion. current and target are numbers in the same unit.",
  props: z.object({
    label: z.string(),
    current: z.number(),
    target: z.number(),
    caption: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const current = Number.isFinite(props.current) ? props.current : 0;
    const target = Number.isFinite(props.target) ? props.target : 0;
    const rawRatio = target > 0 ? current / target : 0;
    const ratio = clamp(rawRatio, 0, 1);
    const isCapBar = /\b(cap|limit|ceiling|burn|budget)\b/i.test(`${props.label} ${props.caption ?? ""}`);
    const isOverCap = isCapBar && rawRatio > 1.001;
    const pct = isOverCap ? Math.round(rawRatio * 100) : Math.round(ratio * 100);
    const fillTone = isOverCap
      ? "bg-[var(--prism-warm)]"
      : isCapBar
        ? "bg-[var(--positive)]"
        : ratio >= 1
          ? "bg-[var(--positive)]"
          : "bg-[var(--signal)]";
    const captionText = props.caption === "" ? null : (props.caption ?? `${formatNumber(current)} / ${formatNumber(target)}`);
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);

    return (
      <div
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-overcap={isOverCap ? "true" : "false"}
        className={`forma-reveal flex flex-col gap-1.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-[13px] font-medium leading-5 text-[var(--fg)]">
            {props.label}
          </span>
          <span className={`shrink-0 text-[13px] font-semibold tabular-nums ${isOverCap ? "text-[var(--prism-warm)]" : "text-[var(--fg)]"}`}>
            {pct}%
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={props.label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(100, pct)}
          aria-valuetext={`${pct}%`}
          className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-alt)]"
        >
          <div
            className={`h-full w-full origin-left rounded-full transition-[transform,background-color] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${fillTone}`}
            style={{ transform: `scaleX(${ratio})` }}
          />
        </div>
        {captionText ? (
          <span className="truncate text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">{captionText}</span>
        ) : null}
      </div>
    );
  },
});
