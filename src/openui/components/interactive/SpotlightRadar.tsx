interface SpotlightRadarProps {
  labels: readonly string[];
  currentScores: readonly number[];
  runnerUpScores: readonly number[] | null;
  primaryLabel?: string;
  secondaryLabel?: string;
}

const CENTER_X = 136;
const CENTER_Y = 98;
const RADIUS = 60;
const LABEL_RADIUS = 88;
const VIEW_W = 304;
const VIEW_H = 204;

function clampScore(value: number | undefined): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value ?? 0)) : 0;
}

function axisPoint(index: number, count: number, fraction: number): { x: number; y: number } {
  const angle = ((-90 + (index * 360) / count) * Math.PI) / 180;
  const radius = RADIUS * fraction;
  return { x: CENTER_X + Math.cos(angle) * radius, y: CENTER_Y + Math.sin(angle) * radius };
}

function polygonPoints(scores: readonly number[], count: number): string {
  return scores
    .map((score, index) => {
      const point = axisPoint(index, count, clampScore(score) / 100);
      return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
    })
    .join(" ");
}

function ringPoints(count: number, fraction: number): string {
  return Array.from({ length: count }, (_, index) => {
    const point = axisPoint(index, count, fraction);
    return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
  }).join(" ");
}

/** Compact geometric radar: Leader polygon over dashed Runner-up on concentric rings, 12px labels. */
export function SpotlightRadar({ labels, currentScores, runnerUpScores, primaryLabel = "Leader", secondaryLabel = "Runner-up" }: SpotlightRadarProps) {
  const count = labels.length;
  if (count < 3) return null;
  const leaderPoints = currentScores.slice(0, count);
  const runnerPoints = runnerUpScores ? runnerUpScores.slice(0, count) : null;
  const leaderVertices = leaderPoints.map((score, index) => axisPoint(index, count, clampScore(score) / 100));

  return (
    <div className="flex flex-col gap-1">
      <svg data-testid="forma-radar" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="mx-auto block h-[164px] w-full max-w-[304px]" role="img" aria-label={runnerUpScores ? `Radar comparing ${primaryLabel} versus ${secondaryLabel} scores across criteria` : `Radar comparing ${primaryLabel} scores across criteria`}>
        {[0.33, 0.66, 1].map((fraction) => (
          <polygon key={fraction} points={ringPoints(count, fraction)} fill="none" strokeWidth={1} style={{ stroke: fraction === 1 ? "var(--line-strong)" : "var(--line)" }} />
        ))}
        {labels.map((_, index) => {
          const end = axisPoint(index, count, 1);
          return <line key={index} x1={CENTER_X} y1={CENTER_Y} x2={end.x} y2={end.y} strokeWidth={1} style={{ stroke: "var(--line)" }} />;
        })}
        {runnerPoints && runnerPoints.length === count ? (
          <polygon points={polygonPoints(runnerPoints, count)} fill="var(--fg-muted)" fillOpacity={0.05} strokeDasharray="3 3" strokeWidth={1.4} style={{ stroke: "var(--fg-muted)" }} />
        ) : null}
        {leaderPoints.length === count ? (
          <>
            <polygon points={polygonPoints(leaderPoints, count)} fill="var(--signal)" fillOpacity={0.16} strokeWidth={1.8} style={{ stroke: "var(--signal)" }} />
            {leaderVertices.map((point, index) => (
              <circle key={index} cx={point.x} cy={point.y} r={2.5} strokeWidth={1} style={{ fill: "var(--signal)", stroke: "var(--surface)" }} />
            ))}
          </>
        ) : null}
        {labels.map((label, index) => {
          const point = axisPoint(index, count, LABEL_RADIUS / RADIUS);
          const angle = ((-90 + (index * 360) / count) * Math.PI) / 180;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const anchor = cos > 0.35 ? "start" : cos < -0.35 ? "end" : "middle";
          const estWidth = label.length * 6.8;
          const shifted = anchor === "start" ? Math.min(point.x, VIEW_W - 8 - estWidth) : anchor === "end" ? Math.max(point.x, 8 + estWidth) : point.x;
          const x = Math.min(VIEW_W - 8, Math.max(8, shifted));
          const y = Math.min(VIEW_H - 8, Math.max(12, point.y + (sin > 0.4 ? 9 : 0)));
          return <text key={`${label}-${index}`} x={x} y={y} textAnchor={anchor} dominantBaseline="middle" fontSize={12} fontWeight={500} style={{ fill: "var(--fg-muted)" }}>{label}</text>;
        })}
      </svg>
      <div className="flex items-center justify-center gap-3 text-[12px] leading-4 text-[var(--fg-muted)]">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--signal)]" />{primaryLabel}</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0 w-4 border-t border-dashed border-[var(--fg-muted)]" />{secondaryLabel}</span>
      </div>
    </div>
  );
}
