import { chartLayout, spreadLabel } from "./projectionLayout";
import { projectionScrub } from "./projectionScrub";
import { readHorizon } from "./projectionSample";
import { defineComponent, reactive, useFormName, useGetFieldValue, useSetFieldValue } from "@openuidev/react-lang";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { clamp } from "../../format";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { PLOT_B, PLOT_L, PLOT_R, PLOT_T, VIEW_H, VIEW_W, buildProjectionGeometry, resolveProjectionModel } from "./projectionMath";
import { useFactTrace } from "./useFactTrace";
import { placeProjectionTrace, type ProjectionSnapshot } from "./projectionTrace";
import { breakEvenLabel, compactAmount, parsePinnedBaseline, preciseAmount } from "./projectionFormat";
import { ProjectionAxis, ProjectionGoalChip, ProjectionHead, ProjectionTip } from "./ProjectionReadout";
import { cloneFrame, frameFromGeometry, prefersReducedMotion, prepareAnimation, stepFrame, type LiquidFrame } from "./projectionLiquid";
import { createEmptyProjectionDomRefs, paintLiquidFrame, type ProjectionDomRefs, type ProjectionPaintMeta } from "./projectionDom";

const INK = "var(--ink-data, var(--signal))";
const GEOMETRY = { transitionProperty: "none" } as const;

