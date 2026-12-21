/**
 * Clean 1x2 visual diptych for everyday Double Tracé comparisons (Train vs Bus, A vs B).
 * Features a 120 Hz rAF exponentially-damped SVG balance beam (`0%` rAF at rest),
 * tactile `FormaRange` priority slider, winning column wash, and live insight banner.
 */
import "@/styles/traitCanvas.css";
import "@/styles/traitCanvasActions.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, RotateCcw } from "lucide-react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { FormaRange } from "../interactive/FormaRange";
import { clampNum, cleanText, prefersReducedMotion, readElementProps, useCanvasCopy, useIsomorphicLayoutEffect } from "./canvasKit";
import { createInkSceneAnimator } from "./inkDrawEngine";

const WINNERS = ["left", "right", "tie"] as const;
type Winner = (typeof WINNERS)[number];

interface RawRow {
  readonly id?: unknown;
  readonly label?: unknown;
  readonly leftVal?: unknown;
  readonly rightVal?: unknown;
  readonly winner?: unknown;
  readonly note?: unknown;
}

interface CleanRow {
  readonly id: string;
  readonly label: string;
  readonly leftVal: string;
  readonly rightVal: string;
  readonly winner: Winner;
  readonly note?: string;
}

const isWinner = (v: unknown): v is Winner => typeof v === "string" && (WINNERS as readonly string[]).includes(v);
const clipBeamLabel = (s: string, max = 12): string => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

export const AxisRow = defineComponent({
  name: "AxisRow",
  description:
    'One comparison axis inside AxisCompare: id, axis label (e.g. "Prix" or "Durée"), leftVal, rightVal, optional winner ("left"|"right"|"tie"), optional short note.',
  props: z.object({
    id: z.string(),
    label: z.string(),
    leftVal: z.union([z.string(), z.number()]),
    rightVal: z.union([z.string(), z.number()]),
    winner: z.enum(WINNERS).nullable().optional(),
    note: z.string().nullable().optional(),
  }),
  component: () => null,
});

