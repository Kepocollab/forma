import { clamp, formatNumber } from "../../format";

export interface DividerDrag {
  index: number;
  pointerId: number;
  startX: number;
  startLeftPct: number;
  startRightPct: number;
  barWidth: number;
  barTotal: number;
  lastLeft: number;
  lastRight: number;
}

export function allocationStatus(sumPct: number, lang: "fr" | "en"): { label: string; settled: boolean } {
  const fr = lang === "fr";
  const gap = Math.abs(sumPct - 100);
  if (gap < 0.15) return { label: fr ? "100\u202f% alloué" : "100% allocated", settled: true };
  const amount = formatNumber(gap, Number.isInteger(gap) ? 0 : 1);
  if (fr) return { label: sumPct < 100 ? `Reste ${amount}\u202f%` : `Dépassement de ${amount}\u202f%`, settled: false };
  return { label: `${sumPct < 100 ? "Under" : "Over"} by ${amount}%`, settled: false };
}

export function pillX(posPct: number, width: number): number {
  const edgePad = Math.min(54, width / 2);
  return width > 0 ? clamp((posPct / 100) * width, edgePad, width - edgePad) : 0;
}

export function formatPillLabel(leftPct: number, rightPct: number, fr: boolean): string {
  return fr
    ? `${Math.round(leftPct)}\u202f% · ${Math.round(rightPct)}\u202f%`
    : `${Math.round(leftPct)}% · ${Math.round(rightPct)}%`;
}
