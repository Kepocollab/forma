import type { ActionValue } from "../../types";

export interface TableRowEntry {
  id: string;
  cells: string[];
  badge?: string;
  onSelect?: ActionValue;
}

export type SortState = { col: number; dir: "asc" | "desc" } | null;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const NUM_RE = /^([+−-]?)([$€£¥]?)\s*((?:\d{1,3}(?:[\s\u00a0\u202f,]\d{3})+|\d+)(?:[.,]\d+)?)\s*([%€£¥$a-zA-Zµ/°]*)$/;
const NUMERIC_HEADER_RE = /ttft|tokens?\/s|tok\/s|latency|latence|ms\b|%|rate|cost|price|total|count|score|avg|p9[59]|amount|budget|prix|co[ûu]t/i;

export function parseSortNumber(raw: string): number | null {
  const clean = raw.trim();
  if (!clean || clean.length > 64) return null;
  const m = NUM_RE.exec(clean);
  if (!m) return null;
  let numPart = (m[3] ?? "").replace(/[\s\u00a0\u202f]/g, "");
  if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(numPart)) numPart = numPart.replace(/,/g, "");
  else if (numPart.includes(",") && numPart.includes(".")) numPart = numPart.replace(/\./g, "").replace(",", ".");
  else numPart = numPart.replace(",", ".");
  const value = Number(`${(m[1] ?? "").replace("−", "-")}${numPart}`);
  return Number.isFinite(value) ? value : null;
}

export function compareCells(a: string, b: string): number {
  const left = a.trim();
  const right = b.trim();
  if (!left || !right) return Number(!left) - Number(!right);
  const na = parseSortNumber(left);
  const nb = parseSortNumber(right);
  if (na !== null && nb !== null) return na - nb;
  return collator.compare(left, right);
}

export function detectNumericColumns(columns: readonly string[], entries: readonly TableRowEntry[]): boolean[] {
  return columns.map((col, idx) => {
    if (idx === 0) return false;
    const samples = entries.map((e) => (e.cells[idx] ?? "").trim()).filter((v) => v && v !== "—" && v !== "–" && v !== "-");
    if (samples.length === 0) return NUMERIC_HEADER_RE.test(col);
    const numCount = samples.filter((v) => parseSortNumber(v) !== null).length;
    return samples.length <= 2 ? numCount === samples.length : numCount / samples.length >= 0.6;
  });
}

export function columnTemplate(count: number): string {
  if (count <= 1) return "minmax(0, 1fr)";
  if (count === 2) return "minmax(120px, 1fr) minmax(92px, 1.25fr)";
  return `minmax(116px, 1.55fr) repeat(${count - 1}, minmax(86px, 1fr))`;
}

export function tableMinWidth(count: number): number | undefined {
  if (count <= 1) return undefined;
  if (count === 2) return 212;
  return 116 + (count - 1) * 86;
}
