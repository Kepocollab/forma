import { readHorizon } from "./projectionSample";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { z } from "zod";
import { clamp } from "../../format";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { PLOT_B, PLOT_L, PLOT_R, PLOT_T, VIEW_H, VIEW_W, buildProjectionGeometry, projectionPaths, resolveProjectionModel, type ProjectionGeometry } from "./projectionMath";
import { cloneFrame, frameFromGeometry, niceTickValue, pointAtFraction, prefersReducedMotion, prepareAnimation, stepFrame, type LiquidFrame } from "./projectionLiquid";
import { breakEvenLabel, compactAmount, preciseAmount } from "./projectionFormat";
import { AnimatedValue } from "./AnimatedValue";
import { ProjectionAxis, ProjectionHead, ProjectionTip } from "./ProjectionReadout";
import { SculptBar, SculptLayer, useSculpt } from "./projectionSculpt";

export const ProjectionChart = defineComponent({
  name: "ProjectionChart",
  description:
    "Interactive reactive SVG projection curve from numeric points. Supports optional horizonLabel, target threshold line, baseline comparison curve, currency symbol, and the names of both series (seriesLabel, baselineLabel) shown in the legend and the comparison. Bind sculpt to the $parameter the primary series is directly proportional to (a savings rate, a monthly amount) with sculptMin, sculptMax and sculptLabel to offer a Sculpt action that drags the curve end and writes the parameter back; leave it out when the series has an offset or no such parameter (the curve stays read-only).",
  props: z.object({
    title: z.string(),
    points: z.array(z.number()),
    horizonLabel: z.string().optional(),
    target: z.number().optional(),
    baseline: z.array(z.number()).optional(),
    symbol: z.string().optional(),
    seriesLabel: z.string().optional(),
    baselineLabel: z.string().optional(),
    sculpt: reactive(z.number()).optional(),
    sculptMin: z.number().optional(),
    sculptMax: z.number().optional(),
    sculptLabel: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const gradientId = `forma-proj-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const [active, setActive] = useState<number | null>(null);
    const dragging = useRef(false);
    const chartBoxRef = useRef<HTMLDivElement | null>(null);
    const [chartBox, setChartBox] = useState({ w: 0, h: 0 });
    useEffect(() => {
      const box = chartBoxRef.current; if (!box) return;
      const sync = (): void => setChartBox({ w: box.clientWidth, h: box.clientHeight });
      sync();
      const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null; observer?.observe(box);
      return () => observer?.disconnect();
    }, []);
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const rawPoints = props.points ?? [];
    const sculptField = useStateField("sculpt", props.sculpt);
    const sculptLabel = props.sculptLabel ?? "Parameter";
    const sculpt = useSculpt({ field: props.sculpt === undefined ? null : sculptField, min: props.sculptMin, max: props.sculptMax }, rawPoints, props.baseline ?? null, props.target ?? null);
    const frozen = sculpt.session?.domain ?? null;

    // Static spline geometry, recomputed only on series changes — never on scrubs.
    const geometry = useMemo(
      () => buildProjectionGeometry({ rawPoints: props.points ?? [], rawBaseline: props.baseline, rawTarget: props.target, rawSymbol: props.symbol, rawDomain: frozen }),
      [props.points, props.baseline, props.target, props.symbol, frozen],
    );
    const refPath = useMemo(() => (sculpt.session ? buildProjectionGeometry({ rawPoints: sculpt.session.values, rawDomain: sculpt.session.domain }).primaryPath : null), [sculpt.session]);
    const m = useMemo(() => resolveProjectionModel(geometry, active), [geometry, active]);

    // Liquid rAF morph: SVG paints from renderedRef, gliding via 1 - exp(-dt * 18), stopping at rest (< 0.05px); reduced motion snaps.
    const [, setFrameTick] = useState(0);
    const renderedRef = useRef<LiquidFrame | null>(null);
    const exactRef = useRef<LiquidFrame | null>(null);
    const animRef = useRef<LiquidFrame | null>(null);
    const prevGeometryRef = useRef<ProjectionGeometry | null>(null); const geometryCountRef = useRef(0);
    const rafRef = useRef<number | null>(null);
    const lastTsRef = useRef<number | null>(null);
    if (prevGeometryRef.current !== geometry) {
      prevGeometryRef.current = geometry; geometryCountRef.current += 1;
      const exact = frameFromGeometry(geometry);
      exactRef.current = exact;
      // Direct manipulation never glides: a sculpted curve follows the pointer frame for frame.
      if (!renderedRef.current || geometry.count === 0 || prefersReducedMotion() || frozen) {
        renderedRef.current = cloneFrame(exact);
        animRef.current = null;
      } else {
        const prep = prepareAnimation(renderedRef.current, exact);
        if (prep.done) { renderedRef.current = cloneFrame(exact); animRef.current = null; }
        else { renderedRef.current = prep.from; animRef.current = prep.to; }
      }
    }
    const startLiquidLoop = () => {
      if (rafRef.current !== null) return;
      const tick = (ts: number) => {
        rafRef.current = null;
        const anim = animRef.current;
        const cur = renderedRef.current;
        if (!anim || !cur) { lastTsRef.current = null; return; }
        const dt = lastTsRef.current === null ? 16.7 : ts - lastTsRef.current;
        lastTsRef.current = ts;
        const done = stepFrame(cur, anim, dt);
        if (done) { renderedRef.current = cloneFrame(exactRef.current ?? anim); animRef.current = null; lastTsRef.current = null; }
        setFrameTick((n) => n + 1);
        if (!done) rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    };
    useEffect(() => { if (animRef.current) startLiquidLoop(); }, [geometry]);
    useEffect(() => () => { if (rafRef.current !== null) cancelAnimationFrame(rafRef.current); rafRef.current = null; lastTsRef.current = null; }, []);
    // Mount-only draw-in gate: skipped once hydrated/morphing (showDrawIn) and stripped after the sweep.
    const [chartDrawIn, setChartDrawIn] = useState(true);
    useEffect(() => { const t = window.setTimeout(() => setChartDrawIn(false), 640); return () => window.clearTimeout(t); }, []);

    if (rawPoints.length === 0) {
      return (
        <div
          {...bind}
          {...patchAttrs(isPatched, pulseKey)}
          className={`forma-reveal flex min-w-0 flex-col gap-2 rounded-[18px] bg-[var(--surface-alt)] p-4 ${patchClass(isPatched, pulseKey)}`}
        >
          <span className="truncate text-[13px] font-medium leading-5 text-[var(--fg)]">{props.title}</span>
          <div className="flex h-[112px] items-center justify-center">
            <span className="text-[12px] leading-4 text-[var(--fg-muted)]">No projection points yet</span>
          </div>
        </div>
      );
    }

    const money = (v: number) => `${v < 0 ? "-" : ""}${m.symbol}${preciseAmount(Math.abs(v))}`;
    const tick = (v: number) => `${v < 0 ? "-" : ""}${m.symbol}${compactAmount(v, 1)}`;
    const versus = m.hasBaseline ? `vs ${(props.baselineLabel ?? "base").toLowerCase()}` : "vs start";
    const tone =
      m.delta > 0 ? "text-[var(--positive)]" : m.delta < 0 ? "text-[var(--warning)]" : "text-[var(--fg-muted)]";
    const rf = renderedRef.current as LiquidFrame;
    const showDrawIn = chartDrawIn && animRef.current === null && geometryCountRef.current <= 1;
    const rp = animRef.current ? projectionPaths(rf.primary, rf.basePts) : geometry;
    const scrubFrac = m.index === null ? 0 : m.last === 0 ? 0 : m.index / m.last;
    const cursor = animRef.current && m.index !== null ? pointAtFraction(rf.primary, scrubFrac) : m.cursor;
    const baseCursorR = animRef.current && m.index !== null ? pointAtFraction(rf.basePts, scrubFrac) : m.baseCursor;
    const endR = rf.primary.length > 0 ? rf.primary[rf.primary.length - 1]! : null;
    const rbe = rf.breakEven ?? m.breakEven;
    const scale = Math.min(chartBox.w / VIEW_W, chartBox.h / VIEW_H);
    // Axis labels stay 12 CSS px whatever the chart width (the SVG itself scales with its box).
    const textSize = chartBox.w > 0 ? 12 / (chartBox.w / VIEW_W) : 12;
    const pillX = clamp(chartBox.w / 2 + ((cursor?.x ?? 0) - VIEW_W / 2) * scale, 0, chartBox.w);
    const when = readHorizon(props.horizonLabel ?? "", scrubFrac);
    const be = m.breakEven;
    const beLabel = be ? breakEvenLabel(props.horizonLabel ?? "", be.fraction, m.crossingCount) : null;
    const bePillW = beLabel ? beLabel.length * 7.2 + 22 : 0;
    const bePillLeft = rbe ? clamp(rbe.x - bePillW / 2, PLOT_L + 4, PLOT_R - bePillW - 4) : 0;
    const bePillTop = rbe ? clamp(rbe.y - 27, PLOT_T + 2, PLOT_B - 24) : 0;
    const beOffX = rbe ? bePillLeft - rbe.x : 0, beOffY = rbe ? bePillTop - rbe.y : 0;
    const primary0 = geometry.values[0] ?? 0, base0 = geometry.baseline?.[0];
    const showNoBreakEven = m.hasBaseline && be === null && base0 !== undefined && primary0 < base0;

    const scrubFromEvent = (event: PointerEvent<SVGSVGElement>) => {
      const matrix = event.currentTarget.getScreenCTM();
      if (!matrix?.a || m.last <= 0) return;
      const localX = (event.clientX - matrix.e) / matrix.a;
      setActive(clamp((localX - PLOT_L) / (PLOT_R - PLOT_L), 0, 1) * m.last);
    };

    const handleKey = (event: KeyboardEvent<SVGSVGElement>) => {
      const steps: Record<string, number | null> = {
        ArrowLeft: Math.max(0, Math.ceil(m.index ?? m.last) - 1), ArrowRight: Math.min(m.last, Math.floor(m.index ?? m.last) + 1),
        Home: 0, End: m.last, Escape: null,
      };
      if (!(event.key in steps)) return;
      event.preventDefault();
      const box = chartBoxRef.current; if (box) setChartBox({ w: box.clientWidth, h: box.clientHeight });
      setActive(steps[event.key] ?? null);
    };


    return (
      <div
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        className={`forma-reveal flex min-w-0 flex-col gap-2.5 rounded-[18px] bg-[var(--surface-alt)] p-4 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <div className="min-w-0 flex-1"><ProjectionHead title={props.title} series={props.seriesLabel ?? "Projected"} baseline={m.hasBaseline ? props.baselineLabel ?? "Base" : null} target={m.target !== null} /></div>
          <SculptBar sculpt={sculpt} label={sculptLabel} />
          {showNoBreakEven ? <span data-testid="forma-no-breakeven" className="inline-flex items-center whitespace-nowrap rounded-full border border-[color:var(--line)] bg-[var(--surface)] px-2 py-0.5 text-[12px] leading-4 text-[var(--fg-muted)]">No break-even in horizon</span> : null}
        </div>

        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-[28px] sm:text-[32px] font-semibold leading-[43px] tracking-[-0.03em] tabular-nums text-[var(--fg)]">{cursor ? money(Math.round(m.value)) : <AnimatedValue text={money(m.value)} />}</span>
          </div>
          {m.last > 0 ? (
            <span className={`shrink-0 text-[13px] font-medium leading-5 tabular-nums ${tone}`}>
              {`${m.delta > 0 ? "+" : m.delta < 0 ? "-" : ""}${m.symbol}${preciseAmount(Math.round(Math.abs(m.delta)))} ${versus}`}
            </span>
          ) : null}
        </div>

        <div ref={chartBoxRef} className="relative pt-[38px]">
          {cursor ? <ProjectionTip x={pillX} boxWidth={chartBox.w} when={when} value={money(Math.round(m.value))} /> : null}

          <svg
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} role="slider" aria-label={`${props.title} projection curve`}
            aria-valuemin={0} aria-valuemax={m.last} aria-valuenow={m.index ?? m.last} aria-orientation="horizontal" tabIndex={0}
            aria-valuetext={`${m.index === null ? "Final" : Number.isInteger(m.index) ? `Point ${m.index + 1} of ${m.count}` : when}: ${money(m.value)}`}
            className="w-full cursor-crosshair touch-pan-y select-none rounded-[6px] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
            onKeyDown={handleKey} onBlur={() => { if (!dragging.current) setActive(null); }}
            onPointerDown={(event) => { dragging.current = true; event.currentTarget.focus({ preventScroll: true }); event.currentTarget.setPointerCapture(event.pointerId); scrubFromEvent(event); }}
            onPointerMove={(event) => { if (event.pointerType === "touch" && !dragging.current) return; scrubFromEvent(event); }}
            onPointerUp={(event) => { dragging.current = false; if (event.pointerType === "touch") setActive(null); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
            onPointerCancel={() => { dragging.current = false; setActive(null); }} onPointerLeave={() => { if (!dragging.current) setActive(null); }}
          >
            <defs>
              <linearGradient id={gradientId + "-reading"} gradientUnits="userSpaceOnUse" x1={PLOT_L} x2={PLOT_R} y1={0} y2={0}>
                <stop offset={scrubFrac} stopColor="var(--signal)" />
                <stop offset={scrubFrac} stopColor="var(--signal)" stopOpacity={0.29} />
              </linearGradient>
              <clipPath id={gradientId + "-walked"}><rect x={0} y={0} width={cursor ? cursor.x : VIEW_W} height={VIEW_H} /></clipPath>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" style={{ stopColor: "var(--signal)", stopOpacity: "var(--chart-area-op)" }} />
                <stop offset="100%" style={{ stopColor: "var(--signal)", stopOpacity: 0 }} />
              </linearGradient>
              <linearGradient id={`${gradientId}-win`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" style={{ stopColor: "var(--chart-win-from)", stopOpacity: "var(--chart-win-from-op)" }} />
                <stop offset="100%" style={{ stopColor: "var(--chart-win-to)", stopOpacity: "var(--chart-win-to-op)" }} />
              </linearGradient>
            </defs>

            {rf.tickFracs.map((frac, tickIndex) => {
              const gy = PLOT_T + (1 - frac) * (PLOT_B - PLOT_T);
              const value = niceTickValue(rf.min + frac * (rf.max - rf.min), rf.max - rf.min, Math.max(1, rf.tickFracs.length - 1));
              return (
                <g key={tickIndex}>
                  <line x1={PLOT_L} x2={PLOT_R} y1={gy} y2={gy} strokeWidth={1} style={{ stroke: "var(--line)" }} />
                  <text x={PLOT_L - 8} y={gy + textSize / 3} textAnchor="end" fontSize={textSize} className="tabular-nums" style={{ fill: "var(--fg-muted)" }}>{tick(value)}</text>
                </g>
              );
            })}

            {rp.negativeBandPath && !cursor ? <path d={rp.negativeBandPath} style={{ fill: "var(--prism-warm)", fillOpacity: "var(--chart-pre-op)" }} /> : null}
            {rp.positiveBandPath && !cursor ? <path d={rp.positiveBandPath} fill={be ? `url(#${gradientId}-win)` : "var(--signal)"} fillOpacity={be ? 1 : 0.12} /> : null}
            {rp.areaPath ? (cursor
              ? <path d={rp.areaPath} clipPath={`url(#${gradientId}-walked)`} style={{ fill: "var(--signal)", fillOpacity: 0.05 }} />
              : <path d={rp.areaPath} fill={`url(#${gradientId})`} />) : null}
            {rp.basePath ? (
              <path d={rp.basePath} fill="none" strokeDasharray="4 5" strokeWidth={1.35} strokeLinecap="round" style={{ stroke: "var(--fg-muted)", opacity: 0.72 }} />
            ) : null}

            {m.target !== null && rf.targetY !== null ? (
              <g>
                <line x1={PLOT_L} x2={PLOT_R} y1={rf.targetY} y2={rf.targetY} strokeDasharray="3 4" strokeWidth={1.25} style={{ stroke: "var(--fg-muted)" }} />
                <text x={PLOT_R} y={Math.max(PLOT_T + 12, rf.targetY - 6)} textAnchor="end" fontSize={12} className="tabular-nums" style={{ fill: "var(--fg-muted)" }}>{`Target ${money(m.target)}`}</text>
              </g>
            ) : null}

            {m.zeroY !== null && rf.zeroY !== null ? (
              <line x1={PLOT_L} x2={PLOT_R} y1={rf.zeroY} y2={rf.zeroY} strokeWidth={1} style={{ stroke: "var(--fg-muted)", opacity: 0.5 }} />
            ) : null}
            {rp.primaryPath ? (
              <path className={`${showDrawIn ? "forma-chart-stroke " : ""}forma-curve-glow`} d={rp.primaryPath} fill="none" {...(showDrawIn ? { pathLength: 1, strokeDasharray: 1, strokeDashoffset: 0 } : {})} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" style={{ stroke: cursor ? `url(#${gradientId}-reading)` : "var(--signal)" }} />
            ) : null}

            {be && beLabel && rbe ? (
              <g data-testid="forma-breakeven" className={showDrawIn ? "forma-chart-fade" : undefined} style={{ transform: `translate(${rbe.x}px, ${rbe.y}px)` }}>
                <line x1={0} x2={0} y1={0} y2={PLOT_B - rbe.y} strokeDasharray="2 3" strokeWidth={1} style={{ stroke: "var(--fg-muted)", opacity: 0.65 }} />
                <circle cx={0} cy={0} r={7} fillOpacity={0.16} style={{ fill: "var(--positive)" }} />
                <circle cx={0} cy={0} r={4} strokeWidth={2} style={{ fill: "var(--positive)", stroke: "var(--surface-alt)" }} />
                <rect x={beOffX} y={beOffY} width={bePillW} height={22} rx={11} strokeWidth={1} style={{ fill: "var(--surface)", stroke: "var(--line-strong)" }} />
                <text x={beOffX + bePillW / 2} y={beOffY + 15} textAnchor="middle" fontSize={12} fontWeight={600} className="tabular-nums" style={{ fill: "var(--positive)" }}>{beLabel}</text>
              </g>
            ) : null}

            {cursor ? (
              <g>
                <line x1={cursor.x} x2={cursor.x} y1={0} y2={PLOT_B} strokeWidth={1} style={{ stroke: "var(--fg-muted)", opacity: .5 }} />
                {m.hasBaseline && baseCursorR ? <circle data-chart-secondary="true" cx={baseCursorR.x} cy={baseCursorR.y} r={3.2} style={{ fill: "var(--fg-muted)" }} /> : null}
                <circle cx={cursor.x} cy={cursor.y} r={10} fillOpacity={0.14} style={{ fill: "var(--signal)" }} />
                <circle data-chart-marker="true" cx={cursor.x} cy={cursor.y} r={5} strokeWidth={2.5} style={{ fill: "var(--surface)", stroke: "var(--signal)" }} />
              </g>
            ) : endR && !sculpt.session ? (
              <g className={showDrawIn ? "forma-chart-endpoint" : undefined}>
                <circle cx={endR.x} cy={endR.y} r={8} fillOpacity={0.14} style={{ fill: "var(--signal)" }} />
                <circle cx={endR.x} cy={endR.y} r={4} strokeWidth={2} style={{ fill: "var(--signal)", stroke: "var(--surface-alt)" }} />
              </g>
            ) : null}
            <SculptLayer sculpt={sculpt} refPath={refPath} end={endR} label={sculptLabel} />
          </svg>
        </div>

        <ProjectionAxis horizon={props.horizonLabel ?? "Horizon"} from={PLOT_L / VIEW_W} to={PLOT_R / VIEW_W} />
      </div>
    );
  },
});
