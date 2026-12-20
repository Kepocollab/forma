/* Drag transform helpers (0ms GPU, single commit on release) & row exit-FLIP for MorningRoutine. */
import { anim, clamp, EASE, flip, prefersReduced } from "../cadre/outilKit";
import { computeRoutineOffsets, ROUTINE_MIN_DUR, type RoutinePersistedState } from "./tempsLogic";

export interface RoutineDragSession {
  id: string;
  mode: "resize" | "move";
  x: number;
  startDur: number;
  startOffset: number;
  ppm: number;
  span: number;
  moved: boolean;
  nextDur: number;
  nextOff: number;
  pointerId: number;
  target: HTMLElement | null;
}

export function createRoutineDragSession(
  cur: RoutinePersistedState,
  id: string,
  mode: "resize" | "move",
  clientX: number,
  visualW: number,
  fallbackPpm: number,
  totalSpan: number,
  pointerId: number,
  target: HTMLElement | null,
): RoutineDragSession | null {
  const step = cur.steps.find((s) => s.id === id);
  if (!step || !step.on) return null;
  const startOffset = computeRoutineOffsets(cur.steps).get(id) ?? 0;
  return {
    id, mode, x: clientX, startDur: step.dur, startOffset,
    ppm: visualW > 0 ? visualW / totalSpan : fallbackPpm,
    span: totalSpan, moved: false, nextDur: step.dur, nextOff: startOffset, pointerId, target,
  };
}

export function applyRoutineDragDom(
  d: RoutineDragSession,
  clientX: number,
  barEl: HTMLDivElement | null,
): { dur: number; offset: number } {
  const deltaMin = (d.x - clientX) / d.ppm;
  const minEl = barEl?.querySelector<HTMLElement>(".rt-min") ?? null;
  const gripEl = barEl?.querySelector<HTMLElement>(".rt-grip") ?? null;
  const dragValEl = barEl?.querySelector<HTMLElement>(".rt-drag-val") ?? null;

  if (d.mode === "resize") {
    const maxDur = Math.min(90, Math.max(ROUTINE_MIN_DUR, Math.floor(d.span - d.startOffset)));
    const rawDur = clamp(d.startDur + deltaMin, ROUTINE_MIN_DUR, maxDur);
    d.nextDur = Math.round(rawDur);
    if (barEl) {
      const s = rawDur / Math.max(1, d.startDur);
      const inv = 1 / Math.max(0.05, s);
      barEl.dataset.dragMode = "resize";
      barEl.style.transform = `scaleX(${s.toFixed(4)})`;
      if (minEl) minEl.style.transform = `scaleX(${inv.toFixed(4)})`;
      if (gripEl) gripEl.style.transform = `scaleX(${inv.toFixed(4)})`;
      if (dragValEl) {
        dragValEl.textContent = `${d.nextDur} min`;
        dragValEl.style.transform = `scaleX(${inv.toFixed(4)})`;
      }
    }
    return { dur: d.nextDur, offset: d.startOffset };
  }

  const maxOff = Math.max(0, Math.floor(d.span - d.startDur));
  const rawOff = clamp(d.startOffset + deltaMin, 0, maxOff);
  d.nextOff = Math.round(rawOff);
  if (barEl) {
    const dxPx = -(rawOff - d.startOffset) * d.ppm;
    barEl.dataset.dragMode = "move";
    barEl.style.transform = `translate3d(${dxPx.toFixed(2)}px, 0, 0)`;
  }
  return { dur: d.startDur, offset: d.nextOff };
}

export function clearRoutineDragDom(barEl: HTMLDivElement | null): void {
  if (!barEl) return;
  barEl.style.transform = "";
  delete barEl.dataset.dragMode;
  const minEl = barEl.querySelector<HTMLElement>(".rt-min");
  const gripEl = barEl.querySelector<HTMLElement>(".rt-grip");
  const dragValEl = barEl.querySelector<HTMLElement>(".rt-drag-val");
  if (minEl) minEl.style.transform = "";
  if (gripEl) gripEl.style.transform = "";
  if (dragValEl) { dragValEl.textContent = ""; dragValEl.style.transform = ""; }
}

export function releaseRoutinePointer(d: RoutineDragSession): void {
  try { d.target?.releasePointerCapture?.(d.pointerId); } catch { /* noop */ }
}

export function exitRowThenFlip(
  getRows: () => HTMLElement[],
  rowEl: HTMLElement | null,
  mutate: () => void,
  track: (a: Animation) => void,
  untrack: (a: Animation) => void,
): void {
  if (!rowEl || prefersReduced() || typeof rowEl.animate !== "function") {
    flip(getRows, mutate);
    return;
  }
  const a = rowEl.animate(
    [{ opacity: 1, transform: "translate3d(0, 0, 0)" }, { opacity: 0, transform: "translate3d(-10px, 0, 0)" }],
    { duration: 170, easing: EASE.tactile, fill: "forwards" },
  );
  track(a);
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    untrack(a);
    flip(getRows, mutate);
  };
  a.onfinish = finish;
  a.oncancel = () => { untrack(a); };
}

export function runRoutineSignature(bars: HTMLDivElement[]): void {
  bars.reverse().forEach((b, k) =>
    anim(b, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 420, delay: k * 55, easing: EASE.settle, fill: "backwards" }),
  );
}
