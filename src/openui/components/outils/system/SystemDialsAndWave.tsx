/* Watchmaker 210° RAM/CPU/GPU dials + 120 Hz pointer-capture oscilloscope wave for SystemMonitor. */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import type { SystemMetric } from "@/engine/systemOutilsIntent";
import { buildSmoothAreaPath, sampleCurvePoint } from "../monid/monidShared";
import { clamp, prefersReduced } from "../cadre/outilKit";
import { DIAL_ARC, DIAL_CIRC, DIAL_R } from "./systemMonitorHelpers";

export function formatRamRatio(usedGb: number, totalGb: number, fr: boolean): string {
  const raw = usedGb >= 10 ? usedGb.toFixed(1) : usedGb.toFixed(2);
  const used = fr ? raw.replace(".", ",") : raw;
  return `${used} / ${Math.round(totalGb)} ${fr ? "Go" : "GB"}`;
}

const WAVE_W = 468, WAVE_H = 74, PAD_X = 6, PAD_Y = 8;

interface Props {
  readonly loading?: boolean;
  readonly metric: SystemMetric;
  readonly onSelectMetric: (next: SystemMetric) => void;
  readonly ramPct: number;
  readonly cpuPct: number;
  readonly gpuPct: number;
  readonly usedGb: number;
  readonly totalGb: number;
  readonly cpuCores: number;
  readonly isWindows: boolean;
  readonly activeWave: readonly number[];
  readonly fr: boolean;
}

