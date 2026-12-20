/* Pure tokenization, $state summarization, viewport placement, and live mutation flash tracking for OpenUiCodeSheet. */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { AvoidBox } from "./companionOrigin";

export interface Token {
  readonly kind: "plain" | "var" | "comp" | "str" | "num";
  readonly text: string;
}

export interface StateEntry {
  readonly key: string;
  readonly summary: string;
}

export type FlashPhase = "a" | "b";

const FLASH_MS = 460;
const TOKEN_RE = /(\$[A-Za-z_][A-Za-z0-9_]*)|(\b[A-Z][A-Za-z0-9_]*(?=\s*\())|("(?:\\.|[^"\\])*")|(\b\d+(?:\.\d+)?\b)/g;

export function isReducedMotion(): boolean {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function tokenizeLine(line: string): Token[] {
  const out: Token[] = [];
  let cursor = 0;
  for (const m of line.matchAll(TOKEN_RE)) {
    const idx = m.index ?? 0;
    if (idx > cursor) out.push({ kind: "plain", text: line.slice(cursor, idx) });
    if (m[1]) out.push({ kind: "var", text: m[1] });
    else if (m[2]) out.push({ kind: "comp", text: m[2] });
    else if (m[3]) out.push({ kind: "str", text: m[3] });
    else if (m[4]) out.push({ kind: "num", text: m[4] });
    cursor = idx + m[0].length;
  }
  if (cursor < line.length) out.push({ kind: "plain", text: line.slice(cursor) });
  return out.length ? out : [{ kind: "plain", text: " " }];
}

function summarizeObject(parsed: Record<string, unknown>, fr: boolean): string | null {
  if (Array.isArray(parsed.pages)) {
    const idx = typeof parsed.activeIdx === "number" ? parsed.activeIdx : 0;
    const page = (parsed.pages[idx] ?? parsed.pages[0]) as { rows?: Array<{ kind?: string; done?: boolean }> } | undefined;
    const tasks = (page?.rows ?? []).filter((r) => r.kind === "task");
    if (tasks.length > 0) {
      const done = tasks.filter((r) => r.done).length;
      return `${done}/${tasks.length} ${fr ? "cochées" : "checked"}`;
    }
  }
  if (typeof parsed.servings === "number") return `${parsed.servings} ${fr ? "pers." : "servings"}`;
  if (Array.isArray(parsed.items)) {
    const base = `${parsed.items.length} ${fr ? "art." : "items"}`;
    if (typeof parsed.tip === "number") {
      const people = Array.isArray(parsed.people) ? `${parsed.people.length}p · ` : "";
      return `${people}${base} · ${parsed.tip}%`;
    }
    return base;
  }
  if (Array.isArray(parsed.envelopes)) return `${parsed.envelopes.length} ${fr ? "env." : "envelopes"}`;
  const keys = Object.keys(parsed);
  if (keys.length === 0) return null;
  const shown = keys.slice(0, 3).join(", ");
  return keys.length > 3 ? `{ ${shown}, +${keys.length - 3} }` : `{ ${shown} }`;
}

function summarizeArray(items: readonly unknown[], fr: boolean): string | null {
  if (items.length === 0) return null;
  const labels = items.slice(0, 2).flatMap((entry) => {
    if (typeof entry === "string" && entry.trim()) return [entry.trim()];
    if (typeof entry === "number" && Number.isFinite(entry)) return [String(entry)];
    if (entry && typeof entry === "object") {
      const rec = entry as { label?: unknown; name?: unknown; title?: unknown };
      const txt = typeof rec.label === "string" ? rec.label : typeof rec.name === "string" ? rec.name : typeof rec.title === "string" ? rec.title : "";
      if (txt.trim()) return [txt.trim()];
    }
    return [];
  });
  const count = `${items.length} ${fr ? "élém." : "items"}`;
  if (labels.length === 0) return count;
  const joined = `${items.length} · ${labels.join(", ")}${items.length > labels.length ? "…" : ""}`;
  return joined.length > 38 ? `${joined.slice(0, 37)}…` : joined;
}

export function summarizeStateValue(raw: unknown, fr: boolean): string | null {
  const val = typeof raw === "object" && raw !== null && !Array.isArray(raw) && "value" in raw
    ? (raw as { value: unknown }).value
    : raw;
  if (val === null || val === undefined) return null;
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : null;
  if (typeof val === "boolean") return val ? "true" : "false";
  if (Array.isArray(val)) return summarizeArray(val, fr);
  if (typeof val === "object") return summarizeObject(val as Record<string, unknown>, fr);
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return summarizeArray(parsed, fr);
      if (parsed && typeof parsed === "object") return summarizeObject(parsed as Record<string, unknown>, fr);
    } catch { /* fall through to plain string */ }
  }
  return trimmed.length > 36 ? `${trimmed.slice(0, 35)}…` : trimmed;
}

