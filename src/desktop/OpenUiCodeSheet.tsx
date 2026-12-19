/* Live OpenUI Lang 1.0 stream & reactive $state inspector for desktop surfaces (Warm Atelier). */
import { Check, Copy, X } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import { estimateTokenSavings } from "@/engine/metrics";
import type { AvoidBox } from "./companionOrigin";
import "@/styles/openuiCodeSheet.css";

export const OPENUI_CODE_EVENT = "forma:openui-code";

export interface OpenUiCodeSheetProps {
  readonly open: boolean;
  readonly code: string;
  readonly streaming: boolean;
  readonly state: Readonly<Record<string, unknown>>;
  readonly lang: "fr" | "en";
  readonly onClose: () => void;
}

interface Token { readonly kind: "plain" | "var" | "comp" | "str" | "num"; readonly text: string }

const TOKEN_RE = /(\$[A-Za-z_][A-Za-z0-9_]*)|(\b[A-Z][A-Za-z0-9_]*(?=\s*\())|("(?:\\.|[^"\\])*")|(\b\d+(?:\.\d+)?\b)/g;

function tokenizeLine(line: string): Token[] {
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

function readVisibleWidgetRects(): AvoidBox[] {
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

/** Calm, hairline-framed sheet showing the live OpenUI Lang 1.0 stream and reactive $state updates. */
export function OpenUiCodeSheet({ open, code, streaming, state, lang, onClose }: OpenUiCodeSheetProps): JSX.Element | null {
  const fr = lang === "fr";
  const visible = open && (code.trim().length > 0 || streaming);
  const present = usePanelPresence(visible, 200);
  const [copied, setCopied] = useState(false);
  const [side, setSide] = useState<"right" | "left">("right");
  const bodyRef = useRef<HTMLPreElement | null>(null);
  const copyTimerRef = useRef(0);

  const lines = useMemo(() => {
    const trimmed = code.replace(/\r\n/g, "\n").trimEnd();
    return trimmed ? trimmed.split("\n") : [];
  }, [code]);

  const tokenSavingsPct = useMemo(() => estimateTokenSavings(code.trim()), [code]);

  const stateEntries = useMemo(() => {
    const rows: Array<{ key: string; summary: string }> = [];
    for (const [k, raw] of Object.entries(state)) {
      if (k === "$quoteReply" || k === "quoteReply" || k.startsWith("$ledger") || k.startsWith("ledger")) continue;
      const summary = summarizeStateValue(raw, fr);
      if (summary) rows.push({ key: k.includes(".") ? k : (k.startsWith("$") ? k : `$${k}`), summary });
    }
    return rows;
  }, [state, fr]);

  useEffect(() => {
    const el = bodyRef.current;
    if (el && streaming) el.scrollTop = el.scrollHeight;
  }, [code, streaming]);

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [visible, onClose]);

  useLayoutEffect(() => {
    if (!visible) return;
    const updateSide = () => {
      const next = pickCodeSheetSide(
        window.innerWidth,
        window.innerHeight,
        readVisibleWidgetRects(),
        document.documentElement.dataset.shell === "native",
      );
      setSide((prev) => (prev === next ? prev : next));
    };
    updateSide();
    window.addEventListener("resize", updateSide);
    window.addEventListener("forma:draw-handoff-done", updateSide);
    window.addEventListener("forma:hit-regions-dirty", updateSide);
    return () => {
      window.removeEventListener("resize", updateSide);
      window.removeEventListener("forma:draw-handoff-done", updateSide);
      window.removeEventListener("forma:hit-regions-dirty", updateSide);
    };
  }, [visible, code]);

  if (!present) return null;

  const handleCopy = () => {
    if (!code.trim()) return;
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1400);
    }, () => undefined);
  };

  return (
    <aside
      className="oui-sheet"
      data-testid="openui-code-sheet"
      data-side={side}
      data-native-hit=""
      data-streaming={streaming ? "true" : "false"}
      data-closing={!visible || undefined}
      inert={!visible || undefined}
      aria-label="OpenUI Lang"
    >
      <div className="oui-sheet-head">
        <div className="oui-sheet-lead">
          <span className="oui-sheet-title">OpenUI Lang</span>
          {lines.length > 0 ? (
            <span className="oui-sheet-meta" data-testid="openui-code-metrics">
              {`${lines.length} ${fr ? (lines.length > 1 ? "lignes" : "ligne") : (lines.length > 1 ? "lines" : "line")}${tokenSavingsPct > 0 ? ` · −${tokenSavingsPct}% vs JSON` : ""}`}
            </span>
          ) : null}
        </div>
        <div className="oui-sheet-actions">
          <button type="button" className="oui-sheet-btn" onClick={handleCopy} disabled={!code.trim()}
            aria-label={copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier OpenUI Lang" : "Copy OpenUI Lang")}>
            {copied ? <Check size={13} strokeWidth={2.2} aria-hidden="true" /> : <Copy size={13} strokeWidth={1.85} aria-hidden="true" />}
          </button>
          <button type="button" className="oui-sheet-btn" data-testid="openui-code-close" onClick={onClose}
            aria-label={fr ? "Fermer" : "Close"}>
            <X size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
      <pre ref={bodyRef} className="oui-sheet-code" data-testid="openui-code-lines">
        {lines.map((line, i) => (
          <div key={i} className="oui-line">
            {tokenizeLine(line).map((tok, j) => (
              tok.kind === "plain" ? <Fragment key={j}>{tok.text}</Fragment> : <span key={j} className={`oui-tok-${tok.kind}`}>{tok.text}</span>
            ))}
          </div>
        ))}
        {streaming ? <span className="oui-caret" aria-hidden="true" /> : null}
      </pre>
      {stateEntries.length > 0 ? (
        <div className="oui-sheet-state" data-testid="openui-code-state">
          {stateEntries.map((entry) => (
            <div key={entry.key} className="oui-state-row">
              <span className="oui-tok-var">{entry.key}</span>
              <span className="oui-state-val">{entry.summary}</span>
            </div>
          ))}
        </div>
      ) : null}
    </aside>
  );
}