export const AxisCompare = defineComponent({
  name: "AxisCompare",
  description:
    "Clean 1x2 everyday comparison diptych with animated balance beam and priority slider (title, leftLabel, rightLabel, $focus string, rows: AxisRow[], optional verdict).",
  props: z.object({
    title: z.string(),
    leftLabel: z.string(),
    rightLabel: z.string(),
    focus: reactive(z.string()),
    rows: z.array(AxisRow.ref),
    verdict: z.string().nullable().optional(),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const fr = host?.lang === "fr";
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const focusField = useStateField("focus", props.focus);
    const { copiedKey, copy } = useCanvasCopy();

    const title = cleanText(props.title, 72) || (fr ? "Comparatif 1 × 2" : "1 × 2 Compare");
    const leftLabel = cleanText(props.leftLabel, 36) || "A";
    const rightLabel = cleanText(props.rightLabel, 36) || "B";
    const verdict = cleanText(props.verdict, 200);

    const rows = useMemo<CleanRow[]>(() => {
      const raw = readElementProps<RawRow>(props.rows, "AxisRow");
      const seen = new Map<string, number>();
      return raw.slice(0, 6).flatMap((r, i) => {
        const label = cleanText(r.label, 34);
        const leftVal = typeof r.leftVal === "number" && Number.isFinite(r.leftVal) ? String(r.leftVal) : cleanText(r.leftVal, 48);
        const rightVal = typeof r.rightVal === "number" && Number.isFinite(r.rightVal) ? String(r.rightVal) : cleanText(r.rightVal, 48);
        if (!label && !leftVal && !rightVal) return [];
        const base = cleanText(r.id, 32) || `ax${i}`, dup = seen.get(base) ?? 0;
        seen.set(base, dup + 1);
        const id = dup === 0 ? base : `${base}-${dup}`;
        const winner: Winner = isWinner(r.winner) ? r.winner : "tie";
        const note = cleanText(r.note, 140) || undefined;
        return [{ id, label: label || `#${i + 1}`, leftVal, rightVal, winner, ...(note ? { note } : {}) }];
      });
    }, [props.rows]);

    const parsedFocus = typeof focusField.value === "string" && /^\d+$/.test(focusField.value)
      ? clampNum(Number(focusField.value), 0, 100)
      : 50;
    const [priority, setPriority] = useState(parsedFocus);
    useEffect(() => {
      if (typeof focusField.value === "string" && /^\d+$/.test(focusField.value)) {
        setPriority(clampNum(Number(focusField.value), 0, 100));
      }
    }, [focusField.value]);

    // Pick two opposing-winner axes for the slider; omit the slider completely when one side wins all rows (no dead control).
    const firstAxisIdx = rows.findIndex((r) => r.winner === "left" || r.winner === "right");
    const firstWin = firstAxisIdx >= 0 ? rows[firstAxisIdx]!.winner : "tie";
    const secondAxisIdx = firstAxisIdx >= 0
      ? rows.findIndex((r, i) => i !== firstAxisIdx && r.winner !== "tie" && r.winner !== firstWin)
      : -1;
    const showSlider = firstAxisIdx >= 0 && secondAxisIdx >= 0;

    // Score left vs right across rows; slider trades off the two opposing axes smoothly.
    const { leftScore, rightScore, targetDeg } = useMemo(() => {
      if (rows.length === 0) return { leftScore: 0, rightScore: 0, targetDeg: 0 };
      const wFirst = 0.2 + ((100 - priority) / 100) * 1.6;
      const wSecond = 0.2 + (priority / 100) * 1.6;
      let ls = 0, rs = 0;
      rows.forEach((r, i) => {
        const w = !showSlider ? 1 : i === firstAxisIdx ? wFirst : i === secondAxisIdx ? wSecond : 0.65;
        if (r.winner === "left") ls += w;
        else if (r.winner === "right") rs += w;
      });
      const diff = ls - rs;
      const norm = clampNum(diff / Math.max(0.5, ls + rs), -1, 1);
      // Negative angle dips left pan down (left wins); positive dips right pan down (right wins).
      return { leftScore: ls, rightScore: rs, targetDeg: -norm * 9.5 };
    }, [rows, priority, showSlider, firstAxisIdx, secondAxisIdx]);

    // Smooth rAF exponential damping for balance beam + live stroke-by-stroke draw on mount/Replay (`0%` rAF at rest).
    const svgRef = useRef<SVGSVGElement | null>(null);
    const animRef = useRef<ReturnType<typeof createInkSceneAnimator> | null>(null);
    if (!animRef.current) animRef.current = createInkSceneAnimator();
    const beamRef = useRef<SVGGElement | null>(null);
    const curDegRef = useRef(targetDeg);
    useIsomorphicLayoutEffect(() => {
      animRef.current?.sync(svgRef.current, false);
      if (beamRef.current) beamRef.current.style.transform = `rotate(${curDegRef.current.toFixed(2)}deg)`;
    }, []);
    useEffect(() => () => { animRef.current?.cancel(); }, []);

    useEffect(() => {
      const beam = beamRef.current;
      if (!beam) return;
      if (prefersReducedMotion() || Math.abs(targetDeg - curDegRef.current) <= 0.04) {
        curDegRef.current = targetDeg;
        beam.style.transform = `rotate(${targetDeg.toFixed(2)}deg)`;
        return;
      }
      let raf = 0;
      let last = 0;
      const step = (now: number) => {
        raf = 0;
        const dt = last ? Math.min(0.05, Math.max(0.004, (now - last) / 1000)) : 0.016;
        last = now;
        const alpha = 1 - Math.exp(-dt * 18);
        curDegRef.current += (targetDeg - curDegRef.current) * alpha;
        if (Math.abs(targetDeg - curDegRef.current) <= 0.04) {
          curDegRef.current = targetDeg;
          beam.style.transform = `rotate(${curDegRef.current.toFixed(2)}deg)`;
          return;
        }
        beam.style.transform = `rotate(${curDegRef.current.toFixed(2)}deg)`;
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      return () => { if (raf) cancelAnimationFrame(raf); };
    }, [targetDeg]);

    const leftWins = leftScore > rightScore + 0.05;
    const rightWins = rightScore > leftScore + 0.05;
    const firstAxis = (showSlider ? rows[firstAxisIdx]?.label : rows[0]?.label) ?? (fr ? "Critère 1" : "Axis 1");
    const secondAxis = (showSlider ? rows[secondAxisIdx]?.label : rows[1]?.label) ?? (fr ? "Critère 2" : "Axis 2");
    const liveInsight = leftWins
      ? `${leftLabel} ${fr ? "prend l’avantage" : "leads"}`
      : rightWins
        ? `${rightLabel} ${fr ? "prend l’avantage" : "leads"}`
        : (fr ? "Équilibre entre les deux options" : "Even balance between both options");

    const onSliderChange = (next: number) => {
      const rounded = Math.round(clampNum(next, 0, 100));
      setPriority(rounded);
      focusField.setValue(String(rounded));
    };

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        data-testid="trait-axis-compare"
        data-canvas-ink="amber"
        data-ink="amber"
        aria-label={title}
        className={`tc-plate ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="tc-sketch-well py-2.5">
          <svg ref={svgRef} viewBox="0 0 380 104" style={{ aspectRatio: "380 / 104" }} role="img" aria-label={title}>
            <g transform="translate(190 42)">
              <g data-ink-nib-host="true">
                <path className="tc-ink-stroke" data-ink-draw="true" data-ink-key="stand" d="M 0 50 L 0 -2 M -24 50 L 24 50" />
                <circle className="tc-ink-nib" cx="0" cy="0" r="3.4" />
              </g>
              <g ref={beamRef} data-ink-nib-host="true" style={{ transformOrigin: "0 0" }}>
                <path className="tc-ink-accent" data-ink-draw="true" data-ink-key="beam" d="M -114 0 L 114 0" />
                <circle cx="0" cy="0" r="4.5" fill="var(--ink-amber)" />
                <path className="tc-ink-stroke" data-ink-draw="true" data-ink-key="pan-l" d="M -94 0 L -108 28 L -80 28 Z" />
                <path className="tc-ink-stroke" data-ink-draw="true" data-ink-key="pan-r" d="M 94 0 L 80 28 L 108 28 Z" />
                <text className="tc-ink-label" x="-94" y="-13" textAnchor="middle">1 · {clipBeamLabel(leftLabel, 12)}</text>
                <text className="tc-ink-label" x="94" y="-13" textAnchor="middle">2 · {clipBeamLabel(rightLabel, 12)}</text>
                <circle className="tc-ink-nib" cx="0" cy="0" r="3.4" />
              </g>
            </g>
          </svg>
          <div className="tc-sketch-bar">
            <button type="button" onClick={() => animRef.current?.sync(svgRef.current, true)} className="tc-pill-btn forma-press" aria-label={fr ? "Rejouer le tracé" : "Replay balance"}>
              <RotateCcw size={11} strokeWidth={2.2} aria-hidden="true" />
              <span>{fr ? "Rejouer" : "Replay"}</span>
            </button>
          </div>
        </div>

        <div className="tc-diptych-cols">
          <div className="tc-diptych-col" data-win={leftWins ? "true" : undefined}>
            <span className="tc-diptych-idx">1 · {leftLabel}</span>
            {rows.map((r) => (
              <div key={r.id} className="flex items-baseline justify-between gap-2 border-t border-[color:var(--line)] pt-1.5 text-[13px] first-of-type:border-0 first-of-type:pt-0">
                <span className="text-[var(--fg-muted)]">{r.label}</span>
                <strong className={r.winner === "left" ? "tc-diptych-val tc-diptych-win" : "tc-diptych-val"}>{r.leftVal}</strong>
              </div>
            ))}
          </div>
          <div className="tc-diptych-col" data-win={rightWins ? "true" : undefined}>
            <span className="tc-diptych-idx">2 · {rightLabel}</span>
            {rows.map((r) => (
              <div key={r.id} className="flex items-baseline justify-between gap-2 border-t border-[color:var(--line)] pt-1.5 text-[13px] first-of-type:border-0 first-of-type:pt-0">
                <span className="text-[var(--fg-muted)]">{r.label}</span>
                <strong className={r.winner === "right" ? "tc-diptych-val tc-diptych-win" : "tc-diptych-val"}>{r.rightVal}</strong>
              </div>
            ))}
          </div>
        </div>

        {showSlider ? (
          <div className="tc-diptych-bar">
            <span className="max-w-[34%] shrink-0 truncate" title={firstAxis}>{firstAxis}</span>
            <div className="min-w-0 flex-1">
              <FormaRange min={0} max={100} step={1} value={priority} defaultValue={50} ariaLabel={`${firstAxis} / ${secondAxis}`} onChange={onSliderChange} />
            </div>
            <span className="max-w-[34%] shrink-0 truncate text-right" title={secondAxis}>{secondAxis}</span>
          </div>
        ) : null}

        <div className="tc-verdict">
          <div className="tc-verdict-txt">
            <strong key={leftWins ? "L" : rightWins ? "R" : "T"} className="forma-blur-swap inline-block" style={{ color: "var(--tc-ink-text)" }}>{liveInsight}</strong>
            {verdict ? ` — ${verdict}` : ""}
          </div>
          <button
            type="button"
            data-testid="axis-compare-copy"
            data-copied={copiedKey === "verdict" ? "true" : undefined}
            onClick={() => copy(verdict ? `${liveInsight} — ${verdict}` : liveInsight, "verdict")}
            className="tc-icon-copy-btn forma-press"
            aria-label={copiedKey === "verdict" ? (fr ? "Copié" : "Copied") : (fr ? "Copier le verdict" : "Copy verdict")}
            title={copiedKey === "verdict" ? (fr ? "Copié" : "Copied") : (fr ? "Copier le verdict" : "Copy verdict")}
          >
            <span className="forma-copy-icon" aria-hidden="true">
              <Copy size={12} strokeWidth={2} className="forma-copy-glyph" />
              <Check size={12} strokeWidth={2.3} className="forma-check-glyph" />
            </span>
          </button>
        </div>
      </section>
    );
  },
});
