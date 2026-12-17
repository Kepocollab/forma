import type { ReactNode } from "react";

/** Series legend row for a projection curve (separated cleanly from title/CTA for Veto #4 density). */
export function ProjectionLegend({ series, baseline, target }: { series: string; baseline: string | null; target: string | null }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] leading-4 text-[var(--fg-muted)]">
      <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-[2.5px] w-3 rounded-full" style={{ background: "var(--ink-data, var(--signal))" }} />{series}</span>
      {baseline ? <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0 w-3 border-t border-dashed border-[var(--fg-muted)]" />{baseline}</span> : null}
      {target ? <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0 w-3 border-t-2 border-dotted border-[var(--fg-muted)]" />{target}</span> : null}
    </div>
  );
}

/** Title bar with optional action slot (`<= 2` text elements in header zone). */
export function ProjectionHead({ title, series, baseline, target, hideLegend = false, action }: {
  title: string; series: string; baseline: string | null; target: string | null; hideLegend?: boolean; action?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">{title}</span>
        {action}
      </div>
      {!hideLegend ? <ProjectionLegend series={series} baseline={baseline} target={target} /> : null}
    </div>
  );
}

/**
 * Horizontal reading above the plot: time, primary value, and optional comparative spread
 * on two-series charts. Always kept inside the chart box and follows the cursor without delay.
 */
export function ProjectionTip({
  x, boxWidth, when, value, reference, spread, spreadTone = "muted",
}: {
  x: number; boxWidth: number; when: string; value: string;
  reference?: string | null; spread?: string | null; spreadTone?: "positive" | "warning" | "muted";
}) {
  const toneClass = spreadTone === "positive" ? "text-[var(--positive)]" : spreadTone === "warning" ? "text-[var(--warning)]" : "text-[var(--fg-muted)]";
  return (
    <div
      aria-hidden="true"
      data-chart-readout="true"
      className="pointer-events-none relative z-10 flex min-h-8 w-max max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-0.5 rounded-[12px] border border-[color:var(--glass-capsule-border)] bg-[var(--glass-surface)] px-2.5 py-1 text-[13px] leading-4 tabular-nums [overflow-wrap:anywhere] backdrop-blur-md shadow-[var(--shadow-z2)]"
      style={{ transform: `translate3d(clamp(0px, ${x}px - 50%, ${boxWidth}px - 100%), 0, 0)` }}
    >
      <span className="text-[var(--fg-muted)]">{when}</span>
      <span className="font-semibold text-[var(--fg)]">{value}</span>
      {reference ? <span className="inline-flex items-center gap-1 text-[var(--fg-muted)]">
        <span className="h-0 w-3 shrink-0 border-t border-dashed" />{reference}
      </span> : null}
      {spread ? <span className={`text-[12px] font-medium ${toneClass}`}>{spread}</span> : null}
    </div>
  );
}

/** Compact goal-crossing chip shown when the primary curve reaches target. */
export function ProjectionGoalChip({ when, lang = "en" }: { when: string; lang?: "fr" | "en" }) {
  const label = lang === "fr" ? `Objectif · ${when}` : `Goal · ${when}`;
  return (
    <span
      data-testid="forma-goal-hit"
      className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] font-medium leading-4 tabular-nums text-[var(--fg)]"
    >
      <span
        aria-hidden="true"
        className="inline-block h-2.5 w-2.5 shrink-0 rotate-45 rounded-[2px] border border-[color:var(--surface)] bg-[var(--positive)]"
      />
      {label}
    </span>
  );
}

const UNITS_EN: Record<string, string> = { y: "yr", m: "mo", w: "wk", d: "d" };

function resolveUnitKey(raw: string): "y" | "m" | "w" | "d" | undefined {
  const token = raw.toLowerCase();
  if (/^[ya]/.test(token)) return "y";
  if (token.startsWith("m")) return "m";
  if (/^[ws]/.test(token)) return "w";
  if (/^[dj]/.test(token)) return "d";
  return undefined;
}

function formatAxisUnit(key: "y" | "m" | "w" | "d", value: number, lang: "fr" | "en"): string {
  if (lang !== "fr") return UNITS_EN[key]!;
  if (key === "y") return value > 1 ? "ans" : "an";
  if (key === "m") return "mois";
  if (key === "w") return "sem";
  return "j";
}

/** Axis labels at 0, ¼, ½, ¾ and the end of the horizon ("Start", "9 mo", "18 mo", "27 mo", "36 mo"). */
export function axisLabels(horizon: string, lang: "fr" | "en" = "en"): string[] {
  const fr = lang === "fr";
  const time = /(\d+(?:\.\d+)?)\s*[- ]?\s*(year|yr|month|mo|week|wk|day|an|ann[eé]e|mois|semaine|sem|jour|j)s?\b/i.exec(horizon);
  const total = time ? Number(time[1]) : NaN;
  const rawKey = time?.[2] ? resolveUnitKey(time[2]) : undefined;
  if (!rawKey || !Number.isFinite(total) || total <= 0) {
    return [fr ? "Début" : "Start", "25%", "50%", "75%", horizon || (fr ? "Fin" : "End")];
  }
  const useMonths = rawKey === "y" && (total * 10) % 4 !== 0 && Number.isInteger(total * 3);
  const unitKey = useMonths ? "m" : rawKey;
  const span = useMonths ? total * 12 : total;
  return [
    fr ? "Début" : "Start",
    ...[0.25, 0.5, 0.75, 1].map((f) => {
      const value = Number((span * f).toFixed(1));
      return `${value} ${formatAxisUnit(unitKey, value, lang)}`;
    }),
  ];
}

/** Labels sit under their real abscissa on the plot (plot bounds given as fractions of the box). */
export function ProjectionAxis({
  horizon, from, to, compact, lang = "en",
}: { horizon: string; from: number; to: number; compact?: boolean; lang?: "fr" | "en" }) {
  const labels = axisLabels(horizon, lang);
  return (
    <div className="relative h-4 text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
      {labels.map((label, index) => {
        if (compact && index % 2 !== 0) return null;
        const at = (from + ((to - from) * index) / (labels.length - 1)) * 100;
        const shift = index === 0 ? "0%" : index === labels.length - 1 ? "-100%" : "-50%";
        return <span key={index} title={label} className="absolute top-0 truncate" style={{ maxWidth: compact ? "28%" : "16%", left: `${at}%`, transform: `translateX(${shift})` }}>{label}</span>;
      })}
    </div>
  );
}
