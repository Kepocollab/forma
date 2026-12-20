import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { LiquidValue } from "../interactive/interactiveMotion";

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
    'One KPI well: a label, an already-formatted value (e.g. "517,50 €" or "517.50 EUR"), and an optional delta string. tone colors the delta: neutral for facts, positive for gains, signal for focus, warning for risk.',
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
        className={`relative flex min-w-0 cursor-default flex-col justify-start gap-1.5 bg-[var(--surface)] px-3.5 py-3 sm:px-4 sm:py-3.5 only:flex-row only:flex-wrap only:items-center only:justify-between only:gap-x-4 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="min-w-0 whitespace-normal break-words text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
            {labelText}
          </span>
          {interactive ? (
            <button
              type="button"
              onClick={(e) => openProv(e.currentTarget)}
              aria-label={`Source: ${labelText}`}
              data-testid={`provenance-trigger-${sourceRef}`}
              className="forma-press forma-focus-glow inline-flex min-h-[24px] min-w-[24px] [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full px-1.5 py-0.5 text-[12px] leading-4 text-[var(--fg-muted)] transition-colors duration-150 motion-reduce:transition-none [@media(hover:hover)]:hover:bg-[var(--surface-hover)] [@media(hover:hover)]:hover:text-[var(--fg)]"
            >
              ↗
            </button>
          ) : null}
        </div>
        <span
          data-metric-figure=""
          className="min-w-0 whitespace-normal break-words [overflow-wrap:anywhere] text-[clamp(0.98rem,3.6vw,1.125rem)] font-semibold leading-[1.25] tracking-[-0.024em] tabular-nums text-[var(--fg)] sm:text-[clamp(1.0625rem,1.55vw,1.375rem)] sm:leading-[1.28]"
        >
          <LiquidValue text={valueText} numericOnly />
        </span>
        {deltaText ? (
          <span className={`min-w-0 whitespace-normal break-words text-[12px] font-medium leading-4 tabular-nums ${toneClass[tone]}`}>
            {deltaText}
          </span>
        ) : null}
      </div>
    );
  },
});

function gridClass(count: number): string {
  if (count <= 1) return "grid grid-cols-1";
  if (count === 2) return "grid grid-cols-2";
  if (count === 3) return "grid grid-cols-2 sm:grid-cols-3 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1";
  if (count === 5) return "grid grid-cols-2 sm:grid-cols-3 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child]:col-span-2";
  if (count === 6) return "grid grid-cols-2 sm:grid-cols-3";
  return "grid grid-cols-2 sm:grid-cols-4 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1";
}

export const MetricStrip = defineComponent({
  name: "MetricStrip",
  description:
    "A responsive 2–4 column row of MetricTile blocks. Use for the top-line numbers of an invoice, receipt, or summary; pass tiles most important first.",
  props: z.object({ items: z.array(MetricTile.ref) }),
  component: ({ props, renderNode, bindSource }) => {
    const items = props.items ?? [];
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    return (
      <div
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-metric-strip=""
        className={`forma-reveal overflow-hidden rounded-[18px] border border-[color:var(--line)] bg-[var(--line)] shadow-[var(--shadow-card)] gap-px ${gridClass(items.length)} ${patchClass(isPatched, pulseKey)}`}
      >
        {renderNode(items)}
      </div>
    );
  },
});
