import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { AnimatedValue } from "./AnimatedValue";

type Tone = "neutral" | "positive" | "signal" | "warning";

const toneClass: Record<Tone, string> = {
  neutral: "text-[var(--fg-muted)]",
  positive: "text-[var(--positive)]",
  signal: "text-[var(--signal-ink)]",
  warning: "text-[var(--warning)]",
};

export const MetricTile = defineComponent({
  name: "MetricTile",
  description:
    'One KPI well: a label, an already-formatted value (use @FormatCurrency), and an optional delta string such as "+$240 / mo". tone colors the delta: neutral for facts, positive for gains, signal for focus, warning for risk.',
  props: z.object({
    label: z.string(),
    value: z.string(),
    delta: z.string().optional(),
    tone: z.enum(["neutral", "positive", "signal", "warning"]).optional(),
  }),
  component: ({ props, bindSource }) => {
    const tone = props.tone ?? "neutral";
    const deltaText = props.delta?.trim() ?? "";
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    return (
      <div
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        className={`flex min-w-0 flex-col gap-1 rounded-[12px] bg-[var(--surface-alt)] px-2 py-2 sm:px-3 sm:py-2.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <span className="line-clamp-2 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
          {props.label}
        </span>
        <span className="line-clamp-2 break-words text-[1.05rem] font-semibold leading-[1.35] tracking-[-0.025em] tabular-nums text-[var(--fg)] sm:text-[clamp(1.25rem,1.75vw,1.625rem)] sm:leading-7">
          <AnimatedValue text={props.value} />
        </span>
        {deltaText ? (
          <span className={`line-clamp-2 text-[12px] font-medium leading-4 tabular-nums ${toneClass[tone]}`}>
            {deltaText}
          </span>
        ) : null}
      </div>
    );
  },
});

function gridClass(count: number): string {
  if (count <= 1) return "grid grid-cols-1 gap-1.5 sm:gap-2";
  if (count === 2) return "grid grid-cols-2 gap-1.5 sm:gap-2";
  if (count === 3) return "grid grid-cols-3 gap-1.5 sm:grid-cols-3 sm:gap-2";
  return "grid grid-cols-2 gap-1.5 sm:grid-cols-4 sm:gap-2";
}

export const MetricStrip = defineComponent({
  name: "MetricStrip",
  description:
    "A responsive 2–4 column row of MetricTile blocks. Use for the top-line numbers of a surface; pass tiles most important first.",
  props: z.object({ items: z.array(MetricTile.ref) }),
  component: ({ props, renderNode, bindSource }) => {
    const items = props.items ?? [];
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    return (
      <div
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        className={`forma-reveal ${gridClass(items.length)} ${patchClass(isPatched, pulseKey)}`}
      >
        {renderNode(items)}
      </div>
    );
  },
});
