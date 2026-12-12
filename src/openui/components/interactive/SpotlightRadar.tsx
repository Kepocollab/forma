import { useEffect, useLayoutEffect, useRef } from "react";

interface SpotlightRadarProps {
  labels: readonly string[];
  currentScores: readonly number[];
  runnerUpScores: readonly number[] | null;
  primaryLabel?: string;
  secondaryLabel?: string;
  highlightedAxis?: number | null;
  onHoverAxis?: (index: number | null) => void;
  onClickAxis?: (index: number) => void;
}

const CENTER_X = 136;
const CENTER_Y = 98;
const RADIUS = 65;
const LABEL_RADIUS = 91;
const VIEW_W = 304;
const VIEW_H = 204;
const REST_EPSILON = 0.05;
const MAX_DT_MS = 50;

const clampScore = (value: number | undefined): number =>
  Number.isFinite(value) ? Math.min(100, Math.max(0, value ?? 0)) : 0;

const clampScores = (scores: readonly number[]): number[] => scores.map((score) => clampScore(score));

function sameScores(a: readonly number[] | null, b: readonly number[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function stepScores(current: number[], target: readonly number[], dtMs: number): boolean {
  const factor = 1 - Math.exp(-(Math.min(Math.max(dtMs, 0), MAX_DT_MS) / 1000) * 18);
  let maxDelta = 0;
  for (let i = 0; i < current.length; i += 1) {
    const next = current[i]! + (target[i]! - current[i]!) * factor;
    maxDelta = Math.max(maxDelta, Math.abs(target[i]! - next));
    current[i] = next;
  }
  return maxDelta < REST_EPSILON;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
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

/**
 * Compact geometric radar with zero-reconcile bare-metal SVG rAF morphing
 * (zero React re-renders per animation frame) and interactive axis brushing.
 */
export function SpotlightRadar({
  labels,
  currentScores,
  runnerUpScores,
  primaryLabel = "Leader",
  secondaryLabel = "Runner-up",
  highlightedAxis = null,
  onHoverAxis,
  onClickAxis,
}: SpotlightRadarProps) {
  const count = labels.length;
  const leaderTarget = clampScores(currentScores.slice(0, count));
  const runnerTarget = runnerUpScores ? clampScores(runnerUpScores.slice(0, count)) : null;

  const leaderPolyRef = useRef<SVGPolygonElement | null>(null);
  const runnerPolyRef = useRef<SVGPolygonElement | null>(null);
  const vertexRefs = useRef<Array<SVGCircleElement | null>>([]);
  const renderedLeaderRef = useRef<number[] | null>(null);
  const renderedRunnerRef = useRef<number[] | null>(null);
  const exactLeaderRef = useRef<number[] | null>(null);
  const exactRunnerRef = useRef<number[] | null>(null);
  const animLeaderRef = useRef<number[] | null>(null);
  const animRunnerRef = useRef<number[] | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const countRef = useRef(count);
  countRef.current = count;

  if (renderedLeaderRef.current === null) {
    renderedLeaderRef.current = [...leaderTarget];
    renderedRunnerRef.current = runnerTarget ? [...runnerTarget] : null;
    exactLeaderRef.current = [...leaderTarget];
    exactRunnerRef.current = runnerTarget ? [...runnerTarget] : null;
  }
  const leaderChanged = !sameScores(exactLeaderRef.current, leaderTarget);
  const runnerChanged = !sameScores(exactRunnerRef.current, runnerTarget);
  if (leaderChanged || runnerChanged) {
    const reduced = prefersReducedMotion();
    if (leaderChanged) {
      exactLeaderRef.current = [...leaderTarget];
      if (reduced || renderedLeaderRef.current!.length !== leaderTarget.length) {
        renderedLeaderRef.current = [...leaderTarget];
        animLeaderRef.current = null;
      } else {
        animLeaderRef.current = [...leaderTarget];
      }
    }
    if (runnerChanged) {
      exactRunnerRef.current = runnerTarget ? [...runnerTarget] : null;
      if (runnerTarget === null || reduced || !renderedRunnerRef.current || renderedRunnerRef.current!.length !== runnerTarget.length) {
        renderedRunnerRef.current = runnerTarget ? [...runnerTarget] : null;
        animRunnerRef.current = null;
      } else {
        animRunnerRef.current = [...runnerTarget];
      }
    }
  }

  const paintToDom = () => {
    const n = countRef.current;
    const leader = renderedLeaderRef.current;
    if (leader && leader.length === n) {
      leaderPolyRef.current?.setAttribute("points", polygonPoints(leader, n));
      for (let i = 0; i < n; i += 1) {
        const dot = vertexRefs.current[i];
        if (!dot) continue;
        const pt = axisPoint(i, n, clampScore(leader[i]) / 100);
        dot.setAttribute("cx", pt.x.toFixed(1));
        dot.setAttribute("cy", pt.y.toFixed(1));
      }
    }
    const runner = renderedRunnerRef.current;
    if (runner && runner.length === n) {
      runnerPolyRef.current?.setAttribute("points", polygonPoints(runner, n));
    }
  };

  const startLoop = () => {
    if (rafRef.current !== null) return;
    const tick = (ts: number) => {
      rafRef.current = null;
      const leader = renderedLeaderRef.current;
      if (!leader || (!animLeaderRef.current && !animRunnerRef.current)) { lastTsRef.current = null; return; }
      const dt = lastTsRef.current === null ? 16.7 : ts - lastTsRef.current;
      lastTsRef.current = ts;
      let done = true;
      if (animLeaderRef.current) done = stepScores(leader, animLeaderRef.current, dt) && done;
      const runner = renderedRunnerRef.current;
      if (animRunnerRef.current && runner) done = stepScores(runner, animRunnerRef.current, dt) && done;
      if (done) {
        if (exactLeaderRef.current) renderedLeaderRef.current = [...exactLeaderRef.current];
        renderedRunnerRef.current = exactRunnerRef.current ? [...exactRunnerRef.current] : null;
        animLeaderRef.current = null;
        animRunnerRef.current = null;
        lastTsRef.current = null;
      }
      paintToDom();
      if (!done) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  useLayoutEffect(() => {
    if (animLeaderRef.current || animRunnerRef.current) {
      paintToDom();
      startLoop();
    }
  });

  useEffect(() => () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    lastTsRef.current = null;
  }, []);

  if (count < 3) return null;
  const renderedLeader = renderedLeaderRef.current ?? leaderTarget;
  const renderedRunner = renderedRunnerRef.current;
  const leaderVertices = renderedLeader.map((score, index) => axisPoint(index, count, clampScore(score) / 100));

  return (
    <div className="flex flex-col gap-1">
      <svg data-testid="forma-radar" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="mx-auto block h-[154px] w-full max-w-[304px]" role="img" aria-label={runnerUpScores ? `Radar comparing ${primaryLabel} versus ${secondaryLabel} scores across criteria` : `Radar comparing ${primaryLabel} scores across criteria`}>
        {[0.33, 0.66, 1].map((fraction) => (
          <polygon key={fraction} points={ringPoints(count, fraction)} fill="none" strokeWidth={1} style={{ stroke: fraction === 1 ? "var(--line-strong)" : "var(--line)" }} />
        ))}
        {labels.map((_, index) => {
          const end = axisPoint(index, count, 1);
          const active = highlightedAxis === index;
          return (
            <line
              key={index}
              x1={CENTER_X} y1={CENTER_Y} x2={end.x} y2={end.y}
              strokeWidth={active ? 1.5 : 1}
              style={{ stroke: active ? "var(--signal)" : "var(--line)", opacity: active ? 0.72 : 1 }}
            />
          );
        })}
        {runnerTarget && runnerTarget.length === count && renderedRunner && renderedRunner.length === count ? (
          <polygon ref={runnerPolyRef} points={polygonPoints(renderedRunner, count)} fill="var(--fg-muted)" fillOpacity={0.05} strokeDasharray="3 3" strokeWidth={1.4} style={{ stroke: "var(--fg-muted)" }} />
        ) : null}
        {leaderTarget.length === count ? (
          <>
            <polygon ref={leaderPolyRef} points={polygonPoints(renderedLeader, count)} fill="var(--signal)" fillOpacity={0.16} strokeWidth={1.8} style={{ stroke: "var(--signal)" }} />
            {leaderVertices.map((point, index) => {
              const active = highlightedAxis === index;
              return (
                <circle
                  key={index}
                  ref={(node) => { vertexRefs.current[index] = node; }}
                  cx={point.x} cy={point.y}
                  r={active ? 3.8 : 2.5}
                  strokeWidth={1}
                  style={{ fill: "var(--signal)", stroke: "var(--surface)" }}
                />
              );
            })}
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
          const active = highlightedAxis === index;
          return (
            <text
              key={`${label}-${index}`}
              x={x} y={y}
              textAnchor={anchor}
              dominantBaseline="middle"
              fontSize={12}
              fontWeight={active ? 600 : 500}
              className={onClickAxis ? "cursor-pointer select-none" : undefined}
              style={{ fill: active ? "var(--fg)" : "var(--fg-muted)" }}
              onPointerEnter={() => onHoverAxis?.(index)}
              onPointerLeave={() => onHoverAxis?.(null)}
              onClick={() => onClickAxis?.(index)}
            >
              {label}
            </text>
          );
        })}
      </svg>
      <div className="flex items-center justify-center gap-3 text-[12px] leading-4 text-[var(--fg-muted)]">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-[2.5px] w-3 rounded-full bg-[var(--signal)]" />{primaryLabel}</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0 w-4 border-t border-dashed border-[var(--fg-muted)]" />{secondaryLabel}</span>
      </div>
    </div>
  );
}