export function SystemDialsAndWave({
  loading = false, metric, onSelectMetric, ramPct, cpuPct, gpuPct, usedGb, totalGb, cpuCores, isWindows, activeWave, fr,
}: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const dialRoving = useRovingHighlight(".sys-dial");
  const [scrub, setScrub] = useState<{ pct: number; secAgo: number } | null>(null);
  const scrubRef = useRef<{ pct: number; secAgo: number } | null>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const hairRef = useRef<SVGLineElement | null>(null);
  const nodeRef = useRef<SVGCircleElement | null>(null);

  // 120 Hz damped SVG arc attributes (0 React re-renders per frame; stops at 0 rAF when settled)
  const arcRefs = useRef<Record<SystemMetric, SVGCircleElement | null>>({ ram: null, cpu: null, gpu: null });
  const initDialsRef = useRef<Record<SystemMetric, number>>({
    ram: loading ? 0 : ramPct, cpu: loading ? 0 : cpuPct, gpu: loading ? 0 : gpuPct,
  });
  const curRef = useRef<Record<SystemMetric, number>>({ ...initDialsRef.current });
  const tgtRef = useRef<Record<SystemMetric, number>>({ ...initDialsRef.current });
  const rafRef = useRef(0);

  const paintDials = useCallback((pcts: Record<SystemMetric, number>) => {
    curRef.current = pcts;
    (["ram", "cpu", "gpu"] as const).forEach((k) => {
      const offset = DIAL_ARC * (1 - clamp(pcts[k], 0, 100) / 100);
      arcRefs.current[k]?.setAttribute("stroke-dashoffset", offset.toFixed(1));
    });
  }, []);

  useEffect(() => {
    const nextTgt: Record<SystemMetric, number> = loading
      ? { ram: 0, cpu: 0, gpu: 0 }
      : { ram: ramPct, cpu: cpuPct, gpu: gpuPct };
    tgtRef.current = nextTgt;
    if (prefersReduced() || typeof requestAnimationFrame !== "function") {
      paintDials({ ...nextTgt });
      return;
    }
    if (rafRef.current) return;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const k = 1 - Math.exp(-dt * 12);
      const cur = curRef.current, tgt = tgtRef.current;
      const next: Record<SystemMetric, number> = {
        ram: cur.ram + (tgt.ram - cur.ram) * k,
        cpu: cur.cpu + (tgt.cpu - cur.cpu) * k,
        gpu: cur.gpu + (tgt.gpu - cur.gpu) * k,
      };
      const diff = Math.max(Math.abs(tgt.ram - next.ram), Math.abs(tgt.cpu - next.cpu), Math.abs(tgt.gpu - next.gpu));
      if (diff < 0.08) {
        paintDials({ ...tgt });
        rafRef.current = 0;
        return;
      }
      paintDials(next);
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }, [loading, ramPct, cpuPct, gpuPct, paintDials]);

  useEffect(() => () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); }, []);

  const stopScrub = useCallback(() => {
    rectRef.current = null;
    if (scrubRef.current !== null) {
      scrubRef.current = null;
      setScrub(null);
    }
  }, []);
  useEffect(() => {
    window.addEventListener("blur", stopScrub);
    return () => window.removeEventListener("blur", stopScrub);
  }, [stopScrub]);

  const scrubAt = useCallback((clientX: number) => {
    if (loading || activeWave.length === 0) return;
    const r = rectRef.current;
    if (!r || r.width <= 0) return;
    const ratio = clamp((clientX - r.left) / r.width, 0, 1);
    const pt = sampleCurvePoint(activeWave, ratio, WAVE_W, WAVE_H, PAD_X, PAD_Y);
    const x = (PAD_X + ratio * (WAVE_W - PAD_X * 2)).toFixed(1);
    hairRef.current?.setAttribute("x1", x); hairRef.current?.setAttribute("x2", x);
    nodeRef.current?.setAttribute("cx", pt.x.toFixed(1)); nodeRef.current?.setAttribute("cy", pt.y.toFixed(1));
    const pct = Math.round(pt.value);
    const secAgo = Math.round((1 - ratio) * 60);
    const prev = scrubRef.current;
    if (!prev || prev.pct !== pct || prev.secAgo !== secAgo) {
      const next = { pct, secAgo };
      scrubRef.current = next;
      setScrub(next);
    }
  }, [loading, activeWave]);

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (loading || activeWave.length === 0 || !e.isPrimary) return;
    if (typeof e.currentTarget.setPointerCapture === "function") e.currentTarget.setPointerCapture(e.pointerId);
    rectRef.current = e.currentTarget.getBoundingClientRect();
    scrubAt(e.clientX);
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (loading || activeWave.length === 0) return;
    if (!rectRef.current && e.pointerType === "mouse") rectRef.current = e.currentTarget.getBoundingClientRect();
    if (rectRef.current) scrubAt(e.clientX);
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (typeof e.currentTarget.hasPointerCapture === "function" && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (e.pointerType !== "mouse") stopScrub();
  };

  const wavePath = useMemo(() => (activeWave.length > 0 ? buildSmoothAreaPath(activeWave, WAVE_W, WAVE_H, PAD_X, PAD_Y) : null), [activeWave]);
  const activePct = metric === "ram" ? ramPct : metric === "cpu" ? cpuPct : gpuPct;

  const dials: ReadonlyArray<{ key: SystemMetric; label: string; targetPct: number; sub: string; tone: string }> = [
    { key: "ram", label: "RAM", targetPct: Math.round(ramPct), sub: formatRamRatio(usedGb, totalGb, fr), tone: "verm" },
    { key: "cpu", label: "CPU", targetPct: Math.round(cpuPct), sub: `${cpuCores} ${fr ? "cœurs" : "cores"}`, tone: "amber" },
    { key: "gpu", label: "GPU", targetPct: Math.round(gpuPct), sub: isWindows ? "DirectX" : "Metal", tone: "steel" },
  ];

  return (
    <>
      <div className="sys-dials forma-roving-host" data-sk="1" role="tablist" aria-label={fr ? "Métriques" : "Metrics"}
        ref={dialRoving.containerRef} onPointerMove={dialRoving.onPointerMove} onPointerLeave={dialRoving.onPointerLeave}
        onFocusCapture={dialRoving.onFocusCapture} onBlurCapture={dialRoving.onBlurCapture}
        onKeyDown={(e) => {
          const order: readonly SystemMetric[] = ["ram", "cpu", "gpu"];
          const cur = order.indexOf(metric);
          const next = e.key === "ArrowRight" ? order[(cur + 1) % 3] : e.key === "ArrowLeft" ? order[(cur + 2) % 3] : e.key === "Home" ? order[0] : e.key === "End" ? order[2] : null;
          if (next) { e.preventDefault(); stopScrub(); onSelectMetric(next); }
        }}>
        <RovingPill style={dialRoving.pillStyle} />
        {dials.map((d) => {
          const initOffset = DIAL_ARC * (1 - clamp(initDialsRef.current[d.key], 0, 100) / 100);
          const active = metric === d.key;
          return (
            <button key={d.key} type="button" role="tab" aria-selected={active} className="sys-dial"
              data-tone={d.tone} data-active={active ? "true" : undefined} data-no-drag=""
              onClick={() => { stopScrub(); onSelectMetric(d.key); }}>
              <div className="sys-dial-ring">
                <svg viewBox="0 0 60 60" width="54" height="54" aria-hidden="true">
                  <circle className="sys-dial-track" cx="30" cy="30" r={DIAL_R}
                    strokeDasharray={`${DIAL_ARC.toFixed(1)} ${DIAL_CIRC.toFixed(1)}`} transform="rotate(165 30 30)" />
                  <circle ref={(el) => { arcRefs.current[d.key] = el; }} className="sys-dial-arc" cx="30" cy="30" r={DIAL_R}
                    strokeDasharray={`${DIAL_ARC.toFixed(1)} ${DIAL_CIRC.toFixed(1)}`}
                    strokeDashoffset={initOffset.toFixed(1)} transform="rotate(165 30 30)" />
                </svg>
                <span className="sys-dial-val">{loading ? "—" : <LiquidValue text={`${d.targetPct}%`} active={!scrub} />}</span>
              </div>
              <div className="sys-dial-copy">
                <span className="sys-dial-label">{d.label}</span>
                {loading
                  ? <span className="sys-skel-sub forma-shimmer" aria-hidden="true" />
                  : <span className="sys-dial-sub"><LiquidValue text={d.sub} active={!scrub} /></span>}
              </div>
            </button>
          );
        })}
      </div>

      <div className="sys-wave-box" data-sk="1" data-no-drag="" data-scrub={scrub ? "true" : "false"}
        data-loading={loading ? "true" : undefined}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
        onPointerCancel={stopScrub} onPointerLeave={stopScrub}>
        <div className="sys-wave-meta">
          <span className="sys-wave-label">{metric.toUpperCase()} · {fr ? "60 s" : "60s"}</span>
          <span className="sys-wave-readout">
            {loading ? "—" : <LiquidValue text={scrub ? `${scrub.pct}% · -${scrub.secAgo} s` : `${activePct}%`} active={!scrub} />}
          </span>
        </div>
        {loading || !wavePath ? (
          <div className="sys-wave-skel forma-shimmer" aria-hidden="true" />
        ) : (
          <svg className="sys-wave-svg" viewBox={`0 0 ${WAVE_W} ${WAVE_H}`} preserveAspectRatio="none" role="img" aria-label={`${metric.toUpperCase()} ${activePct}%`}>
            <defs>
              <linearGradient id={`sys-w-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" style={{ stopColor: "var(--sys-accent)" }} stopOpacity="0.24" />
                <stop offset="100%" style={{ stopColor: "var(--sys-accent)" }} stopOpacity="0" />
              </linearGradient>
            </defs>
            <line x1={PAD_X} x2={WAVE_W - PAD_X} y1={WAVE_H - 2} y2={WAVE_H - 2} stroke="var(--line)" strokeWidth="1" />
            <path className="sys-wave-area" d={wavePath.area} style={{ fill: `url(#sys-w-${uid})` }} />
            <path className="sys-wave-line" d={wavePath.line} />
            <g className="sys-wave-scrub" aria-hidden="true" style={{ opacity: scrub ? 1 : 0 }}>
              <line ref={hairRef} className="sys-wave-hair" x1={PAD_X} x2={PAD_X} y1={4} y2={WAVE_H - 2} />
              <circle ref={nodeRef} className="sys-wave-dot" cx={PAD_X} cy={WAVE_H / 2} r="3.6" />
            </g>
          </svg>
        )}
      </div>
    </>
  );
}
