import type { PromptCurrency } from "./promptNumbers";
import { currencyRelabelRequest, unitKey } from "./measurementUnits";
const CURRENCY_SYMBOLS: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", CAD: "CA$", JPY: "¥", CHF: "CHF" };

export interface NumberUpdate {
  name: string;
  value: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

export function groupDigits(value: number): string {
  return Math.round(Math.abs(value))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function setNumberState(code: string, name: string, value: number): string {
  const rx = new RegExp(`^(\\$${name}\\s*=\\s*)[^\\n]+$`, "m");
  if (!rx.test(code)) return code;
  return code.replace(rx, `$1${formatNumber(value)}`);
}

export function setStringState(code: string, name: string, value: string): string {
  const rx = new RegExp(`^(\\$${name}\\s*=\\s*)[^\\n]+$`, "m");
  if (!rx.test(code)) return code;
  return code.replace(rx, `$1${JSON.stringify(value)}`);
}

export function setHeaderTitle(code: string, title: string): string {
  const rx = /(SurfaceHeader\(\s*)"(?:[^"\\]|\\.)*"/;
  return code.replace(rx, (_match: string, prefix: string) => `${prefix}${JSON.stringify(title)}`);
}

export function setHeaderBadge(code: string, badge: string): string {
  const rx = /(SurfaceHeader\(\s*"(?:[^"\\]|\\.)*"\s*,\s*)"(?:[^"\\]|\\.)*"/;
  return code.replace(rx, (_match: string, prefix: string) => `${prefix}${JSON.stringify(badge)}`);
}

function splitTopLevel(source: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote = false;
  let escape = false;
  let depth = 0;
  for (const char of source) {
    if (escape) {
      current += char;
      escape = false;
      continue;
    }
    if (char === "\\") {
      current += char;
      escape = true;
      continue;
    }
    if (char === '"') {
      quote = !quote;
      current += char;
      continue;
    }
    if (!quote) {
      if (char === "(" || char === "[") depth += 1;
      else if (char === ")" || char === "]") depth -= 1;
      else if (char === "," && depth === 0) {
        parts.push(current.trim());
        current = "";
        continue;
      }
    }
    current += char;
  }
  if (current.trim().length > 0) parts.push(current.trim());
  return parts;
}

function widenSliderLine(line: string, value: number): string {
  const open = line.indexOf("SliderControl(");
  const end = line.lastIndexOf(")");
  if (open < 0 || end <= open) return line;
  const start = open + "SliderControl(".length;
  const args = splitTopLevel(line.slice(start, end));
  if (args.length < 6) return line;
  const max = Number.parseFloat(args[4] ?? "");
  const step = Number.parseFloat(args[5] ?? "");
  if (!Number.isFinite(max) || value <= max) return line;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 100;
  args[4] = String(Math.ceil(value / safeStep) * safeStep);
  return `${line.slice(0, start)}${args.join(", ")}${line.slice(end)}`;
}

function widenSliderMax(code: string, name: string, value: number): string {
  const lines = code.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === undefined || !line.includes(`SliderControl("${name}"`)) continue;
    const next = widenSliderLine(line, value);
    if (next !== line) {
      lines[index] = next;
      return lines.join("\n");
    }
  }
  return code;
}

/** Rewrites each `$name = value` and widens its slider max when needed. */
export function applyNumbers(code: string, updates: NumberUpdate[]): string {
  let next = code;
  for (const update of updates) {
    next = setNumberState(next, update.name, update.value);
    next = widenSliderMax(next, update.name, update.value);
  }
  return next;
}

function addCurrencySymbol(code: string, symbol: string, formatter = "FormatCurrency"): string {
  const marker = "@" + formatter + "(";
  let result = code;
  let index = result.indexOf(marker);
  while (index >= 0) {
    const start = index + marker.length;
    let depth = 1;
    let quote = false;
    let escape = false;
    let commas = 0;
    let end = -1;
    for (let cursor = start; cursor < result.length; cursor += 1) {
      const char = result[cursor] ?? "";
      if (escape) {
        escape = false;
        continue;
      }
      if (char === "\\") {
        escape = true;
        continue;
      }
      if (char === '"') {
        quote = !quote;
        continue;
      }
      if (quote) continue;
      if (char === "(") depth += 1;
      else if (char === ")") {
        depth -= 1;
        if (depth === 0) {
          end = cursor;
          break;
        }
      } else if (char === "," && depth === 1) commas += 1;
    }
    if (end < 0) break;
    if (commas === 0) {
      const insertion = ", " + JSON.stringify(symbol);
      result = `${result.slice(0, end)}${insertion}${result.slice(end)}`;
      index = result.indexOf(marker, end + insertion.length);
    } else {
      index = result.indexOf(marker, end + 1);
    }
  }
  return result;
}

/** Adapts `"$"` props, prose amounts and bare FormatCurrency calls to € or £. */
export function adaptCurrency(code: string, symbol: PromptCurrency): string {
  if (symbol === "$") return code;
  let next = code.replace(/"\$"/g, `"${symbol}"`);
  next = next.replace(/\$(\d)/g, (_match: string, digit: string) => `${symbol}${digit}`);
  return addCurrencySymbol(next, symbol);
}


const CURRENCY_CLARIFY = "Keep the current amounts: supply an exchange rate for a conversion, or say to relabel the amounts without converting.";
export function needsCurrencyClarification(instruction: string): boolean {
  return /^(?:please\s+|stp\s+)?(?:switch|convert|change|passe|convertis|convertir|changez)\b/iu.test(instruction.trim()) &&
    /[€£¥]|\$(?![\w])|\b(?:eur|usd|gbp|jpy|cad|chf|euros?|dollars?|pounds? sterling|yens?)\b/iu.test(instruction) &&
    !/\d/.test(instruction);
}

export function currencyRefine(code: string, instruction: string): string | null {
  const requested = currencyRelabelRequest(instruction);
  if (!requested) return null;
  const symbol = CURRENCY_SYMBOLS[requested];
  if (symbol === undefined) return null;
  const replaced = code.replace(/"(?:€|£|¥|\$|CA\$|CHF|EUR|USD|GBP|CAD|JPY)"|[€£¥](?=\d)|\$(?=\d)/g,
    (raw) => raw.startsWith('"') ? JSON.stringify(symbol) : symbol);
  return addCurrencySymbol(addCurrencySymbol(replaced, symbol), symbol, "FormatCents");
}
export { CURRENCY_CLARIFY };
export function currencyDisplaySymbol(unit: string) { return CURRENCY_SYMBOLS[unitKey(unit)]; }
