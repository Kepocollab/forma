/* Hydration, shared RecipeCard timer merging, dial math, and DOM painting for KitchenTimer. */
import { loadLastToolState, type SharedTimerItem } from "../cadre/outilBudgetStore";
import { clamp, mmss, prefersReduced } from "../cadre/outilKit";
import { angleToMin, parseToolJson, timerRemainingSec, wedgePath, type TempsLang, type TimerEntry, type TimerPersistedState } from "./tempsLogic";

export const DIAL_KEY_DELTAS: Record<string, number> = {
  ArrowUp: 1,
  ArrowRight: 1,
  ArrowDown: -1,
  ArrowLeft: -1,
  PageUp: 5,
  PageDown: -5,
};

function appendTimerCapped(list: TimerEntry[], activeId: string, entry: TimerEntry): TimerEntry[] {
  const next = list.slice();
  if (next.length >= 4) {
    const idx = next.findIndex((t) => t.id !== activeId && (t.done || t.startedAt === null));
    next.splice(idx >= 0 ? idx : next.findIndex((t) => t.id !== activeId), 1);
  }
  next.push(entry);
  return next;
}

export function mergeSharedTimersIntoModel(
  model: TimerPersistedState,
  shared: readonly SharedTimerItem[],
  startLive = typeof window !== "undefined",
): TimerPersistedState | null {
  const dismissed = new Set(model.dismissedShared ?? []);
  const existing = new Set(model.timers.map((t) => t.id));
  const incoming = shared.filter((s) => !existing.has(s.id) && !dismissed.has(s.id));
  if (incoming.length === 0) return null;
  let timers = model.timers.slice();
  for (const s of incoming) {
    const sec = clamp(Math.round(s.seconds), 1, 3600);
    timers = appendTimerCapped(timers, model.activeId, {
      id: s.id,
      label: s.label.slice(0, 16),
      total: sec,
      left: sec,
      startedAt: startLive ? Date.now() : null,
      done: false,
      shared: true,
    });
  }
  const latest = timers[timers.length - 1];
  return { ...model, activeId: latest ? latest.id : model.activeId, timers: latest ? [latest] : timers };
}

export function buildInitialTimerState(
  rawState: string | undefined,
  title: string,
  minutes: number,
  lang: TempsLang,
  shared: readonly SharedTimerItem[],
): TimerPersistedState {
  const rawTitle = title.trim();
  const isGeneric = /^(?:minuteur|timer|chrono|chronom[eè]tre)$/i.test(rawTitle);
  const cleanTitle = isGeneric ? "" : rawTitle;
  const cleanMin = clamp(Math.round(Number.isFinite(minutes) ? minutes : 11), 1, 60);
  const seedKey = `${cleanTitle || "_"}|${cleanMin}|${lang}`;
  const fromField = parseToolJson<TimerPersistedState>(rawState);
  const fromDisk = loadLastToolState<TimerPersistedState>("minuteur");
  let base: TimerPersistedState;
  if (fromField && Array.isArray(fromField.timers) && fromField.timers.length > 0) {
    const primary = fromField.timers.find((t) => t.id === fromField.activeId) ?? fromField.timers[0]!;
    base = { ...fromField, activeId: primary.id, timers: [primary] };
  } else if (fromDisk && fromDisk.seedKey === seedKey && Array.isArray(fromDisk.timers) && fromDisk.timers.length > 0) {
    const primary = fromDisk.timers.find((t) => t.id === fromDisk.activeId) ?? fromDisk.timers[0]!;
    base = { ...fromDisk, activeId: primary.id, timers: [primary] };
  } else {
    const primary: TimerEntry = { id: "t-1", label: cleanTitle, total: cleanMin * 60, left: cleanMin * 60, startedAt: null, done: false };
    base = { seedKey, activeId: primary.id, timers: [primary], dismissedShared: [] };
  }
  return mergeSharedTimersIntoModel(base, shared) ?? base;
}

export function computeAddedTimerList(
  cur: TimerPersistedState,
  label: string,
  min: number,
  run: boolean,
  fr: boolean,
): { entry: TimerEntry; timers: TimerEntry[] } {
  const cleanMin = clamp(Math.round(min), 1, 60);
  const id = `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const entry: TimerEntry = {
    id,
    label: label.trim().slice(0, 16) || (fr ? "Minuteur" : "Timer"),
    total: cleanMin * 60,
    left: cleanMin * 60,
    startedAt: run ? Date.now() : null,
    done: false,
  };
  return { entry, timers: appendTimerCapped(cur.timers.slice(), cur.activeId, entry) };
}

export function computeDialDragMin(cx: number, cy: number, clientX: number, clientY: number): number {
  return angleToMin((Math.atan2(clientX - cx, cy - clientY) * 180) / Math.PI);
}

export interface TimerDomRefs {
  dial: HTMLDivElement | null;
  hand: SVGGElement | null;
  wedge: SVGPathElement | null;
  time: HTMLDivElement | null;
  listLeft: Map<string, HTMLSpanElement | null>;
}

export function paintTimerDom(cur: TimerPersistedState, refs: TimerDomRefs, fr: boolean, nowMs: number): void {
  const act = cur.timers.find((t) => t.id === cur.activeId) ?? cur.timers[0];
  if (!act) return;
  const rem = timerRemainingSec(act, nowMs);
  if (refs.hand) refs.hand.style.transform = `rotate(${(rem * 0.1).toFixed(2)}deg)`;
  if (refs.wedge) refs.wedge.setAttribute("d", wedgePath(rem));
  if (refs.time) refs.time.textContent = act.done ? (fr ? "Prêt" : "Done") : mmss(rem);
  if (refs.dial) {
    const mins = Math.max(1, Math.ceil(rem / 60));
    refs.dial.setAttribute("aria-valuenow", String(mins));
    refs.dial.setAttribute("aria-valuetext", act.done ? (fr ? "terminé" : "done") : `${mins} min`);
  }
  cur.timers.forEach((t) => {
    if (t.id === act.id) return;
    const span = refs.listLeft.get(t.id);
    if (span) span.textContent = t.done ? (fr ? "Prêt" : "Done") : mmss(timerRemainingSec(t, nowMs));
  });
}

export function sweepTimerSignature(
  targetSec: number,
  hand: SVGGElement | null,
  wedge: SVGPathElement | null,
  onStart: () => void,
  onDone: () => void,
  fromSec = 0,
): () => void {
  if (prefersReduced() || typeof requestAnimationFrame !== "function") return () => undefined;
  const t1 = performance.now();
  const dur = fromSec === 0 ? 520 : 380;
  let raf = 0;
  let cancelled = false;
  onStart();
  const step = (nowMs: number) => {
    if (cancelled) return;
    const p = clamp((nowMs - t1) / dur, 0, 1);
    const eased = 1 - Math.pow(1 - p, 3);
    const s = fromSec + (targetSec - fromSec) * eased;
    if (hand) hand.style.transform = `rotate(${(s * 0.1).toFixed(2)}deg)`;
    if (wedge) wedge.setAttribute("d", wedgePath(s));
    if (p < 1) raf = requestAnimationFrame(step);
    else onDone();
  };
  raf = requestAnimationFrame(step);
  return () => { cancelled = true; if (raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf); };
}
