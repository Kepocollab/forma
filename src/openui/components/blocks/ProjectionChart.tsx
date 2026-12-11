import { defineComponent } from "@openuidev/react-lang";
import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { z } from "zod";
import { clamp, formatNumber } from "../../format";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { PLOT_B, PLOT_L, PLOT_R, PLOT_T, VIEW_H, VIEW_W, buildProjectionGeometry, resolveProjectionModel } from "./projectionMath";
import { compactAmount, preciseAmount } from "./projectionFormat";

export const ProjectionChart = defineComponent({
  name: "ProjectionChart",
  description:
    "Interactive reactive SVG projection curve from numeric points. Supports optional horizonLabel, target threshold line, baseline comparison curve, and currency symbol.",
  props: z.object({
    title: z.string(),
    points: z.array(z.number()),
    horizonLabel: z.string().optional(),
    target: z.number().optional(),
    baseline: z.array(z.number()).optional(),
    symbol: z.string().optional(),
  }),
  component: ({ props, bindSource }) => {
    const gradientId = `forma-proj-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const [active, setActive] = useState<number | null>(null);
    const dragging = useRef(false);
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const rawPoints = props.points ?? [];

    // Static spline geometry, recomputed only on series changes — never on scrubs.
    const geometry = useMemo(
      () => buildProjectionGeometry({ rawPoints: props.points ?? [], rawBaseline: props.baseline, rawTarget: props.target, rawSymbol: props.symbol }),
      [props.points, props.baseline, props.target, props.symbol],
    );
    const m = useMemo(() => resolveProjectionModel(geometry, active), [geometry, active]);

    if (rawPoints.length === 0) {
      return (
        <div
          {...bind}
          {...patchAttrs(isPatched, pulseKey)}
          className={`forma-reveal flex min-w-0 flex-col gap-2 rounded-[14px] bg-[var(--surface-alt)] p-4 ${patchClass(isPatched, pulseKey)}`}
        >
          <span className="truncate text-[13px] font-medium leading-5 text-[var(--fg)]">{props.title}</span>
          <div className="flex h-[112px] items-center justify-center">
            <span className="text-[12px] leading-4 text-[var(--fg-muted)]">No projection points yet</span>
          </div>
        </div>
      );
    }

    const money = (v: number) => `${v < 0 ? "-" : ""}${m.symbol}${preciseAmount(v)}`;
    const tick = (v: number) => `${v < 0 ? "-" : ""}${m.symbol}${compactAmount(v, 1)}`;
    const tone =
      m.delta > 0 ? "text-[var(--positive)]" : m.delta < 0 ? "text-[var(--warning)]" : "text-[var(--fg-muted)]";
    const cursor = m.cursor;
    const pillLeft = cursor ? clamp((cursor.x / VIEW_W) * 100, 16, 84) : 50;
    const pillTop = cursor && cursor.y > VIEW_H * 0.52 ? "4%" : "52%";
    const deltaLabel = m.hasBaseline ? "vs base" : "vs start";
    const be = m.breakEven;
    const beYears = be ? /(\d+)\s*years?/i.exec(props.horizonLabel ?? "")?.[1] : undefined;
    const beMonths = be && beYears === undefined ? /(\d+)\s*months?/i.exec(props.horizonLabel ?? "")?.[1] : undefined;
    const beLabel = be ? (beYears ? `Break-even · Yr ${(Number(beYears) * be.fraction).toFixed(1)}` : beMonths ? `Break-even · Mo ${Math.round(Number(beMonths) * be.fraction)}` : `Break-even · ${Math.round(be.fraction * 100)}%`) : null;
    const bePillW = beLabel ? beLabel.length * 7.2 + 22 : 0;
    const bePillLeft = be ? clamp(be.x - bePillW / 2, PLOT_L + 4, PLOT_R - bePillW - 4) : 0;
    const bePillTop = be ? clamp(be.y - 27, PLOT_T + 2, PLOT_B - 24) : 0;
    const beOffX = be ? bePillLeft - be.x : 0, beOffY = be ? bePillTop - be.y : 0;
    const primary0 = geometry.values[0] ?? 0, base0 = geometry.baseline?.[0];
    const showNoBreakEven = m.hasBaseline && be === null && base0 !== undefined && primary0 < base0;

    const scrubFromEvent = (event: PointerEvent<SVGSVGElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || m.last <= 0) return;
      const localX = ((event.clientX - rect.left) / rect.width) * VIEW_W;
      setActive(Math.round(clamp((localX - PLOT_L) / (PLOT_R - PLOT_L), 0, 1) * m.last));
    };

    const handleKey = (event: KeyboardEvent<SVGSVGElement>) => {
      const steps: Record<string, number | null> = {
        ArrowLeft: Math.max(0, (m.index ?? m.last) - 1), ArrowRight: Math.min(m.last, (m.index ?? m.last) + 1),
        Home: 0, End: m.last, Escape: null,
      };
      if (!(event.key in steps)) return;
      event.preventDefault();
      setActive(steps[event.key] ?? null);
    };

    const legend = [
      { label: "Projected", marker: "h-1.5 w-1.5 rounded-full bg-[var(--signal)]" },
      ...(m.hasBaseline ? [{ label: "Base", marker: "h-0 w-3 border-t border-dashed border-[var(--fg-muted)]" }] : []),
      ...(m.target !== null ? [{ label: "Target", marker: "h-px w-3 bg-[var(--positive)]" }] : []),
    ];

    return (
      <div
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        className={`forma-reveal flex min-w-0 flex-col gap-2.5 rounded-[14px] bg-[var(--surface-alt)] p-4 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-5 text-[var(--fg)]">{props.title}</span>
          <span className="flex shrink-0 items-center gap-3 text-[12px] leading-4 text-[var(--fg-muted)]">
            {legend.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className={item.marker} />
                {item.label}
              </span>
            ))}
            {showNoBreakEven ? <span data-testid="forma-no-breakeven" className="inline-flex items-center whitespace-nowrap rounded-full border border-[color:var(--line)] bg-[var(--surface)] px-2 py-0.5 text-[12px] leading-4 text-[var(--fg-muted)]">No break-even in horizon</span> : null}
          </span>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-[26px] sm:text-[28px] font-semibold leading-8 tracking-[-0.025em] forma-mono tabular-nums text-[var(--fg)]">{money(m.value)}</span>
            <span className="shrink-0 text-[12px] forma-mono tabular-nums text-[var(--fg-muted)]">{m.index === null ? (m.last === 0 ? "start" : "final") : `${m.index + 1} / ${m.count}`}</span>
          </div>
          {m.last > 0 ? (
            <span className={`shrink-0 text-[12px] font-medium leading-5 forma-mono tabular-nums ${tone}`}>
              {`${m.delta > 0 ? "+" : m.delta < 0 ? "-" : ""}${m.symbol}${compactAmount(Math.abs(m.delta), 1)}`}
              {m.percent === null ? "" : ` · ${m.percent > 0 ? "+" : m.percent < 0 ? "-" : ""}${formatNumber(Math.abs(m.percent), 1)}%`}
              <span className="ml-1 font-normal text-[var(--fg-muted)]">
                {m.hasBaseline ? "vs base" : "vs start"}
              </span>
            </span>
          ) : null}
        </div>

        <div className="relative">
          {cursor ? (
            <div
              aria-hidden="true"
              data-chart-readout="true"
              className="pointer-events-none absolute z-10 flex -translate-x-1/2 flex-col gap-0.5 whitespace-nowrap rounded-[12px] border border-[color:var(--line-strong)] bg-[var(--surface)]/85 px-3 py-2 backdrop-blur-md shadow-[var(--shadow-card)] transition-[left,top] duration-150 ease-[cubic-bezier(0.22,0.61,0.36,1)] motion-reduce:transition-none"
              style={{ left: `${pillLeft}%`, top: pillTop }}
            >
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[var(--surface-alt)] px-1.5 py-0.5 text-[12px] font-medium leading-4 forma-mono tabular-nums text-[var(--fg-muted)]">{`${(m.index ?? 0) + 1}/${m.count}`}</span>
                <span className="text-[14px] font-semibold leading-4 forma-mono tabular-nums text-[var(--fg)]">{money(m.value)}</span>
              </div>
              <div className="flex items-center gap-2">
                {m.baseValue !== null ? <span className="text-[12px] forma-mono tabular-nums text-[var(--fg-muted)]">{`Base ${money(m.baseValue)}`}</span> : null}
                <span className={`text-[12px] font-semibold leading-4 forma-mono tabular-nums ${tone}`}>{`${m.delta > 0 ? "+" : m.delta < 0 ? "-" : ""}${m.symbol}${preciseAmount(Math.abs(m.delta))}`}<span className="ml-1 font-normal text-[var(--fg-muted)]">{deltaLabel}</span></span>
              </div>
            </div>
          ) : null}

          <svg
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} role="slider" aria-label={`${props.title} projection curve`}
            aria-valuemin={0} aria-valuemax={m.last} aria-valuenow={m.index ?? m.last} aria-orientation="horizontal" tabIndex={0}
            aria-valuetext={`${m.index === null ? "Final" : `Point ${m.index + 1} of ${m.count}`}: ${money(m.value)}`}
            className="w-full cursor-crosshair touch-pan-y select-none rounded-[6px] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)]"
            onKeyDown={handleKey} onBlur={() => { if (!dragging.current) setActive(null); }}
            onPointerDown={(event) => { dragging.current = true; event.currentTarget.focus({ preventScroll: true }); event.currentTarget.setPointerCapture(event.pointerId); scrubFromEvent(event); }}
            onPointerMove={(event) => { if (event.pointerType === "touch" && !dragging.current) return; scrubFromEvent(event); }}
            onPointerUp={(event) => { dragging.current = false; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
            onPointerCancel={() => { dragging.current = false; }} onPointerLeave={() => { if (!dragging.current) setActive(null); }}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" style={{ stopColor: "var(--signal)", stopOpacity: 0.26 }} />
                <stop offset="100%" style={{ stopColor: "var(--signal)", stopOpacity: 0 }} />
              </linearGradient>
              <linearGradient id={`${gradientId}-win`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" style={{ stopColor: "var(--signal)", stopOpacity: 0.34 }} />
                <stop offset="100%" style={{ stopColor: "var(--positive)", stopOpacity: 0.28 }} />
              </linearGradient>
            </defs>

            {m.yTicks.map((value) => {
              const gy = PLOT_T + (1 - (value - m.min) / (m.max - m.min || 1)) * (PLOT_B - PLOT_T);
              return (
                <g key={value}>
                  <line x1={PLOT_L} x2={PLOT_R} y1={gy} y2={gy} strokeDasharray="3 5" strokeWidth={1} style={{ stroke: "var(--line)" }} />
                  <text x={PLOT_L - 8} y={gy + 4} textAnchor="end" fontSize={12} className="forma-mono tabular-nums" style={{ fill: "var(--fg-muted)" }}>{tick(value)}</text>
                </g>
              );
            })}

            {be && (m.preBandPath || m.postBandPath) ? (
              <>
                {m.preBandPath ? <path d={m.preBandPath} fillOpacity={0.22} style={{ fill: "var(--prism-warm)" }} /> : null}
                {m.postBandPath ? <path d={m.postBandPath} fill={`url(#${gradientId}-win)`} /> : null}
              </>
            ) : m.bandPath ? (
              <path d={m.bandPath} fillOpacity={0.12} style={{ fill: base0 !== undefined && primary0 < base0 ? "var(--prism-warm)" : "var(--signal)" }} />
            ) : null}
            {m.areaPath ? <path d={m.areaPath} fill={`url(#${gradientId})`} /> : null}
            {m.basePath ? (
              <path d={m.basePath} fill="none" strokeDasharray="4 4" strokeWidth={1.35} strokeLinecap="round" style={{ stroke: "var(--fg-muted)", opacity: 0.72 }} />
            ) : null}

            {m.target !== null && m.targetY !== null ? (
              <g>
                <line x1={PLOT_L} x2={PLOT_R} y1={m.targetY} y2={m.targetY} strokeDasharray="3 4" strokeWidth={1.25} style={{ stroke: "var(--positive)" }} />
                <text x={PLOT_R} y={Math.max(PLOT_T + 12, m.targetY - 6)} textAnchor="end" fontSize={12} className="forma-mono tabular-nums" style={{ fill: "var(--positive)" }}>{`Target ${money(m.target)}`}</text>
              </g>
            ) : null}

            {m.zeroY !== null ? (
              <line x1={PLOT_L} x2={PLOT_R} y1={m.zeroY} y2={m.zeroY} strokeWidth={1} style={{ stroke: "var(--fg-muted)", opacity: 0.5 }} />
            ) : null}
            {m.primaryPath ? (
              <path className="forma-chart-draw forma-curve-glow" d={m.primaryPath} fill="none" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--signal)" }} />
            ) : null}

            {be && beLabel ? (
              <g data-testid="forma-breakeven" className="forma-breakeven-glide" style={{ transform: `translate(${be.x}px, ${be.y}px)` }}>
                <line x1={0} x2={0} y1={0} y2={PLOT_B - be.y} strokeDasharray="2 3" strokeWidth={1} style={{ stroke: "var(--positive)", opacity: 0.65 }} />
                <circle cx={0} cy={0} r={7} fillOpacity={0.16} style={{ fill: "var(--positive)" }} />
                <circle cx={0} cy={0} r={4} strokeWidth={2} style={{ fill: "var(--positive)", stroke: "var(--surface-alt)" }} />
                <rect x={beOffX} y={beOffY} width={bePillW} height={22} rx={11} strokeWidth={1} style={{ fill: "var(--surface)", stroke: "var(--line-strong)" }} />
                <text x={beOffX + bePillW / 2} y={beOffY + 15} textAnchor="middle" fontSize={12} fontWeight={600} className="forma-mono tabular-nums" style={{ fill: "var(--positive)" }}>{beLabel}</text>
              </g>
            ) : null}

            {m.cursor ? (
              <g>
                <line x1={m.cursor.x} x2={m.cursor.x} y1={PLOT_T} y2={PLOT_B} strokeDasharray="3 3" strokeWidth={1} style={{ stroke: "var(--line-strong)" }} />
                {m.hasBaseline && m.baseCursor ? <circle cx={m.baseCursor.x} cy={m.baseCursor.y} r={3} style={{ fill: "var(--fg-muted)" }} /> : null}
                <circle cx={m.cursor.x} cy={m.cursor.y} r={9} fillOpacity={0.2} style={{ fill: "var(--signal)" }} />
                <circle cx={m.cursor.x} cy={m.cursor.y} r={5} strokeWidth={2.5} style={{ fill: "var(--surface)", stroke: "var(--signal)" }} />
              </g>
            ) : m.end ? (
              <g>
                <circle cx={m.end.x} cy={m.end.y} r={8} fillOpacity={0.14} style={{ fill: "var(--signal)" }} />
                <circle cx={m.end.x} cy={m.end.y} r={4} strokeWidth={2} style={{ fill: "var(--signal)", stroke: "var(--surface-alt)" }} />
              </g>
            ) : null}
          </svg>
        </div>

        <div className="flex items-baseline justify-between gap-2 text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]"><span>Start</span><span>50%</span><span className="truncate text-right">{props.horizonLabel ?? "Horizon"}</span></div>
      </div>
    );
  },
});
