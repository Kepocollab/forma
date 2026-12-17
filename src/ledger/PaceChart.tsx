import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { clamp } from "@/openui/format";
import { money } from "./format";
import type { LedgerView } from "./model";
import { daysInMonth } from "./recurring";
import type { SafeToSpend } from "./safeTypes";

interface Props {
  view: LedgerView;
  safe: SafeToSpend;
  today: string;
  zoneRef?: RefObject<SVGRectElement | null>;
}

interface Point { d: number; v: number }

const W = 640;
const H = 280;
const PAD = { l: 48, r: 10, t: 14, b: 28 };
const NEXT_WIDTH = 58;
const DAMPING = 18;
const REST = 0.5;
const MONTH = /^([1-9]\d{3})-(0[1-9]|1[0-2])$/;

const dateFormats = new Map<string, Intl.DateTimeFormat>();

function dayLabel(month: string, day: number, lang: LedgerView["lang"]) {
  if (!MONTH.test(month)) return String(day);
  const locale = lang === "fr" ? "fr-FR" : "en-US";
  let format = dateFormats.get(locale);
  if (!format) {
    if (dateFormats.size >= 8) dateFormats.clear();
    format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
    dateFormats.set(locale, format);
  }
  return format.format(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, day)));
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function line(safe: SafeToSpend, kind: "bills" | "planned" | "budget") {
  return safe.lines.find((item) => item.kind === kind)?.cents ?? 0;
}

/** Cumulative actual points for the selected month, stopping at today when it is live. */
export function actualPoints(daily: readonly number[], endDay: number): Point[] {
  if (endDay < 0) return [];
  return Array.from({ length: endDay + 1 }, (_, day) => ({
    d: day,
    v: daily[Math.min(day, daily.length - 1)] ?? 0,
  }));
}

/**
 * Safe pace from a starting cumulative value: bills still to come are added on their day,
 * the remaining allowance is spread evenly, so the curve lands on the budget line.
 */
export function projectionPoints(input: {
  startDay: number; startValue: number; endDay: number; budget: number; planned: number;
  bills: readonly { day: number; cents: number; ignored: boolean }[];
}): Point[] {
  const { startDay, startValue, endDay, budget, planned } = input;
  if (startDay >= endDay) return [{ d: startDay, v: startValue }];
  const bills = input.bills.filter((bill) => !bill.ignored && bill.cents > 0);
  const after = bills.filter((bill) => bill.day > startDay);
  const overdue = bills.filter((bill) => bill.day <= startDay).reduce((total, bill) => total + bill.cents, 0);
  const due = after.reduce((total, bill) => total + bill.cents, 0);
  const days = endDay - startDay;
  const pace = Math.max(0, Math.floor((budget - startValue - overdue - due - planned) / days));
  const points: Point[] = [{ d: startDay, v: startValue + overdue }];
  let value = startValue + overdue;
  for (let d = startDay + 1; d <= endDay; d += 1) {
    value += pace + after.filter((bill) => bill.day === d).reduce((total, bill) => total + bill.cents, 0);
    points.push({ d, v: value });
  }
  return points;
}

function smoothPath(points: readonly Point[], x: (d: number) => number, y: (v: number) => number) {
  return points.map((point, index) => `${index ? "L" : "M"}${x(point.d).toFixed(1)} ${y(point.v).toFixed(1)}`).join(" ");
}

