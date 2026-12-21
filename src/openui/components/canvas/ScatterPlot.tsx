/**
 * 2D Trade-off ScatterPlot with auto-computed Pareto frontier, hatched ideal corner,
 * animated curve draw-in, intent quick-picks, and `LiquidValue` stat inspector.
 * Built for AI benchmarks, model/product specs, and cost × quality trade-offs (NEVER BudgetSplit).
 */
import "@/styles/traitCanvas.css";
import "@/styles/traitCanvasActions.css";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { LiquidValue } from "../interactive/interactiveMotion";
import { clampNum, cleanText, formatCanvasNum, readElementProps, useDampedReticle, useIsomorphicLayoutEffect } from "./canvasKit";
import { createInkSceneAnimator } from "./inkDrawEngine";
import {
  computeParetoIds, computeScatterLayout, idealLabelPlacement, pickScatterIntents, placeScatterLabels,
  SCATTER_H, SCATTER_PAD, SCATTER_W, type CleanScatterPoint,
} from "./scatterMath";

export { computeParetoIds, type CleanScatterPoint };

interface RawPoint {
  readonly id?: unknown;
  readonly label?: unknown;
  readonly x?: unknown;
  readonly y?: unknown;
  readonly size?: unknown;
  readonly group?: unknown;
  readonly note?: unknown;
}

export const ScatterPoint = defineComponent({
  name: "ScatterPoint",
  description:
    "One plotted item inside ScatterPlot: id, short label, numeric x, numeric y, optional numeric size (e.g. speed tok/s), optional group, optional concise note.",
  props: z.object({
    id: z.string(),
    label: z.string(),
    x: z.number(),
    y: z.number(),
    size: z.number().nullable().optional(),
    group: z.string().nullable().optional(),
    note: z.string().nullable().optional(),
  }),
  component: () => null,
});

