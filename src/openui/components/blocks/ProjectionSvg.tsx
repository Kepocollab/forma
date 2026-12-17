import type { MutableRefObject, RefObject } from "react";
import { projectionScrub } from "./projectionScrub";
import { PLOT_B, PLOT_L, PLOT_R, PLOT_T, VIEW_H, VIEW_W, type ProjectionGeometry, type ProjectionModel } from "./projectionMath";
import type { ProjectionDomRefs } from "./projectionDom";

const INK = "var(--ink-data, var(--signal))";
const GEOMETRY = { transitionProperty: "none" } as const;

interface ProjectionSvgProps {
  clipId: string;
  title: string;
  fr: boolean;
  scrubbable: boolean;
  svgHeight: number;
  viewBox: string;
  scale: number;
  ratio: number;
  textSize: number;
  radii: (px: number) => { rx: number; ry: number };
  geometry: ProjectionGeometry;
  m: ProjectionModel;
  when: string;
  reference: string | null;
  spread: string;
  effectiveBaseLabel?: string;
  atBreakEven: boolean;
  atTargetHit: boolean;
  beLabel: string | null;
  targetReached: boolean;
  money: (v: number) => string;
  tick: (v: number) => string;
  domRefs: MutableRefObject<ProjectionDomRefs>;
  oldEnd: RefObject<SVGEllipseElement | null>;
  dragging: MutableRefObject<boolean>;
  setActive: (index: number | null) => void;
}