export function PaceChart({ view, safe, today, zoneRef }: Props) {
  const fr = view.lang === "fr";
  const gradient = useId().replace(/:/g, "");
  const days = daysInMonth(view.month) || 30;
  const todayMonth = today.slice(0, 7);
  const isCurrent = todayMonth === view.month;
  const isPast = view.month < todayMonth;
  const todayDay = isCurrent ? Number(today.slice(8, 10)) : 0;
  const lastActual = isCurrent ? todayDay : isPast ? Math.max(0, view.daily.length - 1) : -1;
  const actual = actualPoints(view.daily, lastActual);
  const budget = line(safe, "budget");
  const planned = line(safe, "planned");
  const startDay = isPast ? -1 : isCurrent ? todayDay : 0;
  const startValue = isCurrent && actual.length ? actual[actual.length - 1]!.v : 0;
  const projection = startDay >= 0 ? projectionPoints({
    startDay, startValue, endDay: days, budget, planned, bills: safe.bills,
  }) : [];

  const targetRef = useRef(projection);
  const [shown, setShown] = useState(projection);
  const shownRef = useRef(shown);
  const signature = `${view.month}|${today}|${budget}|${planned}|${view.daily.join(",")}|${safe.bills.map((bill) => `${bill.day}:${bill.cents}:${bill.ignored ? 1 : 0}`).join(",")}`;

  useEffect(() => {
    targetRef.current = projection;
    if (typeof window === "undefined" || prefersReducedMotion()) {
      shownRef.current = projection;
      setShown(projection);
      return;
    }
    let raf = 0;
    let last = 0;
    const step = (now: number) => {
      if (!last) last = now;
      const dt = clamp(now - last, 0, 50);
      last = now;
      const factor = 1 - Math.exp(-(dt / 1000) * DAMPING);
      const target = targetRef.current;
      const current = shownRef.current;
      let settled = true;
      const values = target.map((point, index) => {
        const from = current[index]?.v ?? point.v;
        const value = from + (point.v - from) * factor;
        if (Math.abs(point.v - value) > REST) settled = false;
        return value;
      });
      const next = target.map((point, index) => ({ d: point.d, v: settled ? point.v : values[index]! }));
      shownRef.current = next;
      setShown(next);
      if (!settled) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
    // `projection` is rebuilt from exactly these serialized inputs.
  }, [signature]);

  const peak = Math.max(1, budget, ...actual.map((point) => point.v), ...projection.map((point) => point.v),
    ...(view.previousDaily ?? []).slice(0, days + 1));
  const maxY = peak * 1.06;
  const hasPlans = safe.plans.length + safe.nextMonthPlans.length > 0;
  const plotW = W - PAD.l - PAD.r - (hasPlans ? NEXT_WIDTH : 0);
  const x = (day: number) => PAD.l + (clamp(day, 0, days) / days) * plotW;
  const y = (value: number) => PAD.t + (1 - clamp(value / maxY, 0, 1)) * (H - PAD.t - PAD.b);
  const base = y(0);

  const actualPath = actual.length > 1 ? smoothPath(actual, x, y) : "";
  const areaPath = actual.length > 1
    ? `${actualPath} L${x(actual[actual.length - 1]!.d).toFixed(1)} ${base.toFixed(1)} L${x(0).toFixed(1)} ${base.toFixed(1)} Z`
    : "";
  const projectionPath = shown.length > 1 ? smoothPath(shown, x, y) : "";
  const prior = (view.previousDaily ?? []).slice(0, days + 1);
  const priorSteps = prior.filter((amount, idx) => idx > 0 && amount !== prior[idx - 1]).length;
  const priorPath = prior.length > 1 && priorSteps >= 3 ? smoothPath(actualPoints(prior, prior.length - 1), x, y) : "";
  const canScrub = actual.length > 1;
  const [day, setDay] = useState<number | null>(null);
  const current = day === null ? null : clamp(day, 0, lastActual);
  const value = current === null ? 0 : actual[current]?.v ?? 0;
  const readout = current === null
    ? `${fr ? "Budget" : "Budget"} ${money(budget, view)}`
    : `${dayLabel(view.month, current, view.lang)} · ${money(value, view)}`;

  return (
    <section className="fl-pace" data-testid="pace-chart">
      <header className="fl-pace-head">
        {current !== null ? <p className="fl-pace-readout" data-testid="pace-readout">{readout}</p> : <span />}
        <span className="fl-pace-legend" aria-hidden>
          <span><i />{fr ? "Réel" : "Actual"}</span>
          <span><i className="is-proj" />{fr ? "Au rythme actuel" : "At today's pace"}</span>
          <span><i className="is-even" />{fr ? "Rythme régulier" : "Even pace"}</span>
        </span>
      </header>
      <div className="fl-pace-plot">
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden focusable="false">
          <defs>
            <linearGradient id={`pace-${gradient}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" style={{ stopColor: "var(--ink-steel)", stopOpacity: "var(--chart-win-from-op, 0.22)" }} />
              <stop offset="100%" style={{ stopColor: "var(--chart-win-to, var(--bg-canvas))", stopOpacity: "var(--chart-win-to-op, 0.02)" }} />
            </linearGradient>
          </defs>
          <rect className="fl-next-zone" data-idle={!hasPlans ? "true" : undefined} ref={zoneRef} x={x(days)} y={PAD.t}
            width={Math.max(0, W - x(days) - 2)} height={H - PAD.t - PAD.b} rx={8} />
          <line className="fl-pace-grid" x1={x(0)} x2={x(days)} y1={base} y2={base} />
          <text className="fl-pace-axis" x={PAD.l - 6} y={base + 3} textAnchor="end">{money(0, view)}</text>
          {budget > 0 && <text className="fl-pace-axis" x={PAD.l - 6} y={y(budget) + 4} textAnchor="end">{money(budget, view)}</text>}
          <text className="fl-pace-axis" x={x(0)} y={H - 8} textAnchor="start">1</text>
          {isCurrent && todayDay > 3 && todayDay < days - 3 && (
            <text className="fl-pace-axis" x={x(todayDay)} y={H - 8} textAnchor="middle">{fr ? "Auj." : "Today"}</text>
          )}
          <text className="fl-pace-axis" x={x(days)} y={H - 8} textAnchor="end">{days}</text>
          {priorPath && <path className="fl-pace-prior" d={priorPath} />}
          {budget > 0 && <line className="fl-pace-budget" x1={x(0)} x2={x(days)} y1={y(budget)} y2={y(budget)} />}
          <line className="fl-pace-even" x1={x(0)} x2={x(days)} y1={y(0)} y2={y(budget)} />
          {areaPath && <path d={areaPath} fill={`url(#pace-${gradient})`} />}
          {actualPath && <path className="fl-pace-actual" d={actualPath} />}
          {projectionPath && <path className="fl-pace-proj" d={projectionPath} />}
          {isCurrent && actual.length > 1 && (
            <>
              <line className="fl-pace-today" x1={x(todayDay)} x2={x(todayDay)} y1={PAD.t} y2={base} />
              <circle className="fl-pace-dot" cx={x(todayDay)} cy={y(actual[actual.length - 1]!.v)} r={4} />
            </>
          )}
        </svg>
        {hasPlans && <span className="fl-next-label" aria-hidden>{fr ? "Mois prochain" : "Next month"}</span>}
        {canScrub && (
          <input type="range" className="fl-pace-scrub" min={0} max={lastActual} value={current ?? lastActual}
            aria-label={fr ? "Cumul des dépenses par jour" : "Cumulative spending by day"}
            aria-valuetext={readout}
            onFocus={() => setDay(lastActual)}
            onChange={(event) => setDay(Number(event.target.value))}
            onPointerMove={(event) => {
              if (event.pointerType === "touch") return;
              const box = event.currentTarget.getBoundingClientRect();
              const fraction = clamp((event.clientX - box.left) / Math.max(1, box.width), 0, 1);
              setDay(Math.round(fraction * lastActual));
            }}
            onPointerLeave={() => setDay(null)}
            onBlur={() => setDay(null)} />
        )}
      </div>
    </section>
  );
}