export const ScatterPlot = defineComponent({
  name: "ScatterPlot",
  description:
    '2D trade-off scatter plot with auto-computed Pareto frontier & optimal corner (title, xLabel, yLabel, xBetter "low"|"high", yBetter "low"|"high", $selected string, points: ScatterPoint[]). Use for AI benchmarks, specs, models, or products.',
  props: z.object({
    title: z.string(),
    xLabel: z.string(),
    yLabel: z.string(),
    xBetter: z.enum(["low", "high"]),
    yBetter: z.enum(["low", "high"]),
    selected: reactive(z.string()),
    points: z.array(ScatterPoint.ref),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const lang = host?.lang ?? "fr";
    const fr = lang === "fr";
    const uid = useId().replace(/:/g, "");
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const selField = useStateField("selected", props.selected);
    const [hoveredId, setHoveredId] = useState("");
    const pillsRoving = useRovingHighlight(".tc-pill-btn:not(:disabled)");
    const svgRef = useRef<SVGSVGElement | null>(null);
    const retXRef = useRef<SVGLineElement | null>(null);
    const retYRef = useRef<SVGLineElement | null>(null);
    const retRingRef = useRef<SVGCircleElement | null>(null);
    const animRef = useRef<ReturnType<typeof createInkSceneAnimator> | null>(null);
    if (!animRef.current) animRef.current = createInkSceneAnimator();

    const title = cleanText(props.title, 72) || (fr ? "Compromis 2D" : "2D Trade-off");
    const xLabel = cleanText(props.xLabel, 44) || "X";
    const yLabel = cleanText(props.yLabel, 44) || "Y";
    const xBetter = props.xBetter === "high" ? "high" : "low";
    const yBetter = props.yBetter === "low" ? "low" : "high";

    const points = useMemo<CleanScatterPoint[]>(() => {
      const raw = readElementProps<RawPoint>(props.points, "ScatterPoint"), seen = new Map<string, number>();
      return raw.flatMap((r, i) => {
        const x = Number(r.x), y = Number(r.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
        const label = cleanText(r.label, 32) || `P${i + 1}`;
        const base = cleanText(r.id, 32) || `pt${i}`, dup = seen.get(base) ?? 0;
        seen.set(base, dup + 1);
        const id = dup === 0 ? base : `${base}-${dup}`;
        const size = r.size !== null && r.size !== undefined && Number.isFinite(Number(r.size)) && Number(r.size) > 0 ? Number(r.size) : 0;
        const group = cleanText(r.group, 28) || undefined;
        const note = cleanText(r.note, 140) || undefined;
        return [{ id, label, x, y, size, ...(group ? { group } : {}), ...(note ? { note } : {}) }];
      });
    }, [props.points]);

    const paretoIds = useMemo(() => computeParetoIds(points, xBetter, yBetter), [points, xBetter, yBetter]);
    const layout = useMemo(() => computeScatterLayout(points, paretoIds, xBetter, yBetter), [points, paretoIds, xBetter, yBetter]);
    const bestPicks = useMemo(() => pickScatterIntents(points, paretoIds, xBetter, yBetter), [points, paretoIds, xBetter, yBetter]);
    const idealText = fr ? "Zone idéale" : "Sweet spot";
    const idealLabel = useMemo(() => idealLabelPlacement(layout.idealRect, xBetter, yBetter), [layout.idealRect, xBetter, yBetter]);
    const labelPos = useMemo(() => placeScatterLabels(layout.mapped, idealLabel, idealText), [layout.mapped, idealLabel, idealText]);

    const selectedId = typeof selField.value === "string" && points.some((p) => p.id === selField.value)
      ? selField.value
      : (bestPicks.balanced?.id ?? points[0]?.id ?? "");
    const activeId = hoveredId && points.some((p) => p.id === hoveredId) ? hoveredId : selectedId;
    const active = points.find((p) => p.id === activeId) ?? points[0] ?? null;
    const activeMapped = layout.mapped.find((p) => p.id === activeId) ?? layout.mapped[0] ?? null;

    useDampedReticle(activeMapped ? { x: activeMapped.cx, y: activeMapped.cy } : null, {
      xLine: retXRef,
      yLine: retYRef,
      ring: retRingRef,
    });
    useIsomorphicLayoutEffect(() => { animRef.current?.sync(svgRef.current, false); }, [layout.paretoPath, points.length]);
    useEffect(() => () => { animRef.current?.cancel(); }, []);

    const hatchId = `tc-sc-hatch-${uid}`;
    const hasSize = points.some((p) => p.size > 0);

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-testid="trait-scatter-plot"
        data-canvas-ink="prussian"
        data-ink="prussian"
        aria-label={title}
        className={`tc-plate ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="tc-split">
          <div className="tc-sketch-well">
            <svg ref={svgRef} viewBox={`0 0 ${SCATTER_W} ${SCATTER_H}`} style={{ aspectRatio: `${SCATTER_W} / ${SCATTER_H}` }} role="img" aria-label={title}>
              <defs>
                <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="6" stroke="var(--ink-steel)" strokeWidth="1" strokeOpacity="0.24" />
                </pattern>
              </defs>
              <path className="tc-ink-guide" data-ink-draw="true" data-ink-key="grid" d={`M ${SCATTER_PAD.l} 64 L ${SCATTER_W - SCATTER_PAD.r} 64 M ${SCATTER_PAD.l} 114 L ${SCATTER_W - SCATTER_PAD.r} 114 M ${SCATTER_PAD.l} 160 L ${SCATTER_W - SCATTER_PAD.r} 160`} />
              <path className="tc-ink-stroke" data-ink-draw="true" data-ink-key="axes" d={`M ${SCATTER_PAD.l} ${SCATTER_PAD.t} L ${SCATTER_PAD.l} ${SCATTER_H - SCATTER_PAD.b} L ${SCATTER_W - SCATTER_PAD.r} ${SCATTER_H - SCATTER_PAD.b}`} />
              <rect className="tc-ink-hatch" data-ink-wash="true" x={layout.idealRect.x} y={layout.idealRect.y} width={layout.idealRect.w} height={layout.idealRect.h} fill={`url(#${hatchId})`} />
              <text className="tc-ink-sub" x={idealLabel.x} y={idealLabel.y} textAnchor={idealLabel.anchor} style={{ fill: "var(--tc-ink-text)" }}>
                {idealText}
              </text>
              {layout.paretoPath ? <path className="tc-ink-accent" data-ink-draw="true" data-ink-key={`pareto:${layout.paretoPath}`} d={layout.paretoPath} /> : null}
              <text className="tc-ink-sub" x={SCATTER_PAD.l + 4} y={15}>{yLabel} {yBetter === "high" ? "↑" : "↓"}</text>
              <text className="tc-ink-sub" x={(SCATTER_PAD.l + SCATTER_W - SCATTER_PAD.r) / 2} y={SCATTER_H - 6} textAnchor="middle">{xLabel} ({xBetter === "low" ? "←" : "→"})</text>
              {points.length > 0 ? (
                <g aria-hidden="true">
                  <text className="tc-sc-tick" x={SCATTER_PAD.l - 6} y={SCATTER_PAD.t + 4} textAnchor="end">{formatCanvasNum(layout.yMax, lang, 1)}</text>
                  <text className="tc-sc-tick" x={SCATTER_PAD.l - 6} y={SCATTER_H - SCATTER_PAD.b} textAnchor="end">{formatCanvasNum(layout.yMin, lang, 1)}</text>
                  <text className="tc-sc-tick" x={SCATTER_PAD.l} y={SCATTER_H - SCATTER_PAD.b + 14} textAnchor="start">{formatCanvasNum(layout.xMin, lang, 1)}</text>
                  <text className="tc-sc-tick" x={SCATTER_W - SCATTER_PAD.r} y={SCATTER_H - SCATTER_PAD.b + 14} textAnchor="end">{formatCanvasNum(layout.xMax, lang, 1)}</text>
                </g>
              ) : null}
              {activeMapped ? (
                <g aria-hidden="true" data-testid="scatter-reticle">
                  <line ref={retXRef} className="tc-sc-reticle-x" x1="0" y1={SCATTER_PAD.t} x2="0" y2={SCATTER_H - SCATTER_PAD.b} />
                  <line ref={retYRef} className="tc-sc-reticle-y" x1={SCATTER_PAD.l} y1="0" x2={SCATTER_W - SCATTER_PAD.r} y2="0" />
                  <circle ref={retRingRef} className="tc-sc-reticle-ring" cx="0" cy="0" r="15.5" />
                </g>
              ) : null}

              {layout.mapped.map((pt, idx) => {
                const isSel = pt.id === activeId;
                const lp = labelPos[idx] ?? { x: pt.r + 5, y: 4, anchor: "start" as const };
                const r = clampNum(isSel ? pt.r + 1.5 : pt.isPareto ? pt.r : pt.r - 1.2, 4.8, 13);
                return (
                  <g
                    key={pt.id}
                    className="tc-sc-pt"
                    transform={`translate(${pt.cx.toFixed(1)}, ${pt.cy.toFixed(1)})`}
                    style={{ cursor: "pointer" }}
                    onMouseEnter={() => setHoveredId(pt.id)}
                    onMouseLeave={() => setHoveredId("")}
                    onClick={() => selField.setValue(pt.id)}
                  >
                    <circle
                      r={r}
                      fill={isSel ? "var(--ink-steel)" : pt.isPareto ? "color-mix(in srgb, var(--ink-steel) 24%, var(--surface))" : "var(--surface)"}
                      stroke={isSel ? "var(--surface)" : pt.isPareto ? "var(--ink-steel)" : "var(--fg-muted)"}
                      strokeWidth={isSel ? 2.2 : pt.isPareto ? 2 : 1.5}
                      strokeDasharray={!isSel && !pt.isPareto ? "2.5 2" : undefined}
                    />
                    <text className={isSel || pt.isPareto ? "tc-ink-label" : "tc-ink-sub"} x={lp.x} y={lp.y} textAnchor={lp.anchor}>
                      {pt.label}
                    </text>
                  </g>
                );
              })}
              <circle className="tc-ink-nib" cx="0" cy="0" r="3.4" />
            </svg>
            <div className="tc-sketch-bar">
              <button
                type="button"
                onClick={() => animRef.current?.sync(svgRef.current, true)}
                className="tc-pill-btn forma-press"
                aria-label={fr ? "Rejouer le tracé" : "Replay plot"}
              >
                <RotateCcw size={11} strokeWidth={2.2} aria-hidden="true" />
                <span>{fr ? "Rejouer" : "Replay"}</span>
              </button>
            </div>
          </div>

          <div className="tc-side">
            <h3 className="tc-title">{title}</h3>
            {points.length >= 2 ? (
              <div
                ref={pillsRoving.containerRef}
                className="tc-pills forma-roving-host"
                role="group"
                aria-label={fr ? "Objectif" : "Objective"}
                onPointerMove={pillsRoving.onPointerMove}
                onPointerLeave={pillsRoving.onPointerLeave}
                onFocusCapture={pillsRoving.onFocusCapture}
                onBlurCapture={pillsRoving.onBlurCapture}
              >
                <RovingPill style={pillsRoving.pillStyle} className="tc-pills-roving" />
                {bestPicks.bestX && bestPicks.bestX.id !== bestPicks.balanced?.id ? (
                  <button type="button" className="tc-pill-btn forma-press" aria-pressed={selectedId === bestPicks.bestX.id} onClick={() => selField.setValue(bestPicks.bestX!.id)}>
                    {xBetter === "low" ? (fr ? "Min " : "Low ") : (fr ? "Max " : "High ")}{xLabel.split("(")[0]?.trim().slice(0, 14)}
                  </button>
                ) : null}
                {bestPicks.balanced ? (
                  <button type="button" className="tc-pill-btn forma-press" aria-pressed={selectedId === bestPicks.balanced.id} onClick={() => selField.setValue(bestPicks.balanced!.id)}>
                    {fr ? "Équilibré" : "Balanced"}
                  </button>
                ) : null}
                {bestPicks.bestY && bestPicks.bestY.id !== bestPicks.balanced?.id && bestPicks.bestY.id !== bestPicks.bestX?.id ? (
                  <button type="button" className="tc-pill-btn forma-press" aria-pressed={selectedId === bestPicks.bestY.id} onClick={() => selField.setValue(bestPicks.bestY!.id)}>
                    {fr ? "Meilleur " : "Best "}{yLabel.split("(")[0]?.trim().slice(0, 14)}
                  </button>
                ) : null}
              </div>
            ) : null}

            {active ? (
              <div data-testid="scatter-selected-detail">
                <div className="tc-stat"><span>{fr ? "Sélection" : "Selected"}</span><strong key={active.id} className="forma-blur-swap">{active.label}</strong></div>
                <div className="tc-stat"><span>{yLabel}</span><strong><LiquidValue text={formatCanvasNum(active.y, lang)} /></strong></div>
                <div className="tc-stat"><span>{xLabel}</span><strong><LiquidValue text={formatCanvasNum(active.x, lang)} /></strong></div>
                {hasSize && active.size > 0 ? (
                  <div className="tc-stat"><span>{fr ? "Taille / débit" : "Size / speed"}</span><strong><LiquidValue text={formatCanvasNum(active.size, lang)} /></strong></div>
                ) : null}
                <div className="tc-stat">
                  <span>Pareto</span>
                  <strong>{paretoIds.has(active.id) ? (fr ? "Sur la frontière" : "Pareto optimal") : (fr ? "Dominé" : "Dominated")}</strong>
                </div>
                {active.note ? <p key={`${active.id}-note`} className="forma-blur-swap m-0 pt-2 text-[12.5px] leading-[1.42] text-[var(--fg-muted)]">{active.note}</p> : null}
              </div>
            ) : null}
          </div>
        </div>
      </section>
    );
  },
});