export function collectStateEntries(state: Readonly<Record<string, unknown>>, fr: boolean): StateEntry[] {
  const rows: StateEntry[] = [];
  for (const [k, raw] of Object.entries(state)) {
    if (k === "$quoteReply" || k === "quoteReply" || k.startsWith("$ledger") || k.startsWith("ledger")) continue;
    const summary = summarizeStateValue(raw, fr);
    if (summary) rows.push({ key: k.includes(".") ? k : (k.startsWith("$") ? k : `$${k}`), summary });
  }
  return rows;
}

const WIDGET_SELECTOR = ".outil-frame .obj, .nb-board-box, .rich-draw-card";

function boxOverlapArea(a: AvoidBox, b: AvoidBox): number {
  const ow = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const oh = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return ow > 0 && oh > 0 ? ow * oh : 0;
}

/** Picks the less-occluded bottom corner for the OpenUI Lang inspector sheet. */
export function pickCodeSheetSide(
  vw: number,
  vh: number,
  widgetRects: readonly AvoidBox[],
  isNative = false,
): "right" | "left" {
  if (vw < 640) return "right";
  const sheetW = Math.min(416, vw - 40);
  const sheetH = Math.min(320, vh * 0.46);
  const bottomY = vh - (isNative ? 78 : 66);
  const topY = bottomY - sheetH;
  const rightBox: AvoidBox = { left: vw - 20 - sheetW, top: topY, right: vw - 20, bottom: bottomY };
  const leftMargin = isNative ? 20 : 112;
  const leftBox: AvoidBox = { left: leftMargin, top: topY, right: leftMargin + sheetW, bottom: bottomY };
  let rightOverlap = 0;
  let leftOverlap = 0;
  for (const rect of widgetRects) {
    rightOverlap += boxOverlapArea(rightBox, rect);
    leftOverlap += boxOverlapArea(leftBox, rect);
  }
  return rightOverlap > 0 && leftOverlap < rightOverlap ? "left" : "right";
}

export function readVisibleWidgetRects(): AvoidBox[] {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return [];
  const gcs = typeof getComputedStyle === "function" ? getComputedStyle : null;
  const out: AvoidBox[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(WIDGET_SELECTOR)) {
    if (gcs) {
      const st = gcs(el);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) continue;
    }
    const r = el.getBoundingClientRect();
    if (r.width > 2 && r.height > 2) out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  }
  return out;
}

/** Tracks live code line & $state value mutations and pulses a 450ms warm amber highlight. */
export function useLiveRowFlashes(
  visible: boolean,
  lines: readonly string[],
  stateEntries: readonly StateEntry[],
) {
  const [lineFlashes, setLineFlashes] = useState<ReadonlyMap<number, FlashPhase>>(() => new Map());
  const [stateFlashes, setStateFlashes] = useState<ReadonlyMap<string, FlashPhase>>(() => new Map());
  const prevLinesRef = useRef<readonly string[] | null>(null);
  const prevStateRef = useRef<Map<string, string> | null>(null);
  const timersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => () => {
    for (const timer of timersRef.current.values()) window.clearTimeout(timer);
    timersRef.current.clear();
  }, []);

  useEffect(() => {
    if (!visible) {
      prevLinesRef.current = null;
      prevStateRef.current = null;
      for (const timer of timersRef.current.values()) window.clearTimeout(timer);
      timersRef.current.clear();
      setLineFlashes((prev) => (prev.size > 0 ? new Map() : prev));
      setStateFlashes((prev) => (prev.size > 0 ? new Map() : prev));
      return;
    }

    const prevLines = prevLinesRef.current;
    prevLinesRef.current = lines;
    const prevState = prevStateRef.current;
    prevStateRef.current = new Map(stateEntries.map((entry) => [entry.key, entry.summary]));
    if (isReducedMotion()) return;

    const schedule = <K extends string | number>(
      keys: readonly K[],
      prefix: string,
      setter: Dispatch<SetStateAction<ReadonlyMap<K, FlashPhase>>>,
    ) => {
      if (keys.length === 0) return;
      setter((prev) => {
        const next = new Map(prev);
        for (const k of keys) next.set(k, prev.get(k) === "a" ? "b" : "a");
        return next;
      });
      for (const k of keys) {
        const tk = `${prefix}:${String(k)}`;
        window.clearTimeout(timersRef.current.get(tk));
        timersRef.current.set(tk, window.setTimeout(() => {
          timersRef.current.delete(tk);
          setter((prev) => {
            if (!prev.has(k)) return prev;
            const next = new Map(prev);
            next.delete(k);
            return next;
          });
        }, FLASH_MS));
      }
    };

    if (prevLines !== null) {
      const changed: number[] = [];
      for (let i = 0; i < lines.length; i += 1) if (prevLines[i] !== lines[i]) changed.push(i);
      schedule(changed, "l", setLineFlashes);
    }
    if (prevState !== null) {
      const changed = stateEntries.filter((e) => prevState.get(e.key) !== e.summary).map((e) => e.key);
      schedule(changed, "s", setStateFlashes);
    }
  }, [visible, lines, stateEntries]);

  return { lineFlashes, stateFlashes };
}
