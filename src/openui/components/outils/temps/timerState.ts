/* Hydration, exact-second parsing, shared RecipeCard timer merging, dial math & DOM painting for KitchenTimer. */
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

/** Resolves exact timer seconds (1..3600) from fractional `minutes` (e.g. `1.5` -> 90s) and/or optional `seconds`. */
export function resolveTimerSeconds(minutes: number, seconds?: number): number {
  const hasMin = typeof minutes === "number" && Number.isFinite(minutes) && minutes >= 0;
  const hasSec = typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0;
  if (hasSec) {
    const minSec = hasMin ? Math.round(minutes * 60) : 0;
    const rawSec = Math.round(seconds);
    const total = minSec > 0 && Math.abs(minSec - rawSec) <= 1 ? rawSec : minSec + rawSec;
    return clamp(total, 1, 3600);
  }
  if (hasMin && minutes > 0) return clamp(Math.round(minutes * 60), 1, 3600);
  return 11 * 60;
}

export function formatTimerSeedKey(cleanTitle: string, totalSec: number, lang: TempsLang): string {
  const durPart = totalSec % 60 === 0 ? String(totalSec / 60) : `${totalSec}s`;
  return `${cleanTitle || "_"}|${durPart}|${lang}`;
}

function buildParsedTimer(label: string | undefined, totalSec: number): { label?: string; minutes: number; seconds?: number } | null {
  if (!Number.isFinite(totalSec) || totalSec < 1 || totalSec > 3600) return null;
  const rounded = Math.round(totalSec);
  const whole = rounded % 60 === 0;
  const out: { label?: string; minutes: number; seconds?: number } = whole
    ? { minutes: rounded / 60 }
    : { minutes: Math.round((rounded / 60) * 1000) / 1000, seconds: rounded };
  if (label) out.label = label.slice(0, 16);
  return out;
}

/** Parses timer paste payloads: `"15"`, `"Pâtes 12 min"`, `"1m30"`, `"Tea 1:30"`, `"90s"`, `"1.5 min"`. */
export function parseTimerPaste(text: string): { label?: string; minutes: number; seconds?: number } | null {
  const clean = text.trim();
  if (!clean) return null;
  const msRe = /^(?:([^\d:]{1,24}?)\s*[:\-–]?\s*)?(?:(\d{1,2})\s*(?:min|m)\s*(\d{1,2})\s*(?:sec|s)?|(\d{1,2})\s*:\s*([0-5]\d)|(\d{1,4})\s*(?:sec|s)|(\d{1,2}[.,]\d{1,2})\s*(?:min|m))$/i;
  const ms = msRe.exec(clean);
  if (ms) {
    const label = ms[1]?.trim() || undefined;
    if (ms[2] !== undefined && ms[3] !== undefined) return buildParsedTimer(label, Number(ms[2]) * 60 + Number(ms[3]));
    if (ms[4] !== undefined && ms[5] !== undefined) return buildParsedTimer(label, Number(ms[4]) * 60 + Number(ms[5]));
    if (ms[6] !== undefined) return buildParsedTimer(label, Number(ms[6]));
    if (ms[7] !== undefined) return buildParsedTimer(label, Number(ms[7].replace(",", ".")) * 60);
  }
  const bare = /^(\d{1,2})\s*(?:min|m)?$/i.exec(clean);
  if (bare) {
    const minutes = Number(bare[1]);
    return minutes >= 1 && minutes <= 60 ? { minutes } : null;
  }
  const labeled = /^([^\d:]{1,24}?)\s*[:\-–]?\s*(\d{1,2})\s*(?:min|m)?$/i.exec(clean);
  if (!labeled) return null;
  const label = labeled[1]?.trim();
  const minutes = Number(labeled[2]);
  if (!label || !Number.isFinite(minutes) || minutes < 1 || minutes > 60) return null;
  return { label: label.slice(0, 16), minutes };
}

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
  seconds?: number,
): TimerPersistedState {
  const rawTitle = title.trim();
  const isGeneric = /^(?:minuteur|timer|chrono|chronom[eè]tre)$/i.test(rawTitle);
  const cleanTitle = isGeneric ? "" : rawTitle;
  const totalSec = resolveTimerSeconds(minutes, seconds);
  const seedKey = formatTimerSeedKey(cleanTitle, totalSec, lang);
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
    const primary: TimerEntry = { id: "t-1", label: cleanTitle, total: totalSec, left: totalSec, startedAt: null, done: false };
    base = { seedKey, activeId: primary.id, timers: [primary], dismissedShared: [] };
  }
  return mergeSharedTimersIntoModel(base, shared) ?? base;
}

export function buildKitchenTimerInitial(
  rawState: string | undefined,
  title: string,
  minutes: number,
  lang: TempsLang,
  shared: readonly SharedTimerItem[],
  allowDefaultRestore: boolean,
  seconds?: number,
): TimerPersistedState {
  const fromField = parseToolJson<TimerPersistedState>(rawState);
  if (fromField && Array.isArray(fromField.timers) && fromField.timers.length > 0) return mergeSharedTimersIntoModel(fromField, shared) ?? fromField;
  const cleanTitle = title.trim() || (lang === "fr" ? "Pâtes" : "Pasta");
  const totalSec = resolveTimerSeconds(minutes, seconds);
  if (allowDefaultRestore && (cleanTitle === "Minuteur" || cleanTitle === "Timer") && totalSec === 600) {
    const fromDisk = loadLastToolState<TimerPersistedState>("minuteur");
    if (fromDisk && Array.isArray(fromDisk.timers) && fromDisk.timers.length > 0) return mergeSharedTimersIntoModel(fromDisk, shared) ?? fromDisk;
  }
  return buildInitialTimerState(rawState, title, minutes, lang, shared, seconds);
}

export function computeAddedTimerList(
  cur: TimerPersistedState,
  label: string,
  min: number,
  run: boolean,
  fr: boolean,
  seconds?: number,
): { entry: TimerEntry; timers: TimerEntry[] } {
  const totalSec = resolveTimerSeconds(min, seconds);
  const id = `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const entry: TimerEntry = {
    id,
    label: label.trim().slice(0, 16) || (fr ? "Minuteur" : "Timer"),
    total: totalSec,
    left: totalSec,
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
    const roundedSec = Math.ceil(rem);
    refs.dial.setAttribute("aria-valuenow", String(mins));
    refs.dial.setAttribute("aria-valuetext", act.done ? (fr ? "terminé" : "done") : roundedSec % 60 === 0 ? `${mins} min` : mmss(rem));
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
