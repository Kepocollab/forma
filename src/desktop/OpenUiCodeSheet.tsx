/* Live OpenUI Lang 1.0 stream & reactive $state inspector for desktop surfaces (Warm Atelier). */
import { Check, Copy, X } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, type JSX } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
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

function summarizeStateValue(raw: unknown, fr: boolean): string | null {
  const val = typeof raw === "object" && raw !== null && "value" in raw ? (raw as { value: unknown }).value : raw;
  if (typeof val !== "string" || !val.trim()) return null;
  if (val.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(val) as Record<string, unknown>;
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
      const keys = Object.keys(parsed).slice(0, 3);
      return keys.length ? `{ ${keys.join(", ")} }` : null;
    } catch { return null; }
  }
  return val.length > 36 ? `${val.slice(0, 35)}…` : val;
}

/** Calm, hairline-framed sheet showing the live OpenUI Lang 1.0 stream and reactive $state updates. */
export function OpenUiCodeSheet({ open, code, streaming, state, lang, onClose }: OpenUiCodeSheetProps): JSX.Element | null {
  const fr = lang === "fr";
  const visible = open && (code.trim().length > 0 || streaming);
  const present = usePanelPresence(visible, 200);
  const [copied, setCopied] = useState(false);
  const bodyRef = useRef<HTMLPreElement | null>(null);
  const copyTimerRef = useRef(0);

  const lines = useMemo(() => {
    const trimmed = code.replace(/\r\n/g, "\n").trimEnd();
    return trimmed ? trimmed.split("\n").slice(0, 28) : [];
  }, [code]);

  const stateEntries = useMemo(() => {
    const rows: Array<{ key: string; summary: string }> = [];
    for (const [k, raw] of Object.entries(state)) {
      const summary = summarizeStateValue(raw, fr);
      if (summary) rows.push({ key: k.startsWith("$") ? k : `$${k}`, summary });
    }
    return rows.slice(0, 3);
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
      data-native-hit=""
      data-streaming={streaming ? "true" : "false"}
      data-closing={!visible || undefined}
      inert={!visible || undefined}
      aria-label="OpenUI Lang"
    >
      <div className="oui-sheet-head">
        <span className="oui-sheet-title">OpenUI Lang</span>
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
