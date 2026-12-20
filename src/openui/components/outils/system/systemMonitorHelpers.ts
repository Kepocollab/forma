/* Pure helpers for SystemMonitor: formatting, sorting, oscilloscope ring buffer, and GPU FLIP row reorder. */
import type { SystemMetric } from "@/engine/systemOutilsIntent";
import type { SystemProcess } from "@/engine/systemBridgeClient";
import { parseJsonObject } from "../monid/monidShared";
import { EASE, prefersReduced } from "../cadre/outilKit";

export const isMetric = (v: unknown): v is SystemMetric => v === "ram" || v === "cpu" || v === "gpu";
export const readStringIds = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string" && s.length > 0) : [];

export function resolveInitialSystemMetric(fieldValue: unknown, propMetric: SystemMetric | undefined, lastState: unknown): SystemMetric {
  const fromField = parseJsonObject(fieldValue);
  if (isMetric(fromField?.metric)) return fromField.metric;
  if (isMetric(propMetric)) return propMetric;
  const fromLast = parseJsonObject(lastState);
  return isMetric(fromLast?.metric) ? fromLast.metric : "ram";
}

export function filterPendingIds(ids: readonly string[], pending: ReadonlySet<string>): string[] {
  return ids.filter((id) => pending.has(id));
}

export function prunePendingMap(prev: Record<string, boolean>, pending: ReadonlySet<string>): Record<string, boolean> {
  const keys = Object.keys(prev);
  if (keys.length === 0) return prev;
  const next: Record<string, boolean> = {};
  for (const id of keys) if (pending.has(id)) next[id] = true;
  return Object.keys(next).length === keys.length ? prev : next;
}

export function localizeProcessHint(p: SystemProcess, fr: boolean): string {
  if (p.protected) return p.pids.length > 1 ? (fr ? `${p.pids.length} processus` : `${p.pids.length} processes`) : "";
  if (p.pids.length > 1) return fr ? `${p.pids.length} processus` : `${p.pids.length} processes`;
  return p.hint.replace("processus", fr ? "processus" : "processes").replace("Système", fr ? "Système" : "System");
}

export const DIAL_R = 23;
export const DIAL_CIRC = 2 * Math.PI * DIAL_R;
export const DIAL_ARC = DIAL_CIRC * (210 / 360);

export function formatGb(gb: number, fr: boolean): string {
  const txt = gb >= 10 ? gb.toFixed(1) : gb.toFixed(2);
  return fr ? `${txt.replace(".", ",")} Go` : `${txt} GB`;
}

export function formatMetricVal(p: SystemProcess, metric: SystemMetric, fr: boolean): string {
  if (metric === "ram") return formatGb(p.ramGb, fr);
  const v = metric === "cpu" ? p.cpuPct : p.gpuPct;
  const txt = v >= 10 ? String(Math.round(v)) : v.toFixed(1);
  return fr ? `${txt.replace(".", ",")}\u202f%` : `${txt}%`;
}

export function metricScore(p: SystemProcess, metric: SystemMetric): number {
  if (metric === "ram") return p.ramGb;
  return metric === "cpu" ? p.cpuPct : p.gpuPct;
}

export function sortProcesses(list: readonly SystemProcess[], metric: SystemMetric): SystemProcess[] {
  return [...list].sort((a, b) => {
    const diff = metricScore(b, metric) - metricScore(a, metric);
    if (Math.abs(diff) > 0.001) return diff;
    return b.ramGb - a.ramGb;
  });
}

export function seedWaveHistory(basePct: number, len = 28): number[] {
  const clamped = Math.max(4, Math.min(98, basePct));
  const out: number[] = [];
  for (let i = 0; i < len; i++) {
    const t = i / Math.max(1, len - 1);
    const wave = Math.sin(i * 0.58) * 3.8 + Math.cos(i * 0.31) * 2.2;
    const drift = (t - 0.5) * 4;
    out.push(Math.max(2, Math.min(99, Math.round((clamped + wave + drift) * 10) / 10)));
  }
  out[len - 1] = clamped;
  return out;
}

export function pushWaveSample(history: readonly number[], nextPct: number): number[] {
  const val = Math.max(2, Math.min(99, Math.round(nextPct * 10) / 10));
  return [...history.slice(1), val];
}

export function pressureLabel(pct: number, fr: boolean): { text: string; tone: "high" | "mid" | "calm" } {
  if (pct >= 75) return { text: fr ? "Charge élevée" : "High pressure", tone: "high" };
  if (pct >= 50) return { text: fr ? "Modérée" : "Moderate", tone: "mid" };
  return { text: fr ? "Fluide" : "Calm", tone: "calm" };
}

/** Captures current vertical row positions before a sort/mutation for zero-jank GPU FLIP animation. */
export function captureRowTops(container: HTMLElement | null): Map<string, number> {
  const map = new Map<string, number>();
  if (!container) return map;
  for (const el of Array.from(container.querySelectorAll<HTMLElement>("[data-proc-id]"))) {
    const id = el.dataset.procId;
    if (id) map.set(id, el.getBoundingClientRect().top);
  }
  return map;
}

/** Plays GPU-only `translate3d` FLIP transitions on reordered process rows. */
export function playRowFlip(container: HTMLElement | null, prevTops: ReadonlyMap<string, number>): void {
  if (!container || prevTops.size === 0 || prefersReduced()) return;
  for (const el of Array.from(container.querySelectorAll<HTMLElement>("[data-proc-id]"))) {
    const id = el.dataset.procId;
    if (!id || el.dataset.burning === "true") continue;
    const oldTop = prevTops.get(id);
    if (oldTop === undefined) continue;
    const dy = oldTop - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 1 || typeof el.animate !== "function") continue;
    el.animate(
      [{ transform: `translate3d(0, ${dy.toFixed(1)}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
      { duration: 280, easing: EASE.morph },
    );
  }
}
