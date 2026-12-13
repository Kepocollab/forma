import { defineComponent } from "@openuidev/react-lang";
import { RatioTrace } from "./useFactTrace";
import { z } from "zod";
import { clamp } from "../../format";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";

const CAPTION_STOPWORDS = new Set(["vs", "the", "a", "an", "of", "per", "to", "for", "and", "at", "on", "in", "is", "as"]);
const QUARTILES = [25, 50, 75] as const;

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
    const labelText = typeof props.label === "string" ? props.label : String(props.label ?? "");
    const captionRaw = typeof props.caption === "string" ? props.caption.trim() : "";
    const isCapBar = /\b(cap|limit|ceiling|burn|budget)\b/i.test(`${labelText} ${captionRaw}`);
    const isOverCap = isCapBar && rawRatio > 1.001;
    const pct = isOverCap ? Math.round(rawRatio * 100) : Math.round(ratio * 100);
    const captionText = captionRaw && !isRedundantCaption(labelText, captionRaw) ? captionRaw : null;
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);

    const fillStyle = isOverCap
      ? {
          transform: `scaleX(${ratio})`,
          background: "linear-gradient(90deg, var(--warning) 0%, var(--prism-warm) 100%)",
          boxShadow: "0 0 14px color-mix(in srgb, var(--prism-warm) 55%, transparent), inset 0 1px 0 rgba(255,255,255,0.28)",
        }
      : {
          transform: `scaleX(${ratio})`,
          background: "linear-gradient(90deg, color-mix(in srgb, var(--ink-data, var(--signal)) 74%, var(--violet, var(--signal))), var(--ink-data, var(--signal)))",
          boxShadow: "0 0 12px color-mix(in srgb, var(--ink-data, var(--signal)) 42%, transparent), inset 0 1px 0 rgba(255,255,255,0.26)",
        };

    return (
      <div
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-overcap={isOverCap ? "true" : "false"}
        className={`forma-reveal flex cursor-default flex-col gap-1.5 py-0.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 truncate text-[13px] font-medium leading-5 text-[var(--fg)]">
            {props.label}
          </span>
          <span className={`min-w-[3.4ch] shrink-0 whitespace-nowrap text-right text-[13px] font-semibold tabular-nums ${isOverCap ? "text-[var(--prism-warm)]" : "text-[var(--fg)]"}`}>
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
          className="relative h-3 w-full overflow-hidden rounded-full bg-[var(--surface-alt)] shadow-[inset_0_1px_2px_rgba(0,0,0,0.18)]"
        >
          {QUARTILES.map((q) => (
            <span
              key={q}
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 z-10 w-px bg-[var(--line-strong)] opacity-35"
              style={{ left: `${q}%` }}
            />
          ))}
          <div
            className="h-full w-full origin-left rounded-full transition-transform duration-300 ease-[var(--ease-morph)] motion-reduce:transition-none"
            style={fillStyle}
          />
          {ratio > 0.03 ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 z-20 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[left] duration-300 ease-[var(--ease-morph)] motion-reduce:transition-none"
              style={{
                left: `calc(${ratio * 100}% - 4px)`,
                background: isOverCap ? "var(--prism-warm)" : "var(--ink-data, var(--signal))",
                boxShadow: isOverCap
                  ? "0 0 10px var(--prism-warm), 0 0 3px #fff"
                  : "0 0 10px var(--ink-data, var(--signal)), 0 0 3px #fff",
              }}
            />
          ) : null}
          <RatioTrace ratio={ratio} />
        </div>
        {captionText ? (
          <span className="truncate text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">{captionText}</span>
        ) : null}
      </div>
    );
  },
});
