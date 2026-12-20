/* Cadran SVG interactif pour SubDial : graduations, repères jour et points couplés bidirectionnellement. */
import type { JSX, RefObject } from "react";
import { dialAngle, dialPolar, type SubEntry } from "./argentLogic";
import { EASE, anim, clamp, prefersReduced } from "../cadre/outilKit";

export interface DialMarkerPos {
  readonly day: number;
  readonly pos: readonly [number, number];
}

export function playSubDialSignature(
  rotEl: SVGGElement | null,
  dotsEl: SVGGElement | null,
  targetRot: number,
  rafRef: RefObject<number>,
): void {
  if (prefersReduced()) return;
  cancelAnimationFrame(rafRef.current);
  const t1 = performance.now();
  const applyRot = (deg: number) => {
    if (!rotEl) return;
    rotEl.style.transform = `rotate(${deg.toFixed(2)}deg)`;
    rotEl.querySelectorAll<SVGTextElement>(".sb-day").forEach((t) => {
      t.style.transform = `rotate(${(-deg).toFixed(2)}deg)`;
    });
  };
  const step = (nowMs: number) => {
    const p = clamp((nowMs - t1) / 900, 0, 1);
    applyRot(targetRot * (1 - Math.pow(1 - p, 4)));
    if (p < 1) rafRef.current = requestAnimationFrame(step);
  };
  rafRef.current = requestAnimationFrame(step);
  Array.from(dotsEl?.children ?? []).forEach((c, k) => {
    anim(c, [{ transform: "scale(0)" }, { transform: "scale(1)" }], {
      duration: 260, delay: 300 + k * 50, easing: EASE.spring, fill: "backwards",
    });
  });
}

export interface SubDialSvgProps {
  readonly rotRef: RefObject<SVGGElement | null>;
  readonly dotsRef: RefObject<SVGGElement | null>;
  readonly targetRot: number;
  readonly markers: readonly DialMarkerPos[];
  readonly subs: readonly SubEntry[];
  readonly hoveredId: string | null;
  readonly readOnly: boolean;
  readonly fr: boolean;
  readonly fmt: (n: number) => string;
  readonly onHover: (id: string | null) => void;
  readonly onToggle: (id: string, idx: number) => void;
}

const DIAL_TICKS = Array.from({ length: 31 }, (_, i) => {
  const deg = dialAngle(i + 1);
  const [x1, y1] = dialPolar(deg, 77);
  const [x2, y2] = dialPolar(deg, (i + 1) % 7 === 1 ? 69 : 73);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
}).join("");

export function SubDialSvg({
  rotRef,
  dotsRef,
  targetRot,
  markers,
  subs,
  hoveredId,
  readOnly,
  fr,
  fmt,
  onHover,
  onToggle,
}: SubDialSvgProps): JSX.Element {
  return (
    <g ref={rotRef} className="sb-rot" style={{ transform: `rotate(${targetRot.toFixed(2)}deg)` }}>
      <path className="sb-ticks" d={DIAL_TICKS} data-sk="" />
      {markers.map(({ day, pos: [x, y] }) => (
        <text
          key={day}
          className="sb-day"
          x={x.toFixed(1)}
          y={y.toFixed(1)}
          style={{ transform: `rotate(${(-targetRot).toFixed(2)}deg)` }}
        >
          {day}
        </text>
      ))}
      <g ref={dotsRef} className="sb-dots" data-has-hover={hoveredId ? "true" : undefined}>
        {subs.map((s, idx) => {
          const [x, y] = dialPolar(dialAngle(s.day), 82);
          const radius = 3.5 + Math.min(5, s.price / 6);
          const active = hoveredId === s.id;
          const dim = hoveredId !== null && !active;
          const origin = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
          const label = fr
            ? `${s.name} · le ${s.day} · ${fmt(s.price)}/mois${s.on ? "" : " (coupé)"}`
            : `${s.name} · day ${s.day} · ${fmt(s.price)}/mo${s.on ? "" : " (paused)"}`;
          return (
            <g
              key={s.id}
              className="sb-dot-node"
              data-sub-id={s.id}
              data-active={active ? "true" : undefined}
              data-dim={dim ? "true" : undefined}
              data-no-drag=""
              style={{ transformOrigin: origin }}
              tabIndex={0}
              role="button"
              aria-pressed={s.on}
              aria-label={label}
              onPointerEnter={(e) => { if (e.pointerType !== "touch") onHover(s.id); }}
              onPointerLeave={(e) => { if (e.pointerType !== "touch") onHover(null); }}
              onFocus={() => onHover(s.id)}
              onBlur={() => onHover(null)}
              onClick={(e) => {
                e.stopPropagation();
                if (!readOnly) onToggle(s.id, idx);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                if (!readOnly) onToggle(s.id, idx);
              }}
            >
              <circle className="sb-dot-hit" cx={x.toFixed(1)} cy={y.toFixed(1)} r={Math.max(11, radius + 5).toFixed(1)} />
              <circle
                className="sb-dot-halo"
                cx={x.toFixed(1)}
                cy={y.toFixed(1)}
                r={(radius + 3.5).toFixed(1)}
                style={{ transformOrigin: origin }}
              />
              <circle
                className={`sb-dot${s.on ? "" : " is-off"}`}
                cx={x.toFixed(1)}
                cy={y.toFixed(1)}
                r={radius.toFixed(1)}
                style={{ transformOrigin: origin }}
              />
            </g>
          );
        })}
      </g>
    </g>
  );
}
