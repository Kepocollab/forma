/**
 * The linked window's answer surface, drawn over the desktop: repères pinned on the window
 * itself, one small card beside it for the repère in focus, and a bar under it to ask.
 * No chat log: the AI shows where things are instead of describing them.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type JSX, type KeyboardEvent } from "react";
import { ArrowUp, Check, Lock, Unlink, X } from "lucide-react";
import { traitActorOf } from "@/components/companion/trait/traitSendActor";
import type { LinkedWindowInfo } from "./linkTypes";
import { MarkCard } from "./RepereCard";
import { useRepereSync, type SyncRefs } from "./useRepereSync";
import { useRealRepereSync } from "./useRealRepereSync";
import { useReperes } from "./useReperes";
import "@/styles/reperes.css";

export interface ReperesOverlayProps { win: LinkedWindowInfo; lang: "fr" | "en"; leaving: boolean; onUnlink: () => void; onApplied: () => void }

export function ReperesOverlay({ win, lang, leaving, onUnlink, onApplied }: ReperesOverlayProps): JSX.Element {
  const fr = lang === "fr";
  const { state, ask, act, undo, select, clear } = useReperes(win.id, win.title, lang, onApplied);
  const [draft, setDraft] = useState("");
  const [dismissing, setDismissing] = useState(false);
  const dismissTimer = useRef<number | null>(null);
  const refs = useRef<SyncRefs>({
    layer: { current: null }, card: { current: null }, dock: { current: null }, scan: { current: null }, marks: { current: [] }, pins: { current: [] },
  }).current;
  const fresh = state.marks.filter((m) => !m.stale);
  const sel = Math.min(state.sel, Math.max(0, state.marks.length - 1));
  const realTarget = win.kind === "real" || win.id.startsWith("real-");
  useRepereSync(win.id, state.marks, sel, refs, !realTarget);
  useRealRepereSync(win.id, state.marks, sel, refs, realTarget);
  const z = win.z + 1;
  const cancelDismiss = useCallback(() => {
    if (dismissTimer.current !== null) { window.clearTimeout(dismissTimer.current); dismissTimer.current = null; }
    setDismissing(false);
  }, []);
  useEffect(() => () => { if (dismissTimer.current !== null) window.clearTimeout(dismissTimer.current); }, []);
  useEffect(() => { cancelDismiss(); }, [state.seq, win.id, cancelDismiss]);

  // The avatar looks at the repère in focus.
  useEffect(() => {
    const pin = refs.pins.current?.[sel], body = document.querySelector('[data-testid="desktop-companion-orb"] .trait-hit')?.getBoundingClientRect();
    if (!pin || !body || !fresh.length) return;
    const p = pin.getBoundingClientRect();
    const dx = (p.left + p.width / 2 - (body.left + body.width / 2)) / 260, dy = (p.top - body.top) / 260;
    traitActorOf(document.querySelector('[data-testid="desktop-companion-orb"]'))?.gaze(Math.max(-1, Math.min(1, dx)), Math.max(0.2, Math.min(1, dy)));
  }, [sel, fresh.length, refs]);

  // "Show me": the place pulses once.
  useEffect(() => {
    if (!state.pulse) return;
    const mk = refs.marks.current?.[sel];
    if (!mk) return;
    mk.classList.remove("rp-pulse");
    void mk.offsetWidth;
    mk.classList.add("rp-pulse");
  }, [state.pulse, sel, refs]);

  // Close with a soft GPU exit first, then clear the answer; reduced motion closes at once.
  const dismiss = useCallback(() => {
    if (dismissTimer.current !== null) return;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || state.marks.length === 0) { cancelDismiss(); clear(); return; }
    setDismissing(true);
    dismissTimer.current = window.setTimeout(() => {
      dismissTimer.current = null;
      clear();
      setDismissing(false);
    }, 200);
  }, [cancelDismiss, clear, state.marks.length]);
  const submit = (e: FormEvent) => { e.preventDefault(); const q = draft.trim(); if (!q) return; cancelDismiss(); setDraft(""); void ask(q); };
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as Element).closest("input")) return;
    if (e.key === "ArrowRight") { e.preventDefault(); select(sel + 1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); select(sel - 1); }
  };
  const current = state.marks[sel];
  const hasAnswer = state.status !== "idle";
  const card = hasAnswer && fresh.length > 0 && current && !current.stale
    ? <MarkCard lang={lang} mark={current} index={sel} count={fresh.length} onStep={(d) => select(sel + d)} onAct={() => act(sel)} onUndo={() => undo(sel)} onClose={dismiss} />
    : null;
  const scope = win.id === "terminal" ? (fr ? "ces logs" : "these logs") : win.id === "chrome" ? (fr ? "cette page" : "this page") : win.id === "explorer" ? (fr ? "ce dossier" : "this folder") : (fr ? "cette fenêtre" : "this window");

  return (
    <div ref={refs.layer} className="rp" data-status={state.status} data-leaving={leaving ? "" : undefined} onKeyDown={onKey}>
      {state.seq ? <span key={state.seq} ref={refs.scan} className="rp-scan" style={{ zIndex: z }} aria-hidden="true" /> : null}
      {state.marks.map((m, i) => {
        const done = m.status === "done", tone = done ? "ok" : m.form === "prive" ? "private" : m.tone;
        return (
          <span key={`m${state.seq}-${i}-${m.stale ? "s" : "f"}`} ref={(el) => { if (refs.marks.current) refs.marks.current[i] = el; }}
            className="rp-mark" data-tone={tone} data-sel={i === sel && !m.stale ? "" : undefined} data-stale={m.stale ? "" : undefined}
            data-closing={dismissing ? "true" : undefined} style={{ zIndex: z, "--i": i } as CSSProperties} aria-hidden="true" />
        );
      })}
      {state.marks.map((m, i) => {
        const done = m.status === "done", tone = done ? "ok" : m.form === "prive" ? "private" : m.tone;
        return (
          <button key={`p${state.seq}-${i}-${m.stale ? "s" : "f"}`} ref={(el) => { if (refs.pins.current) refs.pins.current[i] = el; }} type="button"
            className="rp-pin" data-tone={tone} data-stale={m.stale ? "" : undefined} data-closing={dismissing ? "true" : undefined} aria-pressed={i === sel} disabled={m.stale}
            aria-label={`${fr ? "Repère" : "Marker"} ${i + 1} : ${m.title}`} style={{ zIndex: z + 1, "--i": i } as CSSProperties} onClick={() => select(i)}>
            {done ? <Check size={12} strokeWidth={3} /> : m.form === "prive" ? <Lock size={11} strokeWidth={2.4} /> : i + 1}
          </button>
        );
      })}
      {card ? (
        <div ref={refs.card} className="rp-card" style={{ zIndex: z + 1 }} data-closing={dismissing ? "true" : undefined} data-testid="linked-chat" role="dialog" aria-label={fr ? `Forma, relié à ${win.title}` : `Forma, linked to ${win.title}`}>
          {card}
        </div>
      ) : null}
      <div ref={refs.dock} className="rp-dock" style={{ zIndex: z + 1 }}>
        {state.question ? <span className="rp-q" title={state.question} data-closing={dismissing ? "true" : undefined}>{state.question}</span> : null}
        <form onSubmit={submit}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={fr ? "Demander à Forma" : "Ask Forma"} autoComplete="off"
            placeholder={state.question ? (fr ? "Autre question…" : "Another question…") : fr ? `Demander sur ${scope}…` : `Ask about ${scope}…`} />
          <button type="submit" className="rp-send" disabled={!draft.trim() || (state.status === "thinking" && state.question !== "")} aria-label={fr ? "Envoyer" : "Send"}><ArrowUp size={16} strokeWidth={2.2} /></button>
        </form>
        {hasAnswer ? <button type="button" className="rp-ib rp-ib-close" data-testid="repere-dock-close" onClick={dismiss} aria-label={fr ? "Fermer la réponse" : "Close reply"} title={fr ? "Fermer la réponse" : "Close reply"}><X size={15} strokeWidth={2} /></button> : null}
        <button type="button" className="rp-ib lc-ib" onClick={onUnlink} aria-label={fr ? "Délier" : "Unlink"} title={fr ? "Délier (Échap)" : "Unlink (Esc)"}><Unlink size={15} strokeWidth={1.8} /></button>
      </div>
    </div>
  );
}
