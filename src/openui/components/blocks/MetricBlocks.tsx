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

const hairlineAccent: Record<Tone, string> = {
  neutral: "via-[var(--line-strong)] opacity-60",
  positive: "via-[var(--positive)] opacity-75",
  signal: "via-[var(--signal)] opacity-80",
  warning: "via-[var(--warning)] opacity-80",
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
    const valueText = typeof props.value === "string" ? props.value.trim() : props.value == null ? "" : String(props.value).trim();
    const labelText = typeof props.label === "string" ? props.label.trim() : props.label == null ? "" : String(props.label).trim();
    const rawDelta = typeof props.delta === "string" ? props.delta.trim() : props.delta == null ? "" : String(props.delta).trim();
    const deltaText = rawDelta && rawDelta !== valueText && rawDelta !== labelText ? rawDelta : "";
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
        data-source-ref={sourceRef || undefined}
        data-metric-tile=""
        data-interactive={interactive ? "true" : "false"}
        className={`relative flex min-w-0 cursor-default flex-col gap-1 overflow-hidden rounded-[16px] border border-[color:var(--line)] bg-[var(--surface)] px-3 py-2.5 shadow-[var(--shadow-card)] sm:px-3.5 sm:py-2.5 only:flex-row only:flex-wrap only:items-center only:justify-between only:gap-x-4 only:px-3.5 only:py-2.5 ${
          interactive
            ? "transition-[border-color,box-shadow] duration-200 hover:border-[color-mix(in_srgb,var(--signal)_45%,var(--line))]"
            : ""
        } ${patchClass(isPatched, pulseKey)}`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-3 top-0 h-[1.5px] rounded-full bg-gradient-to-r from-transparent to-transparent ${hairlineAccent[tone]}`}
        />
        <div className="flex items-center justify-between gap-1.5">
          <span className="line-clamp-2 text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
            {labelText}
          </span>
          {interactive ? (
            <button
              type="button"
              onClick={(e) => openProv(e.currentTarget)}
              aria-label={`Source: ${labelText}`}
              data-testid={`provenance-trigger-${sourceRef}`}
              className="forma-press forma-focus-glow shrink-0 cursor-pointer rounded-full px-1.5 py-0.5 text-[12px] leading-4 text-[var(--fg-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
            >
              ↗
            </button>
          ) : null}
        </div>
        <span data-metric-figure="" className="truncate whitespace-nowrap text-[clamp(0.95rem,3.6vw,1.08rem)] font-semibold leading-[1.32] tracking-[-0.025em] tabular-nums text-[var(--fg)] sm:text-[clamp(1.25rem,1.75vw,1.625rem)] sm:leading-7">
          <AnimatedValue text={valueText} />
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
  if (count <= 1) return "grid grid-cols-1 gap-2 sm:gap-2.5";
  if (count === 2) return "grid grid-cols-2 gap-2 sm:gap-2.5";
  if (count === 3) return "grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5 [&>*:first-child]:col-span-2 sm:[&>*:first-child]:col-span-1";
  return "grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-2.5";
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
