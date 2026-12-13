import type { CSSProperties } from "react";

/** Parsed shape of a formatted numeric string such as "$182,481", "21.8 mo" or "+$12.7k". */
export interface ParsedFormattedNumber { prefix: string; suffix: string; value: number; decimals: number; grouped: boolean }
export interface AnimatedValueProps { text: string; className?: string; style?: CSSProperties }
/** Parse the first numeric token, preserving surrounding prefix/suffix verbatim.
 *  A sign sitting before the currency symbol ("-$12,400", "Total: -$5") is
 *  folded into `value` and stripped from `prefix`, so the flight formatter can
 *  re-emit it in exactly one place — before the symbol — instead of producing
 *  "$-12,400" or doubling it. An explicit "+" before the symbol stays in the
 *  prefix ("+$12.7k" keeps its plus at rest and during positive flights). */
export function parseFormattedNumber(text: string): ParsedFormattedNumber | null {
  const match = /[+\-−]?\d[\d,]*(?:\.\d+)?/.exec(text);
  if (!match) return null;
  const token = match[0];
  const tokenSigned = token[0] === "+" || token[0] === "-" || token[0] === "−";
  let prefix = text.slice(0, match.index);
  let value = Number(token.replace(/[+\-−,]/g, ""));
  if (!Number.isFinite(value)) return null;
  if (tokenSigned) {
    if (token[0] === "-" || token[0] === "−") value = -value;
  } else {
    const trailing = /([+\-−])(\s*[$€£¥])?\s*$/.exec(prefix);
    const before = trailing ? prefix[trailing.index - 1] : undefined;
    if (trailing && (before === undefined || !/[0-9]/.test(before))) {
      if (trailing[1] === "-" || trailing[1] === "−") value = -value;
      if (trailing[1] === "-" || trailing[1] === "−") {
        prefix = `${prefix.slice(0, trailing.index)}${trailing[2] ?? ""}`;
      }
    }
  }
  const body = tokenSigned ? token.slice(1) : token;
  const dot = body.indexOf(".");
  return { prefix, suffix: text.slice(match.index + token.length), value, decimals: dot >= 0 ? body.length - dot - 1 : 0, grouped: body.includes(",") };
}

/** Format `value` through a parsed shape: exact decimals, grouping preserved or applied >= 1000.
 *  The minus sign is emitted immediately before a trailing currency symbol in
 *  the prefix ("-$12,400", never "$-12,400"), or at the end of the prefix when
 *  there is no symbol; an explicit "+" before the symbol is dropped while the
 *  value is negative so it can never render "+-$". */
export function formatFormattedNumber(parsed: ParsedFormattedNumber, value: number): string {
  const places = Math.max(0, Math.min(6, Math.trunc(parsed.decimals)));
  const safe = Number.isFinite(value) ? value : 0;
  const [intPart = "0", fracPart] = Math.abs(safe).toFixed(places).split(".");
  const grouped = parsed.grouped || Math.abs(safe) >= 1000 ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : intPart;
  let head = parsed.prefix;
  if (safe < 0) {
    head = head.replace(/\+(?=\s*[$€£¥]?\s*$)/, "");
    const currency = /([$€£¥])(\s*)$/.exec(head);
    head = currency ? `${head.slice(0, currency.index)}-${currency[1]}${currency[2]}` : `${head}-`;
  }
  return `${head}${grouped}${fracPart === undefined ? "" : `.${fracPart}`}${parsed.suffix}`;
}

export const parseAnimatedNumber = parseFormattedNumber;
export const formatAnimatedNumber = formatFormattedNumber;
export const parseAnimatedValue = parseFormattedNumber;
export const formatAnimatedValue = formatFormattedNumber;

/**
 * Display the complete reported fact exactly, even inside a new streamed block
 * or a chart update. Animate the mark, never an inferred numeric value.
 */
export function AnimatedValue({ text, className, style }: AnimatedValueProps) {
  return <span className={className} style={{ fontVariantNumeric: "tabular-nums", ...style }}>{text}</span>;
}
