import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, type CSSProperties } from "react";
import type { MatrixLanguage } from "./matrixLabels";

interface SpotlightRadarProps {
  lang?: MatrixLanguage;
  labels: readonly string[];
  currentScores: readonly number[];
  runnerUpScores: readonly number[] | null;
  primaryLabel?: string;
  secondaryLabel?: string;
  highlightedAxis?: number | null;
  prioritizedAxis?: number;
  onHoverAxis?: (index: number | null) => void;
  onClickAxis?: (index: number) => void;
}

const VIEW_W = 320;
const VIEW_H = 224;
const CENTER_X = VIEW_W / 2;
const CENTER_Y = VIEW_H / 2;
const RADIUS = 63;
const INK = "var(--ink-data, var(--signal))";
const REST_EPSILON = 0.05;
const MAX_DT_MS = 50;

const clampScore = (value: number | undefined): number =>
  Number.isFinite(value) ? Math.min(100, Math.max(0, value ?? 0)) : 0;

export function radarReady(count: number, scores: readonly number[]) {
  return count >= 3 && count <= 6 && scores.length >= count
    && scores.slice(0, count).every(score => Number.isFinite(score) && score >= 0 && score <= 100);
}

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
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function axisPoint(index: number, count: number, fraction: number): { x: number; y: number } {
  const angle = ((-90 + (index * 360) / count) * Math.PI) / 180;
  const radius = RADIUS * fraction;
  return { x: CENTER_X + Math.cos(angle) * radius, y: CENTER_Y + Math.sin(angle) * radius };
}

