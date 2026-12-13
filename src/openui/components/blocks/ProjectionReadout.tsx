/** Title and series legend of a projection curve (named series when the program provides them). */
export function ProjectionHead({ title, series, baseline, target, hideLegend = false }: { title: string; series: string; baseline: string | null; target: string | null; hideLegend?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <span className="min-w-[14ch] flex-[1_1_14ch] truncate text-[15px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">{title}</span>
      {!hideLegend ? (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] leading-4 text-[var(--fg-muted)]">
          <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-[2.5px] w-3 rounded-full" style={{ background: "var(--ink-data, var(--signal))" }} />{series}</span>
          {baseline ? <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0 w-3 border-t border-dashed border-[var(--fg-muted)]" />{baseline}</span> : null}
          {target ? <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0 w-3 border-t-2 border-dotted border-[var(--fg-muted)]" />{target}</span> : null}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Horizontal reading above the plot: time, primary value, and optional comparative spread
 * on two-series charts. Always kept inside the chart box and follows the cursor without delay.
 */
export function ProjectionTip({
  x,
  boxWidth,
  when,
  value,
  reference,
  spread,
  spreadTone = "muted",
}: {
  x: number;
  boxWidth: number;
  when: string;
  value: string;
  reference?: string | null;
  spread?: string | null;
  spreadTone?: "positive" | "warning" | "muted";
}) {
  const toneClass =
    spreadTone === "positive"
      ? "text-[var(--positive)]"
      : spreadTone === "warning"
        ? "text-[var(--warning)]"
        : "text-[var(--fg-muted)]";
  return (
    <div
      aria-hidden="true"
      data-chart-readout="true"
      className="pointer-events-none relative z-10 flex min-h-8 w-max max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-0.5 rounded-[12px] border border-[color:var(--glass-capsule-border)] bg-[var(--glass-surface)] px-2.5 py-1 text-[13px] leading-4 tabular-nums [overflow-wrap:anywhere] backdrop-blur-md shadow-[var(--shadow-z2)]"
      style={{ transform: `translateX(clamp(0px, ${x}px - 50%, ${boxWidth}px - 100%))` }}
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

const UNITS: Record<string, string> = { y: "yr", m: "mo", w: "wk", d: "d" };

/** Axis labels at 0, ¼, ½, ¾ and the end of the horizon ("Start", "9 mo", "18 mo", "27 mo", "36 mo"). */
export function axisLabels(horizon: string): string[] {
  const time = /(\d+(?:\.\d+)?)\s*[- ]?\s*(year|yr|month|mo|week|wk|day)s?\b/i.exec(horizon);
  const total = time ? Number(time[1]) : NaN;
  const unit = time?.[2] ? UNITS[time[2][0]!.toLowerCase()] : undefined;
  if (!unit || !Number.isFinite(total) || total <= 0) return ["Start", "25%", "50%", "75%", horizon || "End"];
  return ["Start", ...[0.25, 0.5, 0.75, 1].map((f) => `${Number((total * f).toFixed(1))} ${unit}`)];
}

/** Labels sit under their real abscissa on the plot (plot bounds given as fractions of the box). */
export function ProjectionAxis({ horizon, from, to, compact }: { horizon: string; from: number; to: number; compact?: boolean }) {
  const labels = axisLabels(horizon);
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
