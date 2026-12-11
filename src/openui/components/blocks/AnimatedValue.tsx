import { useEffect, useRef, useState, type CSSProperties } from "react";

/** Parsed shape of a formatted numeric string such as "$182,481", "21.8 mo" or "+$12.7k". */
export interface ParsedFormattedNumber { prefix: string; suffix: string; value: number; decimals: number; grouped: boolean }
export interface AnimatedValueProps { text: string; className?: string; style?: CSSProperties }
const DURATION_MS = 220;
const FAST_UPDATE_MS = 40;
interface Flight { from: ParsedFormattedNumber; to: ParsedFormattedNumber; finalText: string; current: number }

/** Parse the first numeric token, preserving surrounding prefix/suffix verbatim. */
export function parseFormattedNumber(text: string): ParsedFormattedNumber | null {
  const match = /[+-]?\d[\d,]*(?:\.\d+)?/.exec(text);
  if (!match) return null;
  const token = match[0];
  const value = Number(token.replace(/,/g, ""));
  if (!Number.isFinite(value)) return null;
  const dot = token.indexOf(".");
  return { prefix: text.slice(0, match.index), suffix: text.slice(match.index + token.length), value, decimals: dot >= 0 ? token.length - dot - 1 : 0, grouped: token.includes(",") };
}

/** Format `value` through a parsed shape: exact decimals, grouping preserved or applied >= 1000. */
export function formatFormattedNumber(parsed: ParsedFormattedNumber, value: number): string {
  const places = Math.max(0, Math.min(6, Math.trunc(parsed.decimals)));
  const safe = Number.isFinite(value) ? value : 0;
  const [intPart = "0", fracPart] = Math.abs(safe).toFixed(places).split(".");
  const grouped = parsed.grouped || Math.abs(safe) >= 1000 ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : intPart;
  return `${parsed.prefix}${safe < 0 ? "-" : ""}${grouped}${fracPart === undefined ? "" : `.${fracPart}`}${parsed.suffix}`;
}

export const parseAnimatedNumber = parseFormattedNumber;
export const formatAnimatedNumber = formatFormattedNumber;
export const parseAnimatedValue = parseFormattedNumber;
export const formatAnimatedValue = formatFormattedNumber;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
}

/**
 * Discrete numeric text gliding 220ms ease-out cubic on value change. At rest it renders the
 * `text` prop directly (zero extra state), so fast drags (<40ms apart) cost only the parent
 * render; only discrete changes open a short rAF flight that stops at rest (0% idle CPU).
 */
export function AnimatedValue({ text, className, style }: AnimatedValueProps) {
  const [flight, setFlight] = useState<Flight | null>(null);
  const flightRef = useRef<Flight | null>(null);
  const displayRef = useRef(text);
  const mountedRef = useRef(false);
  const lastChangeRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const cancelFlight = (): void => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    flightRef.current = null;
  };
  useEffect(() => () => cancelFlight(), []);
  useEffect(() => {
    if (!mountedRef.current) { mountedRef.current = true; return; }
    const now = nowMs();
    const gap = lastChangeRef.current === null ? Number.POSITIVE_INFINITY : now - lastChangeRef.current;
    lastChangeRef.current = now;
    const target = parseFormattedNumber(text);
    const from = parseFormattedNumber(displayRef.current);
    if (!target || !from || prefersReducedMotion() || gap < FAST_UPDATE_MS
      || Math.abs(target.value - from.value) < 0.01 || typeof requestAnimationFrame !== "function") {
      const wasFlying = flightRef.current !== null;
      cancelFlight();
      displayRef.current = text;
      if (wasFlying) setFlight(null);
      return;
    }
    cancelFlight();
    const next: Flight = { from, to: target, finalText: text, current: from.value };
    flightRef.current = next;
    setFlight(next);
    let startTs: number | null = null;
    const tick = (ts: number): void => {
      rafRef.current = null;
      if (flightRef.current !== next) return;
      if (startTs === null) startTs = ts;
      const progress = Math.min(1, (ts - startTs) / DURATION_MS);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = next.from.value + (next.to.value - next.from.value) * eased;
      if (progress >= 1 || Math.abs(next.to.value - current) < 0.01) {
        flightRef.current = null;
        displayRef.current = next.finalText;
        setFlight(null);
        return;
      }
      next.current = current;
      displayRef.current = formatFormattedNumber(next.to, current);
      setFlight({ ...next });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  const display = flight !== null ? formatFormattedNumber(flight.to, flight.current) : text;
  return (
    <span className={className} style={{ fontVariantNumeric: "tabular-nums", ...style }}>
      {display}
    </span>
  );
}
