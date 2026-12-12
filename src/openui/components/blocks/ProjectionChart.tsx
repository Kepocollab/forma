import { readHorizon } from "./projectionSample";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { z } from "zod";
import { clamp } from "../../format";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { PLOT_B, PLOT_L, PLOT_R, PLOT_T, VIEW_H, VIEW_W, buildProjectionGeometry, resolveProjectionModel, type ProjectionGeometry } from "./projectionMath";
import { cloneFrame, frameFromGeometry, niceTickValue, prefersReducedMotion, prepareAnimation, stepFrame, type LiquidFrame } from "./projectionLiquid";
import { createEmptyProjectionDomRefs, paintLiquidFrame, type ProjectionPaintMeta } from "./projectionDom";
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
    sculpt: reactive(z.number().optional()),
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

    const geometry = useMemo(
      () => buildProjectionGeometry({ rawPoints: props.points ?? [], rawBaseline: props.baseline, rawTarget: props.target, rawSymbol: props.symbol, rawDomain: frozen }),
      [props.points, props.baseline, props.target, props.symbol, frozen],
    );
    const refPath = useMemo(() => (sculpt.session ? buildProjectionGeometry({ rawPoints: sculpt.session.values, rawDomain: sculpt.session.domain }).primaryPath : null), [sculpt.session]);
    const m = useMemo(() => resolveProjectionModel(geometry, active), [geometry, active]);

    // Bare-metal zero-reconcile SVG liquid morph: mutates SVG DOM refs directly at 120Hz (0 React renders per frame).
    const domRef = useRef(createEmptyProjectionDomRefs());
    const renderedRef = useRef<LiquidFrame | null>(null);
    const exactRef = useRef<LiquidFrame | null>(null);
    const animRef = useRef<LiquidFrame | null>(null);
    const prevGeometryRef = useRef<ProjectionGeometry | null>(null);
    const geometryCountRef = useRef(0);
    const rafRef = useRef<number | null>(null);
    const lastTsRef = useRef<number | null>(null);

    if (prevGeometryRef.current !== geometry) {
      prevGeometryRef.current = geometry; geometryCountRef.current += 1;
      const exact = frameFromGeometry(geometry);
      exactRef.current = exact;
      if (!renderedRef.current || geometry.count === 0 || prefersReducedMotion() || frozen) {
        renderedRef.current = cloneFrame(exact);
        animRef.current = null;
      } else {
        const prep = prepareAnimation(renderedRef.current, exact);
        if (prep.done) { renderedRef.current = cloneFrame(exact); animRef.current = null; }
        else { renderedRef.current = prep.from; animRef.current = prep.to; }
      }
    }

    const scale = Math.min(chartBox.w / VIEW_W, chartBox.h / VIEW_H);
    const textSize = chartBox.w > 0 ? 12 / (chartBox.w / VIEW_W) : 12;
    const be = m.breakEven;
    const beLabel = be ? breakEvenLabel(props.horizonLabel ?? "", be.fraction, m.crossingCount) : null;
    const bePillW = beLabel ? beLabel.length * 7.2 + 22 : 0;
    const scrubFrac = m.index === null ? 0 : m.last === 0 ? 0 : m.index / m.last;

    const paintMetaRef = useRef<ProjectionPaintMeta>({ symbol: m.symbol, textSize, bePillW, scrubFrac: null, hasBaseline: m.hasBaseline });
    paintMetaRef.current = { symbol: m.symbol, textSize, bePillW, scrubFrac: m.index === null ? null : scrubFrac, hasBaseline: m.hasBaseline };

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
        const frameToPaint = done ? cloneFrame(exactRef.current ?? anim) : cur;
        if (done) {
          renderedRef.current = frameToPaint;
          animRef.current = null;
          lastTsRef.current = null;
        }
        paintLiquidFrame(domRef.current, frameToPaint, paintMetaRef.current);
        if (!done) rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    };

    // Paint pre-morph geometry synchronously before browser paint so any mid-morph re-render never flashes target.
    useLayoutEffect(() => {
      if (animRef.current && renderedRef.current) {
        paintLiquidFrame(domRef.current, renderedRef.current, paintMetaRef.current);
        startLiquidLoop();
      }
    });

    useEffect(() => () => { if (rafRef.current !== null) cancelAnimationFrame(rafRef.current); rafRef.current = null; lastTsRef.current = null; }, []);
    const [chartDrawIn, setChartDrawIn] = useState(true);
    useEffect(() => { const t = window.setTimeout(() => setChartDrawIn(false), 640); return () => window.clearTimeout(t); }, []);

    if (rawPoints.length === 0) {
      return (
        <div {...bind} {...patchAttrs(isPatched, pulseKey)} className={`forma-reveal flex min-w-0 flex-col gap-2 rounded-[18px] bg-[var(--surface-alt)] p-4 ${patchClass(isPatched, pulseKey)}`}>
          <span className="truncate text-[13px] font-medium leading-5 text-[var(--fg)]">{props.title}</span>
          <div className="flex h-[112px] items-center justify-center"><span className="text-[12px] leading-4 text-[var(--fg-muted)]">No projection points yet</span></div>
        </div>
      );
    }

    const money = (v: number) => `${v < 0 ? "-" : ""}${m.symbol}${preciseAmount(Math.abs(v))}`;
    const tick = (v: number) => `${v < 0 ? "-" : ""}${m.symbol}${compactAmount(v, 1)}`;
    const versus = m.hasBaseline ? `vs ${(props.baselineLabel ?? "base").toLowerCase()}` : "vs start";
    const tone = m.delta > 0 ? "text-[var(--positive)]" : m.delta < 0 ? "text-[var(--warning)]" : "text-[var(--fg-muted)]";
    const spreadTone = m.delta > 0 ? "positive" : m.delta < 0 ? "warning" : "muted";
    const spreadText = m.hasBaseline ? `${m.delta > 0 ? "+" : m.delta < 0 ? "-" : ""}${m.symbol}${preciseAmount(Math.round(Math.abs(m.delta)))}` : null;
    const rf = exactRef.current as LiquidFrame;
    const showDrawIn = chartDrawIn && animRef.current === null && geometryCountRef.current <= 1;
    const cursor = m.cursor;
    const baseCursorR = m.baseCursor;
    const endR = geometry.end;
    const pillX = clamp(chartBox.w / 2 + ((cursor?.x ?? 0) - VIEW_W / 2) * scale, 0, chartBox.w);
    const when = readHorizon(props.horizonLabel ?? "", scrubFrac);
    const bePillLeft = be ? clamp(be.x - bePillW / 2, PLOT_L + 4, PLOT_R - bePillW - 4) : 0;
    const bePillTop = be ? clamp(be.y - 27, PLOT_T + 2, PLOT_B - 24) : 0;
    const beOffX = be ? bePillLeft - be.x : 0, beOffY = be ? bePillTop - be.y : 0;
    const primary0 = geometry.values[0] ?? 0, base0 = geometry.baseline?.[0];
    const showNoBreakEven = m.hasBaseline && be === null && base0 !== undefined && primary0 < base0;

    const scrubFromEvent = (event: PointerEvent<SVGSVGElement>) => {
      const matrix = event.currentTarget.getScreenCTM();
      if (!matrix?.a || m.last <= 0) return;
      const native = event.nativeEvent;
      const coalesced = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : null;
      const latest = coalesced && coalesced.length > 0 ? coalesced[coalesced.length - 1]! : native;
      const localX = (latest.clientX - matrix.e) / matrix.a;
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
      <div {...bind} {...patchAttrs(isPatched, pulseKey)} className={`forma-reveal flex min-w-0 flex-col gap-2.5 rounded-[18px] bg-[var(--surface-alt)] p-4 ${patchClass(isPatched, pulseKey)}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
          <div className="min-w-0 flex-1"><ProjectionHead title={props.title} series={props.seriesLabel ?? "Projected"} baseline={m.hasBaseline ? props.baselineLabel ?? "Base" : null} target={m.target !== null} hideLegend={Boolean(sculpt.session)} /></div>
          {!sculpt.session ? <SculptBar sculpt={sculpt} label={sculptLabel} symbol={m.symbol} /> : null}
          {showNoBreakEven ? <span data-testid="forma-no-breakeven" className="inline-flex items-center whitespace-nowrap rounded-full border border-[color:var(--line)] bg-[var(--surface)] px-2 py-0.5 text-[12px] leading-4 text-[var(--fg-muted)]">No break-even in horizon</span> : null}
        </div>
        {sculpt.session ? <SculptBar sculpt={sculpt} label={sculptLabel} symbol={m.symbol} /> : null}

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

        <div ref={chartBoxRef} className="relative pt-[44px]">
          {cursor ? <ProjectionTip x={pillX} boxWidth={chartBox.w} when={when} value={money(Math.round(m.value))} spread={spreadText} spreadTone={spreadTone} /> : null}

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
              <clipPath id={gradientId + "-walked"}><rect ref={(n) => { domRef.current.walkedClipRect = n; }} x={0} y={0} width={cursor ? cursor.x : VIEW_W} height={VIEW_H} /></clipPath>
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
                  <line ref={(n) => { domRef.current.tickLines[tickIndex] = n; }} x1={PLOT_L} x2={PLOT_R} y1={gy} y2={gy} strokeWidth={1} style={{ stroke: "var(--line)" }} />
                  <text ref={(n) => { domRef.current.tickTexts[tickIndex] = n; }} x={PLOT_L - 8} y={gy + textSize / 3} textAnchor="end" fontSize={textSize} className="tabular-nums" style={{ fill: "var(--fg-muted)" }}>{tick(value)}</text>
                </g>
              );
            })}

            {geometry.negativeBandPath && !cursor ? <path ref={(n) => { domRef.current.negBand = n; }} d={geometry.negativeBandPath} style={{ fill: "var(--prism-warm)", fillOpacity: "var(--chart-pre-op)" }} /> : null}
            {geometry.positiveBandPath && !cursor ? <path ref={(n) => { domRef.current.posBand = n; }} d={geometry.positiveBandPath} fill={be ? `url(#${gradientId}-win)` : "var(--signal)"} fillOpacity={be ? 1 : 0.12} /> : null}
            {geometry.areaPath ? (cursor
              ? <path ref={(n) => { domRef.current.areaPath = n; }} d={geometry.areaPath} clipPath={`url(#${gradientId}-walked)`} style={{ fill: "var(--signal)", fillOpacity: 0.05 }} />
              : <path ref={(n) => { domRef.current.areaPath = n; }} d={geometry.areaPath} fill={`url(#${gradientId})`} />) : null}
            {geometry.basePath ? (
              <path ref={(n) => { domRef.current.basePath = n; }} d={geometry.basePath} fill="none" strokeDasharray="4 5" strokeWidth={1.35} strokeLinecap="round" style={{ stroke: "var(--fg-muted)", opacity: 0.72 }} />
            ) : null}

            {m.target !== null && rf.targetY !== null ? (
              <g>
                <line ref={(n) => { domRef.current.targetLine = n; }} x1={PLOT_L} x2={PLOT_R} y1={rf.targetY} y2={rf.targetY} strokeDasharray="3 4" strokeWidth={1.25} style={{ stroke: "var(--fg-muted)" }} />
                <text ref={(n) => { domRef.current.targetText = n; }} x={PLOT_R} y={Math.max(PLOT_T + 12, rf.targetY - 6)} textAnchor="end" fontSize={12} className="tabular-nums" style={{ fill: "var(--fg-muted)" }}>{`Target ${money(m.target)}`}</text>
              </g>
            ) : null}

            {m.zeroY !== null && rf.zeroY !== null ? (
              <line ref={(n) => { domRef.current.zeroLine = n; }} x1={PLOT_L} x2={PLOT_R} y1={rf.zeroY} y2={rf.zeroY} strokeWidth={1} style={{ stroke: "var(--fg-muted)", opacity: 0.5 }} />
            ) : null}
            {geometry.primaryPath ? (
              <path ref={(n) => { domRef.current.primaryPath = n; }} className={`${showDrawIn ? "forma-chart-stroke " : ""}forma-curve-glow`} d={geometry.primaryPath} fill="none" {...(showDrawIn ? { pathLength: 1, strokeDasharray: 1, strokeDashoffset: 0 } : {})} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" style={{ stroke: cursor ? `url(#${gradientId}-reading)` : "var(--signal)" }} />
            ) : null}

            {be && beLabel ? (
              <g ref={(n) => { domRef.current.breakEvenGroup = n; }} data-testid="forma-breakeven" className={showDrawIn ? "forma-chart-fade" : undefined} style={{ transform: `translate(${be.x}px, ${be.y}px)` }}>
                <line ref={(n) => { domRef.current.breakEvenLine = n; }} x1={0} x2={0} y1={0} y2={PLOT_B - be.y} strokeDasharray="2 3" strokeWidth={1} style={{ stroke: "var(--fg-muted)", opacity: 0.65 }} />
                <circle cx={0} cy={0} r={7} fillOpacity={0.16} style={{ fill: "var(--positive)" }} />
                <circle cx={0} cy={0} r={4} strokeWidth={2} style={{ fill: "var(--positive)", stroke: "var(--surface-alt)" }} />
                <rect ref={(n) => { domRef.current.breakEvenRect = n; }} x={beOffX} y={beOffY} width={bePillW} height={22} rx={11} strokeWidth={1} style={{ fill: "var(--surface)", stroke: "var(--line-strong)" }} />
                <text ref={(n) => { domRef.current.breakEvenText = n; }} x={beOffX + bePillW / 2} y={beOffY + 15} textAnchor="middle" fontSize={12} fontWeight={600} className="tabular-nums" style={{ fill: "var(--positive)" }}>{beLabel}</text>
              </g>
            ) : null}

            {cursor ? (
              <g>
                <line ref={(n) => { domRef.current.cursorLine = n; }} x1={cursor.x} x2={cursor.x} y1={0} y2={PLOT_B} strokeWidth={1} style={{ stroke: "var(--fg-muted)", opacity: .5 }} />
                {m.hasBaseline && baseCursorR ? <circle ref={(n) => { domRef.current.baseCursorDot = n; }} data-chart-secondary="true" cx={baseCursorR.x} cy={baseCursorR.y} r={3.2} style={{ fill: "var(--fg-muted)" }} /> : null}
                <circle ref={(n) => { domRef.current.cursorHalo = n; }} cx={cursor.x} cy={cursor.y} r={10} fillOpacity={0.14} style={{ fill: "var(--signal)" }} />
                <circle ref={(n) => { domRef.current.cursorDot = n; }} data-chart-marker="true" cx={cursor.x} cy={cursor.y} r={5} strokeWidth={2.5} style={{ fill: "var(--surface)", stroke: "var(--signal)" }} />
              </g>
            ) : endR && !sculpt.session ? (
              <g className={showDrawIn ? "forma-chart-endpoint" : undefined}>
                <circle ref={(n) => { domRef.current.endHalo = n; }} cx={endR.x} cy={endR.y} r={8} fillOpacity={0.14} style={{ fill: "var(--signal)" }} />
                <circle ref={(n) => { domRef.current.endDot = n; }} cx={endR.x} cy={endR.y} r={4} strokeWidth={2} style={{ fill: "var(--signal)", stroke: "var(--surface-alt)" }} />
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