export const ProjectionChart = defineComponent({
  name: "ProjectionChart",
  description:
    "Interactive reactive SVG projection curve from numeric points. Supports optional horizonLabel, target threshold line, baseline comparison curve, currency symbol, and the names of both series (seriesLabel, baselineLabel) shown in the legend and the comparison.",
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
    const host = useFormaHost();
    const lang = host?.lang ?? "en";
    const fr = lang === "fr";
    const readField = useGetFieldValue();
    const setField = useSetFieldValue();
    const formName = useFormName();
    const clipId = `forma-proj-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const [active, setActive] = useState<number | null>(null);
    const dragging = useRef(false);
    const chartBoxRef = useRef<HTMLDivElement | null>(null);
    const [width, setWidth] = useState(0);
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const sourceKey = (bind["data-openui-source"] ?? "").replace(/[^a-zA-Z0-9_]/g, "_");
    const pinKey = sourceKey ? `$__pinnedBaseline_${sourceKey}` : "$__pinnedBaseline";
    const pinnedBaseline = parsePinnedBaseline(readField(formName, pinKey));

    const hasExplicitBase = Boolean(props.baseline?.length);
    const rawSeriesLabel = props.seriesLabel ?? (fr ? "Projeté" : "Projected");
    const seriesLabel = fr && rawSeriesLabel === "Projected" ? "Projeté" : rawSeriesLabel;
    const rawBaseLabel = props.baselineLabel ?? "Base";
    const explicitBaseLabel = fr && rawBaseLabel === "Deposits" ? "Versements" : rawBaseLabel;
    const effectiveBaseline = pinnedBaseline ?? (hasExplicitBase ? props.baseline : undefined);
    const effectiveBaseLabel = pinnedBaseline ? (fr ? "Épinglée" : "Pinned") : hasExplicitBase ? explicitBaseLabel : undefined;

    const geometry = useMemo(
      () => buildProjectionGeometry({ rawPoints: props.points ?? [], rawBaseline: effectiveBaseline, rawTarget: props.target, rawSymbol: props.symbol }),
      [props.points, effectiveBaseline, props.target, props.symbol],
    );
    const m = useMemo(() => resolveProjectionModel(geometry, active), [geometry, active]);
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

    const endFact = useMemo<ProjectionSnapshot | null>(() => active !== null || !geometry.end ? null : ({
      label: seriesLabel, horizon: props.horizonLabel ?? "", symbol: geometry.symbol, count: geometry.count,
      value: geometry.values.at(-1)!, min: geometry.min, max: geometry.max,
    }), [geometry, active, seriesLabel, props.horizonLabel]);
    const oldEnd = useFactTrace<SVGEllipseElement, ProjectionSnapshot | null>(endFact, placeProjectionTrace);
    const tick = (v: number) => `${v < 0 ? "-" : ""}${m.symbol}${compactAmount(v, 1)}`;
    const layout = chartLayout(width, m.yTicks.length, Math.max(...m.yTicks.map(v => tick(v).length)));
    const svgHeight = Math.min(layout.height, 194);
    const scaleY = svgHeight / VIEW_H;
    const { scale, size: textSize } = layout;
    const ratio = scale / scaleY;
    const radii = (px: number) => ({ rx: px / scale, ry: px / scaleY });
    const be = m.breakEven;
    const beLabel = be ? breakEvenLabel(props.horizonLabel ?? "", be.fraction, m.crossingCount, lang) : null;
    const targetHit = m.targetHit;
    const targetHitFrac = targetHit && m.last > 0 ? targetHit.index / m.last : 0;
    const goalWhen = targetHit ? readHorizon(props.horizonLabel ?? "", targetHitFrac, lang) : null;
    const scrubFrac = m.index === null ? 0 : m.last === 0 ? 0 : m.index / m.last;

    const domRefs = useRef<ProjectionDomRefs>(createEmptyProjectionDomRefs());
    const animRef = useRef<{ current: LiquidFrame; to: LiquidFrame; rafId: number | null; lastTs: number } | null>(null);
    const metaRef = useRef<ProjectionPaintMeta>({ symbol: m.symbol, textSize, ratio, scrubFrac: active !== null ? scrubFrac : null, hasBaseline: m.hasBaseline });
    metaRef.current = { symbol: m.symbol, textSize, ratio, scrubFrac: active !== null ? scrubFrac : null, hasBaseline: m.hasBaseline };

    useLayoutEffect(() => {
      if (!populated) return;
      const target = frameFromGeometry(geometry);
      const prev = animRef.current;
      if (!prev) {
        animRef.current = { current: cloneFrame(target), to: target, rafId: null, lastTs: 0 };
        return;
      }
      if (prev.rafId !== null) { cancelAnimationFrame(prev.rafId); prev.rafId = null; }
      if (prefersReducedMotion() || (active !== null && dragging.current)) {
        animRef.current = { current: cloneFrame(target), to: target, rafId: null, lastTs: 0 };
        paintLiquidFrame(domRefs.current, animRef.current.current, metaRef.current);
        return;
      }
      const { from, to, done } = prepareAnimation(prev.current, target);
      if (done) {
        animRef.current = { current: to, to, rafId: null, lastTs: 0 };
        paintLiquidFrame(domRefs.current, to, metaRef.current);
        return;
      }
      const state = { current: from, to, rafId: 0 as number | null, lastTs: 0 };
      animRef.current = state;
      paintLiquidFrame(domRefs.current, state.current, metaRef.current);
      const tickFrame = (ts: number) => {
        if (animRef.current !== state) return;
        const dt = state.lastTs === 0 ? 16.7 : ts - state.lastTs;
        state.lastTs = ts;
        const settled = stepFrame(state.current, state.to, dt);
        paintLiquidFrame(domRefs.current, state.current, metaRef.current);
        if (settled) { state.rafId = null; return; }
        state.rafId = requestAnimationFrame(tickFrame);
      };
      state.rafId = requestAnimationFrame(tickFrame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [geometry, populated]);

    useLayoutEffect(() => {
      if (animRef.current?.rafId !== null && animRef.current) {
        paintLiquidFrame(domRefs.current, animRef.current.current, metaRef.current);
      }
    });

    useEffect(() => () => {
      if (animRef.current?.rafId !== null && animRef.current?.rafId !== undefined) cancelAnimationFrame(animRef.current.rafId);
    }, []);

    if (!populated) {
      return (
        <div {...bind} {...patchAttrs(isPatched, pulseKey)} className={`forma-reveal flex min-w-0 flex-col gap-2 rounded-[18px] border border-[color:var(--line)] bg-[var(--surface)] p-3.5 shadow-[var(--shadow-card)] ${patchClass(isPatched, pulseKey)}`}>
          <span className="truncate text-[13px] font-medium leading-5 text-[var(--fg)]">{props.title}</span>
          <div className="flex h-[112px] items-center justify-center"><span className="text-[12px] leading-4 text-[var(--fg-muted)]">{fr ? "Aucun point de projection" : "No projection points yet"}</span></div>
        </div>
      );
    }

    const money = (v: number) => `${v < 0 ? "-" : ""}${m.symbol}${preciseAmount(Math.abs(v), Boolean(m.symbol))}`;
    const versus = m.hasBaseline ? `vs ${(effectiveBaseLabel ?? "base").toLowerCase()}` : fr ? "vs départ" : "vs start";
    const tone = m.delta > 0 ? "text-[var(--positive)]" : m.delta < 0 ? "text-[var(--warning)]" : "text-[var(--fg-muted)]";
    const spreadTone = m.delta > 0 ? "positive" : m.delta < 0 ? "warning" : "muted";
    const spread = spreadLabel(m.delta, m.symbol);
    const reference = m.baseValue === null ? null : money(m.baseValue);
    const unavailable = Boolean(effectiveBaseline?.length) && !m.hasBaseline;
    const pinnedOverlaps = pinnedBaseline !== null && m.hasBaseline && geometry.values.length === pinnedBaseline.length && geometry.values.every((val, idx) => Math.abs(val - (pinnedBaseline[idx] ?? NaN)) < 1e-6);
    const cursor = m.cursor, baseCursorR = m.baseCursor, endR = geometry.end;
    const pillX = clamp(((cursor?.x ?? 0) + layout.pad) * scale, 0, width);
    const rawWhen = readHorizon(props.horizonLabel ?? "", scrubFrac, lang);
    const when = props.horizonLabel?.trim() ? rawWhen : m.index !== null ? `Pt ${Math.round(m.index) + 1}/${m.count}` : rawWhen;
    const primary0 = geometry.values[0] ?? 0, base0 = geometry.baseline?.[0];
    const showNoBreakEven = m.hasBaseline && be === null && base0 !== undefined && primary0 < base0;
    const scrubbable = m.last > 0;
    const atBreakEven = Boolean(be && m.index !== null && Math.abs(m.index - be.index) <= Math.max(0.35, m.last * 0.035));
    const atTargetHit = Boolean(targetHit && m.index !== null && Math.abs(m.index - targetHit.index) <= Math.max(0.35, m.last * 0.035));
    const diamondR = radii(atTargetHit ? 6 : 5);
    const targetReached = m.target !== null && m.value >= m.target;
    const tipSpread = m.hasBaseline || (m.index !== null && m.index > 0) ? spread : null;
    const togglePin = () => setField(formName, "ProjectionChart", pinKey, pinnedBaseline ? null : [...geometry.values], !host?.readOnly);

    return (
      <div {...bind} {...patchAttrs(isPatched, pulseKey)} className={`forma-reveal flex min-w-0 flex-col gap-2 rounded-[18px] border border-[color:var(--line)] bg-[var(--surface)] p-3.5 sm:px-4 sm:py-3 shadow-[var(--shadow-card)] ${patchClass(isPatched, pulseKey)}`}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="min-w-0 flex-1"><ProjectionHead title={props.title} series={seriesLabel} baseline={m.hasBaseline ? (effectiveBaseLabel ?? "Base") : null} target={m.target === null ? null : `${fr ? "Cible" : "Target"} ${money(m.target)}`} /></div>
          {m.count > 1 ? (
            <button type="button" data-testid="projection-pin-baseline" aria-pressed={Boolean(pinnedBaseline)}
              onClick={togglePin}
              className="forma-press forma-focus-glow inline-flex min-h-7 items-center rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] px-2.5 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)] transition-colors duration-150 hover:border-[color:var(--line-strong)] hover:text-[var(--fg)]">
              {pinnedBaseline ? (fr ? "Retirer l’épingle" : "Clear pin") : fr ? "Épingler" : "Pin baseline"}
            </button>
          ) : null}
          {showNoBreakEven ? <span data-testid="forma-no-breakeven" className="inline-flex items-center whitespace-nowrap rounded-full bg-[var(--surface-alt)] px-2.5 py-0.5 text-[12px] leading-4 text-[var(--fg-muted)]">{fr ? "Aucun seuil sur la période" : "No break-even in horizon"}</span> : null}
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-[26px] sm:text-[28px] font-semibold leading-[1.15] tracking-[-0.03em] tabular-nums text-[var(--fg)]">{money(m.value)}</span>
          </div>
          {m.last > 0 ? (
            <span className={`min-w-0 whitespace-nowrap text-[13px] font-medium leading-5 tabular-nums ${unavailable || pinnedOverlaps ? "text-[var(--fg-muted)]" : tone}`}>
              {unavailable ? (fr ? "Comparaison indisponible" : "Comparison unavailable") : pinnedOverlaps ? (fr ? "Épinglée — ajuste un curseur" : "Pinned — adjust sliders to compare") : `${spread} ${versus}`}
            </span>
          ) : null}
        </div>
        <div ref={chartBoxRef} className="relative min-w-0 max-h-[245px]">
          <div className="flex min-h-[34px] flex-wrap items-center gap-x-3 gap-y-1">
            {beLabel ? <span data-testid="forma-breakeven" hidden={!!cursor} className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--fg)]">
              <span aria-hidden="true" className="inline-block h-3 w-[3px] rounded-full bg-[var(--positive)]" />{beLabel}
            </span> : null}
            {!cursor && targetHit && goalWhen ? <ProjectionGoalChip when={goalWhen} lang={lang} /> : null}
            {cursor ? <ProjectionTip x={pillX} boxWidth={width} when={atBreakEven && beLabel ? `${when} · ${fr ? "Seuil" : "Break-even"}` : when} value={money(m.value)}
              reference={reference} spread={tipSpread} spreadTone={spreadTone} /> : null}
          </div>
          <svg
            viewBox={layout.viewBox} preserveAspectRatio="none" style={{ height: svgHeight }}
            aria-label={fr ? `${props.title} — courbe de projection` : `${props.title} projection curve`}
            {...(scrubbable ? {
              role: "slider", tabIndex: 0, "aria-orientation": "horizontal" as const,
              "aria-valuemin": 0, "aria-valuemax": m.last, "aria-valuenow": m.index ?? m.last,
              "aria-valuetext": `${m.index === null ? (fr ? "Fin" : "Final") : Number.isInteger(m.index) ? (fr ? `Point ${m.index + 1} sur ${m.count}, ${when}` : `Point ${m.index + 1} of ${m.count}, ${when}`) : when}: ${money(m.value)}`
                + (reference ? `, ${effectiveBaseLabel ?? "Base"}: ${reference}, Δ ${spread}` : ""),
            } : { role: "img" })}
            className="forma-focus-glow w-full overflow-visible aria-[orientation=horizontal]:cursor-crosshair touch-pan-y select-none rounded-[8px] outline-none"
            {...(scrubbable ? projectionScrub(m.index, m.last, dragging, setActive) : {})}
          >
            <defs>
              <clipPath id={clipId + "-walked"}><rect ref={el => { domRefs.current.walkedClipRect = el; }} style={GEOMETRY} x={0} y={0} width={cursor ? cursor.x : VIEW_W} height={VIEW_H} /></clipPath>
              <clipPath id={clipId + "-draw"}><rect className="forma-svg-draw-rect" x={0} y={0} width={VIEW_W} height={VIEW_H} /></clipPath>
              <linearGradient id={clipId + "-area-grad"} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" style={{ stopColor: INK }} stopOpacity={0.48} />
                <stop offset="58%" style={{ stopColor: INK }} stopOpacity={0.22} />
                <stop offset="100%" style={{ stopColor: INK }} stopOpacity={0.04} />
              </linearGradient>
            </defs>

            {geometry.yTicks.map((value, tickIndex) => {
              const gy = PLOT_T + (1 - (value - geometry.min) / (geometry.max - geometry.min || 1)) * (PLOT_B - PLOT_T);
              return (
                <g key={tickIndex}>
                  <line ref={el => { domRefs.current.tickLines[tickIndex] = el; }} x1={PLOT_L} x2={PLOT_R} y1={gy} y2={gy} strokeWidth={1} vectorEffect="non-scaling-stroke" style={{ ...GEOMETRY, stroke: "var(--line)" }} />
                  <text ref={el => { domRefs.current.tickTexts[tickIndex] = el; }} x={PLOT_L - 8 / scale} transform={`scale(1 ${ratio})`} y={gy / ratio + textSize / 3} textAnchor="end" fontSize={textSize} className="tabular-nums" style={{ ...GEOMETRY, fill: "var(--fg-muted)" }}>{tick(value)}</text>
                </g>
              );
            })}

            {geometry.negativeBandPath && !cursor ? <path ref={el => { domRefs.current.negBand = el; }} d={geometry.negativeBandPath} style={{ ...GEOMETRY, fill: "var(--prism-warm)", fillOpacity: "var(--chart-pre-op)" }} /> : null}
            {geometry.positiveBandPath && !cursor ? <path ref={el => { domRefs.current.posBand = el; }} style={GEOMETRY} d={geometry.positiveBandPath} fill={`url(#${clipId}-area-grad)`} /> : null}
            {geometry.areaPath ? <path ref={el => { domRefs.current.areaPath = el; }} style={GEOMETRY} d={geometry.areaPath}
              clipPath={`url(#${clipId}-walked)`} fill={`url(#${clipId}-area-grad)`} /> : null}
            {geometry.basePath ? <path ref={el => { domRefs.current.basePath = el; }} d={geometry.basePath} fill="none" strokeDasharray="4 5" strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinecap="round" style={{ ...GEOMETRY, stroke: "var(--fg-muted)" }} /> : null}
            {m.target !== null && m.targetY !== null ? <line ref={el => { domRefs.current.targetLine = el; }} x1={PLOT_L} x2={PLOT_R} y1={m.targetY} y2={m.targetY} strokeDasharray="2 4" strokeWidth={1.6} strokeLinecap="round" vectorEffect="non-scaling-stroke" style={{ ...GEOMETRY, stroke: targetReached ? "var(--positive)" : "var(--fg-muted)", opacity: targetReached ? 0.78 : 0.68 }} /> : null}
            {m.zeroY !== null ? <line ref={el => { domRefs.current.zeroLine = el; }} x1={PLOT_L} x2={PLOT_R} y1={m.zeroY} y2={m.zeroY} strokeWidth={1} style={{ ...GEOMETRY, stroke: "var(--fg-muted)", opacity: 0.5 }} /> : null}
            {geometry.primaryPath ? (
              <>
                <path ref={el => { domRefs.current.primaryGlowPath = el; }} d={geometry.primaryPath} clipPath={`url(#${clipId}-draw)`} fill="none" style={GEOMETRY} strokeWidth={8} strokeOpacity={0.22} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" stroke={INK} />
                <path ref={el => { domRefs.current.primaryPath = el; }} d={geometry.primaryPath} clipPath={`url(#${clipId}-draw)`} fill="none" style={GEOMETRY} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" stroke={INK} />
              </>
            ) : null}

            {be && beLabel ? (
              <g ref={el => { domRefs.current.breakEvenGroup = el; }} className="forma-be-glide" style={{ transform: `translate(${be.x}px, ${be.y}px)` }}>
                <line ref={el => { domRefs.current.breakEvenLine = el; }} x1={0} x2={0} y1={0} y2={PLOT_B - be.y} strokeDasharray="2 3" strokeWidth={1} style={{ ...GEOMETRY, stroke: "var(--positive)", opacity: atBreakEven ? 0.92 : 0.65 }} />
                <ellipse cx={0} cy={0} {...radii(atBreakEven ? 11 : 7.5)} fill="var(--positive)" fillOpacity={atBreakEven ? 0.28 : 0.14} style={GEOMETRY} />
                <ellipse cx={0} cy={0} {...radii(atBreakEven ? 5.4 : 4.5)} vectorEffect="non-scaling-stroke" strokeWidth={2} style={{ ...GEOMETRY, fill: "var(--positive)", stroke: "var(--surface)" }} />
              </g>
            ) : null}

            {targetHit ? (
              <g ref={el => { domRefs.current.targetHitGroup = el; }} data-testid="forma-target-hit" className="forma-be-glide" style={{ transform: `translate(${targetHit.x}px, ${targetHit.y}px)` }}>
                <line ref={el => { domRefs.current.targetHitLine = el; }} x1={0} x2={0} y1={0} y2={PLOT_B - targetHit.y} strokeDasharray="2 3" strokeWidth={1} style={{ ...GEOMETRY, stroke: "var(--positive)", opacity: atTargetHit ? 0.92 : 0.65 }} />
                <ellipse cx={0} cy={0} {...radii(atTargetHit ? 11 : 7.5)} fill="var(--positive)" fillOpacity={atTargetHit ? 0.28 : 0.14} style={GEOMETRY} />
                <polygon points={`0,${-diamondR.ry} ${diamondR.rx},0 0,${diamondR.ry} ${-diamondR.rx},0`} vectorEffect="non-scaling-stroke" strokeWidth={2} style={{ ...GEOMETRY, fill: "var(--positive)", stroke: "var(--surface)" }} />
              </g>
            ) : null}

            {cursor ? (
              <g>
                <line ref={el => { domRefs.current.cursorLine = el; }} x1={cursor.x} x2={cursor.x} y1={PLOT_T} y2={PLOT_B} strokeWidth={1.2} strokeDasharray="2 3" style={{ ...GEOMETRY, stroke: INK, opacity: 0.56 }} />
                {m.hasBaseline && baseCursorR ? <ellipse ref={el => { domRefs.current.baseCursorDot = el; }} data-chart-secondary="true" cx={baseCursorR.x} cy={baseCursorR.y} {...radii(3.8)} vectorEffect="non-scaling-stroke" strokeWidth={1.5} style={{ ...GEOMETRY, fill: "var(--fg-muted)", stroke: "var(--surface)" }} /> : null}
                <ellipse ref={el => { domRefs.current.cursorHalo = el; }} cx={cursor.x} cy={cursor.y} {...radii(11.5)} fill={INK} fillOpacity={0.26} style={GEOMETRY} />
                <ellipse ref={el => { domRefs.current.cursorDot = el; }} style={GEOMETRY} data-chart-marker="true" cx={cursor.x} cy={cursor.y} {...radii(5.2)} vectorEffect="non-scaling-stroke" strokeWidth={2.5} fill="var(--surface)" stroke={INK} />
              </g>
            ) : endR ? (
              <g>
                <ellipse ref={oldEnd} cx={endR.x} cy={endR.y} {...radii(5)} vectorEffect="non-scaling-stroke" strokeWidth={1.4} stroke="var(--fg-muted)" strokeDasharray="2 2" fill="none" opacity={0} aria-hidden="true" style={GEOMETRY} />
                <ellipse ref={el => { domRefs.current.endHalo = el; }} cx={endR.x} cy={endR.y} {...radii(9.5)} fill={INK} fillOpacity={0.18} style={GEOMETRY} />
                <ellipse ref={el => { domRefs.current.endDot = el; }} className="forma-chart-dot-arrive" style={GEOMETRY} cx={endR.x} cy={endR.y} {...radii(4.4)} vectorEffect="non-scaling-stroke" strokeWidth={2} fill={INK} stroke="var(--surface)" />
              </g>
            ) : null}
          </svg>
        </div>

        <ProjectionAxis horizon={props.horizonLabel ?? "Horizon"} from={layout.start} to={layout.end} compact={layout.compact} lang={lang} />
      </div>
    );
  },
});