export function ProjectionSvg({
  clipId, title, fr, scrubbable, svgHeight, viewBox, scale, ratio, textSize, radii,
  geometry, m, when, reference, spread, effectiveBaseLabel, atBreakEven, atTargetHit,
  beLabel, targetReached, money, tick, domRefs, oldEnd, dragging, setActive,
}: ProjectionSvgProps) {
  const cursor = m.cursor, baseCursorR = m.baseCursor, endR = geometry.end;
  const be = m.breakEven, targetHit = m.targetHit;
  const diamondR = radii(atTargetHit ? 6 : 5);

  return (
    <svg
      viewBox={viewBox}
      preserveAspectRatio="none"
      style={{ height: svgHeight }}
      aria-label={fr ? `${title} — courbe de projection` : `${title} projection curve`}
      {...(scrubbable ? {
        role: "slider", tabIndex: 0, "aria-orientation": "horizontal" as const,
        "aria-valuemin": 0, "aria-valuemax": m.last, "aria-valuenow": m.index ?? m.last,
        "aria-valuetext": `${m.index === null ? (fr ? "Fin" : "Final") : Number.isInteger(m.index) ? (fr ? `Point ${m.index + 1} sur ${m.count}, ${when}` : `Point ${m.index + 1} of ${m.count}, ${when}`) : when}: ${money(m.value)}`
          + (reference ? `, ${effectiveBaseLabel ?? "Base"}: ${reference}, Δ ${spread}` : ""),
      } : { role: "img" })}
      className={`forma-focus-glow w-full overflow-visible aria-[orientation=horizontal]:cursor-crosshair select-none rounded-[8px] outline-none ${scrubbable ? "touch-none" : ""}`}
      {...(scrubbable ? projectionScrub(m.index, m.last, dragging, setActive) : {})}
    >
      <defs>
        <clipPath id={clipId + "-walked"}><rect ref={(el) => { domRefs.current.walkedClipRect = el; }} style={GEOMETRY} x={0} y={0} width={cursor ? cursor.x : VIEW_W} height={VIEW_H} /></clipPath>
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
            <line ref={(el) => { domRefs.current.tickLines[tickIndex] = el; }} x1={PLOT_L} x2={PLOT_R} y1={gy} y2={gy} strokeWidth={1} vectorEffect="non-scaling-stroke" style={{ ...GEOMETRY, stroke: "var(--line)" }} />
            <text ref={(el) => { domRefs.current.tickTexts[tickIndex] = el; }} x={PLOT_L - 8 / scale} transform={`scale(1 ${ratio})`} y={gy / ratio + textSize / 3} textAnchor="end" fontSize={textSize} className="tabular-nums" style={{ ...GEOMETRY, fill: "var(--fg-muted)" }}>{tick(value)}</text>
          </g>
        );
      })}

      {geometry.negativeBandPath && !cursor ? <path ref={(el) => { domRefs.current.negBand = el; }} d={geometry.negativeBandPath} style={{ ...GEOMETRY, fill: "var(--prism-warm)", fillOpacity: "var(--chart-pre-op)" }} /> : null}
      {geometry.positiveBandPath && !cursor ? <path ref={(el) => { domRefs.current.posBand = el; }} style={GEOMETRY} d={geometry.positiveBandPath} fill={`url(#${clipId}-area-grad)`} /> : null}
      {geometry.areaPath ? <path ref={(el) => { domRefs.current.areaPath = el; }} style={GEOMETRY} d={geometry.areaPath}
        clipPath={`url(#${clipId}-walked)`} fill={`url(#${clipId}-area-grad)`} /> : null}
      {geometry.basePath ? <path ref={(el) => { domRefs.current.basePath = el; }} d={geometry.basePath} fill="none" strokeDasharray="4 5" strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinecap="round" style={{ ...GEOMETRY, stroke: "var(--fg-muted)" }} /> : null}
      {m.target !== null && m.targetY !== null ? <line ref={(el) => { domRefs.current.targetLine = el; }} x1={PLOT_L} x2={PLOT_R} y1={m.targetY} y2={m.targetY} strokeDasharray="2 4" strokeWidth={1.6} strokeLinecap="round" vectorEffect="non-scaling-stroke" style={{ ...GEOMETRY, stroke: targetReached ? "var(--positive)" : "var(--fg-muted)", opacity: targetReached ? 0.78 : 0.68 }} /> : null}
      {m.zeroY !== null ? <line ref={(el) => { domRefs.current.zeroLine = el; }} x1={PLOT_L} x2={PLOT_R} y1={m.zeroY} y2={m.zeroY} strokeWidth={1} style={{ ...GEOMETRY, stroke: "var(--fg-muted)", opacity: 0.5 }} /> : null}
      {geometry.primaryPath ? (
        <>
          <path ref={(el) => { domRefs.current.primaryGlowPath = el; }} d={geometry.primaryPath} clipPath={`url(#${clipId}-draw)`} fill="none" style={GEOMETRY} strokeWidth={8} strokeOpacity={0.22} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" stroke={INK} />
          <path ref={(el) => { domRefs.current.primaryPath = el; }} d={geometry.primaryPath} clipPath={`url(#${clipId}-draw)`} fill="none" style={GEOMETRY} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" stroke={INK} />
        </>
      ) : null}

      {be && beLabel ? (
        <g ref={(el) => { domRefs.current.breakEvenGroup = el; }} className="forma-be-glide" style={{ transform: `translate(${be.x}px, ${be.y}px)` }}>
          <line ref={(el) => { domRefs.current.breakEvenLine = el; }} x1={0} x2={0} y1={0} y2={PLOT_B - be.y} strokeDasharray="2 3" strokeWidth={1} style={{ ...GEOMETRY, stroke: "var(--positive)", opacity: atBreakEven ? 0.92 : 0.65 }} />
          <ellipse cx={0} cy={0} {...radii(atBreakEven ? 11 : 7.5)} fill="var(--positive)" fillOpacity={atBreakEven ? 0.28 : 0.14} style={GEOMETRY} />
          <ellipse cx={0} cy={0} {...radii(atBreakEven ? 5.4 : 4.5)} vectorEffect="non-scaling-stroke" strokeWidth={2} style={{ ...GEOMETRY, fill: "var(--positive)", stroke: "var(--surface)" }} />
        </g>
      ) : null}

      {targetHit ? (
        <g ref={(el) => { domRefs.current.targetHitGroup = el; }} data-testid="forma-target-hit" className="forma-be-glide" style={{ transform: `translate(${targetHit.x}px, ${targetHit.y}px)` }}>
          <line ref={(el) => { domRefs.current.targetHitLine = el; }} x1={0} x2={0} y1={0} y2={PLOT_B - targetHit.y} strokeDasharray="2 3" strokeWidth={1} style={{ ...GEOMETRY, stroke: "var(--positive)", opacity: atTargetHit ? 0.92 : 0.65 }} />
          <ellipse cx={0} cy={0} {...radii(atTargetHit ? 11 : 7.5)} fill="var(--positive)" fillOpacity={atTargetHit ? 0.28 : 0.14} style={GEOMETRY} />
          <polygon points={`0,${-diamondR.ry} ${diamondR.rx},0 0,${diamondR.ry} ${-diamondR.rx},0`} vectorEffect="non-scaling-stroke" strokeWidth={2} style={{ ...GEOMETRY, fill: "var(--positive)", stroke: "var(--surface)" }} />
        </g>
      ) : null}

      {cursor ? (
        <g>
          <line ref={(el) => { domRefs.current.cursorLine = el; }} x1={cursor.x} x2={cursor.x} y1={PLOT_T} y2={PLOT_B} strokeWidth={1.2} strokeDasharray="2 3" style={{ ...GEOMETRY, stroke: INK, opacity: 0.56 }} />
          {m.hasBaseline && baseCursorR ? <ellipse ref={(el) => { domRefs.current.baseCursorDot = el; }} data-chart-secondary="true" cx={baseCursorR.x} cy={baseCursorR.y} {...radii(3.8)} vectorEffect="non-scaling-stroke" strokeWidth={1.5} style={{ ...GEOMETRY, fill: "var(--fg-muted)", stroke: "var(--surface)" }} /> : null}
          <ellipse ref={(el) => { domRefs.current.cursorHalo = el; }} cx={cursor.x} cy={cursor.y} {...radii(11.5)} fill={INK} fillOpacity={0.26} style={GEOMETRY} />
          <ellipse ref={(el) => { domRefs.current.cursorDot = el; }} style={GEOMETRY} data-chart-marker="true" cx={cursor.x} cy={cursor.y} {...radii(5.2)} vectorEffect="non-scaling-stroke" strokeWidth={2.5} fill="var(--surface)" stroke={INK} />
        </g>
      ) : endR ? (
        <g>
          <ellipse ref={oldEnd} cx={endR.x} cy={endR.y} {...radii(5)} vectorEffect="non-scaling-stroke" strokeWidth={1.4} stroke="var(--fg-muted)" strokeDasharray="2 2" fill="none" opacity={0} aria-hidden="true" style={GEOMETRY} />
          <ellipse ref={(el) => { domRefs.current.endHalo = el; }} cx={endR.x} cy={endR.y} {...radii(9.5)} fill={INK} fillOpacity={0.18} style={GEOMETRY} />
          <ellipse ref={(el) => { domRefs.current.endDot = el; }} className="forma-chart-dot-arrive" style={GEOMETRY} cx={endR.x} cy={endR.y} {...radii(4.4)} vectorEffect="non-scaling-stroke" strokeWidth={2} fill={INK} stroke="var(--surface)" />
        </g>
      ) : null}
    </svg>
  );
}