function polygonPoints(scores: readonly number[], count: number): string {
  return scores.map((score, index) => {
    const point = axisPoint(index, count, clampScore(score) / 100);
    return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
  }).join(" ");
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
export const SpotlightRadar = memo(function SpotlightRadar({
  lang = "en", labels, currentScores, runnerUpScores, primaryLabel = "Leader", secondaryLabel = "Runner-up",
  highlightedAxis = null, prioritizedAxis = -1, onHoverAxis, onClickAxis,
}: SpotlightRadarProps) {
  const uid = `radar-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const count = labels.length;
  const leaderTarget = radarReady(count, currentScores) ? currentScores.slice(0, count) : [];
  const runnerTarget = runnerUpScores && radarReady(count, runnerUpScores) ? runnerUpScores.slice(0, count) : null;
  const leaderKey = leaderTarget.join(",");
  const runnerKey = runnerTarget ? runnerTarget.join(",") : "";

  const leaderPolyRef = useRef<SVGPolygonElement | null>(null);
  const leaderGlowPolyRef = useRef<SVGPolygonElement | null>(null);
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
      const pts = polygonPoints(leader, n);
      leaderGlowPolyRef.current?.setAttribute("points", pts);
      leaderPolyRef.current?.setAttribute("points", pts);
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
  }, [leaderKey, runnerKey]);

  useEffect(() => () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    lastTsRef.current = null;
  }, []);

  const ringPts = useMemo(() => [0.33, 0.66, 1].map((fraction) => ({ fraction, points: ringPoints(count, fraction) })), [count]);
  const axisEnds = useMemo(() => Array.from({ length: count }, (_, index) => axisPoint(index, count, 1)), [count]);

  if (leaderTarget.length === 0) return null;
  const renderedLeader = renderedLeaderRef.current ?? leaderTarget;
  const renderedRunner = renderedRunnerRef.current;
  const leaderVertices = renderedLeader.map((score, index) => axisPoint(index, count, clampScore(score) / 100));

  const focus = highlightedAxis ?? prioritizedAxis;
  const axis = focus >= 0 && labels[focus] ? focus : null;
  const flow = labels.length >= 5 || labels.some(label => label.length > 18);
  const fr = lang === "fr";
  const radarLabel = fr
    ? `Notes par critère : ${primaryLabel}${runnerTarget ? " et " + secondaryLabel : ""}`
    : `Radar comparing ${primaryLabel}${runnerTarget ? " versus " + secondaryLabel : ""} scores across criteria`;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="forma-radar-plane mx-auto w-full" style={{ contain: "layout style paint" }} data-axis-flow={flow || undefined}>
      <div className="relative mx-auto w-full max-w-[302px]" style={{ aspectRatio: VIEW_W / VIEW_H }}>
      <svg data-testid="forma-radar" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="forma-radar absolute inset-0 h-full w-full" role="img" aria-label={radarLabel}>
        <defs>
          <radialGradient id={`${uid}-fill`} cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor={INK} stopOpacity={0.3} />
            <stop offset="100%" stopColor={INK} stopOpacity={0.07} />
          </radialGradient>
        </defs>
        {ringPts.map(({ fraction, points }) => (
          <polygon key={fraction} points={points} fill="none" strokeWidth={1} style={{ stroke: fraction === 1 ? "var(--line-strong)" : "var(--line)" }} />
        ))}
        {axisEnds.map((end, index) => {
          const active = axis === index;
          return <line key={index} x1={CENTER_X} y1={CENTER_Y} x2={end.x} y2={end.y} strokeWidth={active ? 1.75 : 1} vectorEffect="non-scaling-stroke" style={{ stroke: active ? INK : "var(--line)" }} />;
        })}
        {runnerTarget && runnerTarget.length === count && renderedRunner && renderedRunner.length === count ? (
          <polygon ref={runnerPolyRef} points={polygonPoints(renderedRunner, count)} fill="var(--fg-muted)" fillOpacity={0.08} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" strokeWidth={1.5} style={{ stroke: "var(--fg-muted)" }} />
        ) : null}
        {leaderTarget.length === count ? (
          <>
            <polygon ref={leaderGlowPolyRef} points={polygonPoints(renderedLeader, count)} fill="none" vectorEffect="non-scaling-stroke" strokeWidth={5} strokeOpacity={0.14} stroke={INK} />
            <polygon ref={leaderPolyRef} points={polygonPoints(renderedLeader, count)} fill={`url(#${uid}-fill)`} vectorEffect="non-scaling-stroke" strokeWidth={2.4} stroke={INK} />
            {leaderVertices.map((point, index) => (
              <circle key={index} ref={(node) => { vertexRefs.current[index] = node; }} cx={point.x} cy={point.y} r={axis === index ? 5.5 : 3.8} strokeWidth={1.5} style={{ fill: INK, stroke: "var(--surface)" }} />
            ))}
          </>
        ) : null}
      </svg>
      </div>
      <div className="forma-radar-axes">
        {labels.map((label, index) => {
          const angle = 2 * Math.PI * index / count - Math.PI / 2;
          const cos = Math.cos(angle), sin = Math.sin(angle);
          const align = cos > .35 ? 0 : cos < -.35 ? -100 : -50;
          const style = { "--radar-left": 50 + cos * 24 + "%", "--radar-top": 50 + sin * 39 + "%", "--radar-align": align + "%" } as CSSProperties;
          const scores = `${primaryLabel} ${leaderTarget[index]}` + (runnerTarget ? `, ${secondaryLabel} ${runnerTarget[index]}` : "");
          return onClickAxis ? (
            <button type="button" className="forma-radar-label" key={index} style={style}
              data-active={axis === index} aria-pressed={prioritizedAxis === index}
              aria-label={`${fr ? "Favoriser" : "Prioritize"} ${label}. ${scores}`} title={`${label} · ${scores}`}
              onPointerEnter={() => onHoverAxis?.(index)} onPointerLeave={() => onHoverAxis?.(null)}
              onFocus={() => onHoverAxis?.(index)} onBlur={() => onHoverAxis?.(null)}
              onClick={() => onClickAxis(index)}>{label}</button>
          ) : <span className="forma-radar-label" key={index} style={style}>{label}</span>;
        })}
      </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm leading-snug tabular-nums text-[var(--fg-muted)]">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span aria-hidden="true" className="h-[2.5px] w-3 shrink-0 rounded-full" style={{ background: INK }} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{primaryLabel}</span>{axis !== null && <b>{leaderTarget[axis]}</b>}
        </span>
        {runnerTarget && <span className="inline-flex min-w-0 items-center gap-1.5">
          <span aria-hidden="true" className="h-0 w-4 shrink-0 border-t border-dashed border-[var(--fg-muted)]" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{secondaryLabel}</span>{axis !== null && <b>{runnerTarget[axis]}</b>}
        </span>}
      </div>
    </div>
  );
});
