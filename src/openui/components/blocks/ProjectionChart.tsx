import { chartLayout, spreadLabel } from "./projectionLayout";
import { projectionScrub } from "./projectionScrub";
import { readHorizon } from "./projectionSample";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { clamp } from "../../format";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { PLOT_B, PLOT_L, PLOT_R, PLOT_T, VIEW_H, VIEW_W, buildProjectionGeometry, resolveProjectionModel } from "./projectionMath";
import { useFactTrace } from "./useFactTrace";
import { placeProjectionTrace, type ProjectionSnapshot } from "./projectionTrace";
import { breakEvenLabel, compactAmount, preciseAmount } from "./projectionFormat";
import { ProjectionAxis, ProjectionHead, ProjectionTip } from "./ProjectionReadout";
import { SculptBar, SculptLayer, useSculpt } from "./projectionSculpt";

const INK = "var(--ink-data, var(--signal))";
const GEOMETRY = { transitionProperty:"none" } as const;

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
    const clipId = `forma-proj-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const [active, setActive] = useState<number | null>(null);
    const dragging = useRef(false);
    const chartBoxRef = useRef<HTMLDivElement | null>(null);
    const [width, setWidth] = useState(0);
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
    const reading = sculpt.session ? null : active;
    const m = useMemo(() => resolveProjectionModel(geometry, reading), [geometry, reading]);
    const populated = geometry.count > 0;
    useLayoutEffect(() => {
      const box = chartBoxRef.current;
      if (!box) return;
      const sync = () => setWidth(box.clientWidth);
      sync();
      const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
      observer?.observe(box);
      return () => observer?.disconnect();
    }, [populated]);

    // Geometry, its readouts, and accessible values come from this one
    // committed frame. Only a previous endpoint may leave a brief trace.
    const endFact=useMemo<ProjectionSnapshot|null>(()=>reading!==null || frozen || !geometry.end ? null : ({
      label:props.seriesLabel??props.title, horizon:props.horizonLabel??"", symbol:geometry.symbol, count:geometry.count,
      value:geometry.values.at(-1)!, min:geometry.min, max:geometry.max,
    }),[geometry,reading,frozen,props.title,props.seriesLabel,props.horizonLabel]);
    const oldEnd=useFactTrace<SVGEllipseElement,ProjectionSnapshot|null>(endFact,placeProjectionTrace);
    const tick = (v: number) => `${v < 0 ? "-" : ""}${m.symbol}${compactAmount(v, 1)}`;
    const layout = chartLayout(width, m.yTicks.length, Math.max(...m.yTicks.map(v => tick(v).length)));
    const { scale, size: textSize, ratio, radii } = layout;
    const be = m.breakEven;
    const beLabel = be ? breakEvenLabel(props.horizonLabel ?? "", be.fraction, m.crossingCount) : null;
    const scrubFrac = m.index === null ? 0 : m.last === 0 ? 0 : m.index / m.last;

    if (!populated) {
      return (
        <div {...bind} {...patchAttrs(isPatched, pulseKey)} className={`forma-reveal flex min-w-0 flex-col gap-2 rounded-[18px] bg-[var(--surface-alt)] p-4 ${patchClass(isPatched, pulseKey)}`}>
          <span className="truncate text-[13px] font-medium leading-5 text-[var(--fg)]">{props.title}</span>
          <div className="flex h-[112px] items-center justify-center"><span className="text-[12px] leading-4 text-[var(--fg-muted)]">No projection points yet</span></div>
        </div>
      );
    }

    const money = (v: number) => `${v < 0 ? "-" : ""}${m.symbol}${preciseAmount(Math.abs(v))}`;
    const versus = m.hasBaseline ? `vs ${(props.baselineLabel ?? "base").toLowerCase()}` : "vs start";
    const tone = m.delta > 0 ? "text-[var(--positive)]" : m.delta < 0 ? "text-[var(--warning)]" : "text-[var(--fg-muted)]";
    const spreadTone = m.delta > 0 ? "positive" : m.delta < 0 ? "warning" : "muted";
    const spread = spreadLabel(m.delta, m.symbol);
    const reference = m.baseValue === null ? null : money(m.baseValue);
    const unavailable = Boolean(props.baseline?.length) && !m.hasBaseline;
    const cursor = m.cursor;
    const baseCursorR = m.baseCursor;
    const endR = geometry.end;
    const pillX = clamp(((cursor?.x ?? 0) + layout.pad) * scale, 0, width);
    const when = readHorizon(props.horizonLabel ?? "", scrubFrac);
    const primary0 = geometry.values[0] ?? 0, base0 = geometry.baseline?.[0];
    const showNoBreakEven = m.hasBaseline && be === null && base0 !== undefined && primary0 < base0;

    const scrubbable = m.last > 0 && !sculpt.session;
    return (
      <div {...bind} {...patchAttrs(isPatched, pulseKey)} className={`forma-reveal flex min-w-0 flex-col gap-2.5 rounded-[18px] bg-[var(--surface-alt)] p-4 ${patchClass(isPatched, pulseKey)}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
          <div className="min-w-0 flex-1"><ProjectionHead title={props.title} series={props.seriesLabel ?? "Projected"} baseline={m.hasBaseline ? props.baselineLabel ?? "Base" : null} target={m.target === null ? null : `Target ${money(m.target)}`} hideLegend={Boolean(sculpt.session)} /></div>
          {!sculpt.session ? <SculptBar sculpt={sculpt} label={sculptLabel} symbol={m.symbol} /> : null}
          {showNoBreakEven ? <span data-testid="forma-no-breakeven" className="inline-flex items-center whitespace-nowrap rounded-full border border-[color:var(--line)] bg-[var(--surface)] px-2 py-0.5 text-[12px] leading-4 text-[var(--fg-muted)]">No break-even in horizon</span> : null}
        </div>
        {sculpt.session ? <SculptBar sculpt={sculpt} label={sculptLabel} symbol={m.symbol} /> : null}

        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-[28px] sm:text-[32px] font-semibold leading-[43px] tracking-[-0.03em] tabular-nums text-[var(--fg)]">{money(m.value)}</span>
          </div>
          {m.last > 0 ? (
            <span className={`min-w-0 text-[13px] font-medium leading-5 tabular-nums [overflow-wrap:anywhere] ${unavailable ? "text-[var(--fg-muted)]" : tone}`}>
              {unavailable ? "Comparison unavailable" : `${spread} ${versus}`}
            </span>
          ) : null}
        </div>

        <div ref={chartBoxRef} className="relative min-w-0">
          <div className="flex min-h-[44px] items-center">
            {beLabel ? <span data-testid="forma-breakeven" hidden={!!cursor} className="text-[12px] font-medium text-[var(--fg)]">
              <span className="mr-1.5 inline-block size-2 rounded-full bg-[var(--positive)]" />{beLabel}
            </span> : null}
            {cursor ? <ProjectionTip x={pillX} boxWidth={width} when={when} value={money(m.value)}
              reference={reference} spread={reference ? spread : null} spreadTone={spreadTone} /> : null}
          </div>
          <svg
            viewBox={layout.viewBox} preserveAspectRatio="none" style={{ height: layout.height }}
            aria-label={`${props.title} projection curve`}
            {...(scrubbable ? {
              role: "slider", tabIndex: 0, "aria-orientation": "horizontal" as const,
              "aria-valuemin": 0, "aria-valuemax": m.last, "aria-valuenow": m.index ?? m.last,
              "aria-valuetext": `${m.index === null ? "Final" : Number.isInteger(m.index) ? `Point ${m.index + 1} of ${m.count}, ${when}` : when}: ${money(m.value)}`
                + (reference ? `, ${props.baselineLabel ?? "Base"}: ${reference}, Δ ${spread}` : ""),
            } : { role: sculpt.session ? "group" : "img" })}
            className="w-full overflow-visible aria-[orientation=horizontal]:cursor-crosshair touch-pan-y select-none rounded-[6px] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fg)]"
            {...(scrubbable ? projectionScrub(m.index, m.last, dragging, setActive) : {})}
          >
            <defs>
              <clipPath id={clipId + "-walked"}><rect style={GEOMETRY} x={0} y={0} width={cursor ? cursor.x : VIEW_W} height={VIEW_H} /></clipPath>
              <clipPath id={clipId + "-draw"}><rect className="forma-svg-draw-rect" x={0} y={0} width={VIEW_W} height={VIEW_H} /></clipPath>
            </defs>

            {geometry.yTicks.map((value, tickIndex) => {
              const gy = PLOT_T + (1 - (value - geometry.min)/(geometry.max - geometry.min || 1)) * (PLOT_B - PLOT_T);
              return (
                <g key={tickIndex}>
                  <line x1={PLOT_L} x2={PLOT_R} y1={gy} y2={gy} strokeWidth={1} vectorEffect="non-scaling-stroke" style={{ ...GEOMETRY, stroke: "var(--line)" }} />
                  <text x={PLOT_L - 8 / scale} transform={`scale(1 ${ratio})`} y={gy / ratio + textSize / 3} textAnchor="end" fontSize={textSize} className="tabular-nums" style={{ ...GEOMETRY, fill: "var(--fg-muted)" }}>{tick(value)}</text>
                </g>
              );
            })}

            {geometry.negativeBandPath && !cursor ? <path d={geometry.negativeBandPath} style={{ ...GEOMETRY, fill: "var(--prism-warm)", fillOpacity: "var(--chart-pre-op)" }} /> : null}
            {geometry.positiveBandPath && !cursor ? <path style={GEOMETRY} d={geometry.positiveBandPath} fill={INK} fillOpacity={0.10} /> : null}
            {geometry.areaPath ? <path style={GEOMETRY} d={geometry.areaPath}
              clipPath={`url(#${clipId}-walked)`} fill={INK} fillOpacity={cursor ? 0.12 : 0.07} /> : null}
            {geometry.basePath ? (
              <path d={geometry.basePath} fill="none" strokeDasharray="4 5" strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinecap="round" style={{ ...GEOMETRY, stroke: "var(--fg-muted)" }} />
            ) : null}

            {m.target !== null && m.targetY !== null ? (
              <g>
                <line x1={PLOT_L} x2={PLOT_R} y1={m.targetY} y2={m.targetY} strokeDasharray="1 4" strokeWidth={1.8} strokeLinecap="round" vectorEffect="non-scaling-stroke" style={{ ...GEOMETRY, stroke: "var(--fg-muted)" }} />
              </g>
            ) : null}

            {m.zeroY !== null ? (
              <line x1={PLOT_L} x2={PLOT_R} y1={m.zeroY} y2={m.zeroY} strokeWidth={1} style={{ ...GEOMETRY, stroke: "var(--fg-muted)", opacity: 0.5 }} />
            ) : null}
            {geometry.primaryPath ? (
              <path d={geometry.primaryPath} clipPath={`url(#${clipId}-draw)`} fill="none" style={GEOMETRY} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" stroke={INK} />
            ) : null}

            {be && beLabel ? (
              <g className="forma-be-glide" style={{ transform: `translate(${be.x}px, ${be.y}px)` }}>
                <line x1={0} x2={0} y1={0} y2={PLOT_B - be.y} strokeDasharray="2 3" strokeWidth={1} style={{ ...GEOMETRY, stroke: "var(--fg-muted)", opacity: 0.65 }} />
                <ellipse cx={0} cy={0} {...radii(4)} vectorEffect="non-scaling-stroke" strokeWidth={2} style={{ ...GEOMETRY, fill: "var(--positive)", stroke: "var(--surface-alt)" }} />
              </g>
            ) : null}

            {cursor ? (
              <g>
                <line x1={cursor.x} x2={cursor.x} y1={0} y2={PLOT_B} strokeWidth={1} style={{ ...GEOMETRY, stroke: "var(--fg-muted)", opacity: .5 }} />
                {m.hasBaseline && baseCursorR ? <ellipse data-chart-secondary="true" cx={baseCursorR.x} cy={baseCursorR.y} {...radii(3.2)} style={{ ...GEOMETRY, fill: "var(--fg-muted)" }} /> : null}
                <ellipse style={GEOMETRY} data-chart-marker="true" cx={cursor.x} cy={cursor.y}
                  {...radii(5)} vectorEffect="non-scaling-stroke" strokeWidth={2.5} fill="var(--surface)" stroke={INK} />
              </g>
            ) : endR && !sculpt.session ? (
              <g>
                <ellipse ref={oldEnd} cx={endR.x} cy={endR.y} {...radii(5)} vectorEffect="non-scaling-stroke"
                  strokeWidth={1.4} stroke="var(--fg-muted)" strokeDasharray="2 2" fill="none" opacity={0} aria-hidden="true" style={GEOMETRY}/>
                <ellipse className="forma-chart-dot-arrive" style={GEOMETRY} cx={endR.x} cy={endR.y}
                  {...radii(4)} vectorEffect="non-scaling-stroke" strokeWidth={2} fill={INK} stroke="var(--surface-alt)" />
              </g>
            ) : null}
            <SculptLayer radii={radii} sculpt={sculpt} refPath={refPath} end={endR} label={sculptLabel} />
          </svg>
        </div>

        <ProjectionAxis horizon={props.horizonLabel ?? "Horizon"} from={layout.start} to={layout.end} compact={layout.compact} />
      </div>
    );
  },
});
