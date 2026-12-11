import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";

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
    return (
      <div
        {...(bindSource ? bindSource() : {})}
        className="flex min-w-0 flex-col gap-1 rounded-[14px] bg-[var(--surface-alt)] p-4"
      >
        <span className="truncate text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
          {props.label}
        </span>
        <span className="truncate text-[24px] font-semibold leading-7 tracking-[-0.02em] tabular-nums text-[var(--fg)]">
          {props.value}
        </span>
        {props.delta ? (
          <span className={`mt-0.5 line-clamp-2 text-[11.5px] font-medium leading-4 tabular-nums ${toneClass[tone]}`}>
            {props.delta}
          </span>
        ) : (
          <span className="mt-0.5 h-4" aria-hidden="true" />
        )}
      </div>
    );
  },
});

function gridClass(count: number): string {
  if (count <= 1) return "grid grid-cols-1 gap-2.5";
  if (count === 2) return "grid grid-cols-2 gap-2.5";
  if (count === 3) return "grid grid-cols-2 gap-2.5 sm:grid-cols-3";
  return "grid grid-cols-2 gap-2.5 lg:grid-cols-4";
}

export const MetricStrip = defineComponent({
  name: "MetricStrip",
  description:
    "A responsive 2–4 column row of MetricTile blocks. Use for the top-line numbers of a surface; pass tiles most important first.",
  props: z.object({ items: z.array(MetricTile.ref) }),
  component: ({ props, renderNode, bindSource }) => {
    const items = props.items ?? [];
    return (
      <div
        {...(bindSource ? bindSource() : {})}
        className={`forma-reveal ${gridClass(items.length)}`}
      >
        {renderNode(items)}
      </div>
    );
  },
});
