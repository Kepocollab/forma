import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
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
    sourceRef: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const tone = props.tone ?? "neutral";
    const deltaText = props.delta?.trim() ?? "";
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const host = useFormaHost();
    const sourceRef = typeof props.sourceRef === "string" && props.sourceRef.trim().length > 0 ? props.sourceRef.trim() : "";
    const prov = sourceRef && host?.context ? host.context.provenanceByRef[sourceRef] : undefined;
    const interactive = Boolean(sourceRef && host?.context && prov);
    const openProv = (el: HTMLElement | null) => {
      if (interactive && host?.context) host.context.inspectProvenance(sourceRef, el);
    };
    return (
      <div
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-source-ref={sourceRef || undefined} data-metric-tile=""
        className={`flex min-w-0 flex-col gap-1 rounded-[16px] bg-[var(--surface-alt)] px-2.5 py-2.5 sm:px-3 only:flex-row only:flex-wrap only:items-baseline only:justify-between only:gap-x-4 only:px-4 only:py-3.5 transition-transform duration-200 hover:-translate-y-[1.5px] ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="line-clamp-2 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
            {props.label}
          </span>
          {interactive ? (
            <button
              type="button"
              onClick={(e) => openProv(e.currentTarget)}
              aria-label={`Source: ${props.label}`}
              data-testid={`provenance-trigger-${sourceRef}`}
              className="forma-press shrink-0 cursor-pointer rounded-full px-1 py-0.5 text-[12px] leading-4 text-[var(--fg-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
            >
              ↗
            </button>
          ) : null}
        </div>
        <span data-metric-figure="" className="truncate whitespace-nowrap text-[clamp(0.9rem,3.6vw,1.05rem)] font-semibold leading-[1.35] tracking-[-0.025em] tabular-nums text-[var(--fg)] sm:text-[clamp(1.25rem,1.75vw,1.625rem)] sm:leading-7">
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
        data-metric-strip="" className={`forma-reveal ${gridClass(items.length)} ${patchClass(isPatched, pulseKey)}`}
      >
        {renderNode(items)}
      </div>
    );
  },
});
