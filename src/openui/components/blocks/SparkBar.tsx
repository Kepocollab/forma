import { defineComponent } from "@openuidev/react-lang";
import type { CSSProperties } from "react";
import { z } from "zod";
import { clamp } from "../../format";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";

const CAPTION_STOPWORDS = new Set(["vs", "the", "a", "an", "of", "per", "to", "for", "and", "at", "on", "in", "is", "as"]);

function normalizeForCompare(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function captionTokens(value: string): string[] {
  return normalizeForCompare(value)
    .replace(/[$€£]/g, "")
    .replace(/,/g, "")
    .split(/[^a-z0-9%]+/)
    .map((token) => token.replace(/%+$/, ""))
    .filter((token) => token.length > 0 && !CAPTION_STOPWORDS.has(token));
}

/** Conservative: suppress only empty, label-contained, token-subset, or majority-overlap numeric captions. */
function isRedundantCaption(label: string, caption: string): boolean {
  const normLabel = normalizeForCompare(label);
  const normCaption = normalizeForCompare(caption);
  if (!normCaption) return true;
  if (normLabel.includes(normCaption)) return true;
  const labelTokens = new Set(captionTokens(label));
  const tokens = captionTokens(caption);
  if (tokens.length === 0) return true;
  if (tokens.every((token) => labelTokens.has(token))) return true;
  const numericTokens = tokens.filter((token) => /\d/.test(token));
  if (numericTokens.length === 0 || !numericTokens.every((token) => labelTokens.has(token))) return false;
  const shared = tokens.filter((token) => labelTokens.has(token)).length;
  return shared / tokens.length >= 0.5;
}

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
    const captionRaw = props.caption?.trim() ?? "";
    const captionText = captionRaw && !isRedundantCaption(props.label, captionRaw) ? captionRaw : null;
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
            className={`forma-bar-grow h-full w-full origin-left rounded-full transition-[transform,background-color] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${fillTone}`}
            style={{ transform: `scaleX(${ratio})`, "--bar-scale": String(ratio) } as CSSProperties}
          />
        </div>
        {captionText ? (
          <span className="truncate text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">{captionText}</span>
        ) : null}
      </div>
    );
  },
});
