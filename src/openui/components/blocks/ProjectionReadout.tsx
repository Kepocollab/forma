import { clamp } from "../../format";

/** Title and series legend of a projection curve (named series when the program provides them). */
export function ProjectionHead({ title, series, baseline, target }: { title: string; series: string; baseline: string | null; target: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <span className="min-w-0 basis-full truncate text-[15px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)] sm:flex-1">{title}</span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] leading-4 text-[var(--fg-muted)]">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-[2.5px] w-3 rounded-full bg-[var(--signal)]" />{series}</span>
        {baseline ? <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0 w-3 border-t border-dashed border-[var(--fg-muted)]" />{baseline}</span> : null}
        {target ? <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-px w-3 bg-[var(--fg-muted)]" />Target</span> : null}
      </span>
    </div>
  );
}

/**
 * Horizontal reading above the plot: time on the left, value on the right. 156 px by default,
 * wider for long values, always kept inside the chart box. It follows the cursor without delay.
 */
export function ProjectionTip({ x, boxWidth, when, value }: { x: number; boxWidth: number; when: string; value: string }) {
  const width = Math.max(156, 40 + (when.length + value.length) * 7.4);
  const left = clamp(x - width / 2, 0, Math.max(0, boxWidth - width));
  return (
    <div
      aria-hidden="true"
      data-chart-readout="true"
      className="pointer-events-none absolute left-0 top-0 z-10 flex h-[31.5px] items-center justify-center gap-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[13px] leading-none tabular-nums shadow-[0_6px_18px_rgba(0,0,0,0.14)]"
      style={{ width: `${width}px`, transform: `translate3d(${left}px,0,0)` }}
    >
      <span className="text-[var(--fg-muted)]">{when}</span>
      <span className="font-semibold text-[var(--fg)]">{value}</span>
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
export function ProjectionAxis({ horizon, from, to }: { horizon: string; from: number; to: number }) {
  const labels = axisLabels(horizon);
  return (
    <div className="relative h-4 text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
      {labels.map((label, index) => {
        const at = (from + ((to - from) * index) / (labels.length - 1)) * 100;
        const shift = index === 0 ? "0%" : index === labels.length - 1 ? "-100%" : "-50%";
        return <span key={index} className="absolute top-0 whitespace-nowrap" style={{ left: `${at}%`, transform: `translateX(${shift})` }}>{label}</span>;
      })}
    </div>
  );
}
