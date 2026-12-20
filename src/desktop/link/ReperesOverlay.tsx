/**
 * The linked window's answer surface, drawn over the desktop: repères pinned on the window
 * itself, one small card beside it for the repère in focus, and a bar under it to ask.
 * No chat log: the AI shows where things are instead of describing them.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type JSX, type KeyboardEvent } from "react";
import { ArrowUp, Check, Lock, Unlink, X } from "lucide-react";
import { usePanelPresence } from "@/components/studio/Popup";
import { traitActorOf } from "@/components/companion/trait/traitSendActor";
import { LiquidTime } from "@/openui/components/outils/temps/LiquidTime";
import type { LinkedWindowInfo } from "./linkTypes";
import { MarkCard } from "./RepereCard";
import { useRepereSync, type SyncRefs } from "./useRepereSync";
import { useRealRepereSync } from "./useRealRepereSync";
import { useReperes, type LiveMark } from "./useReperes";
import "@/styles/reperes.css";

const MENU_MODAL_SEL = ".sf-modal-backdrop, .fc-modal, .outil-ctx-menu, .ns-pop:not([data-closing='true']), .fs-popup:not([data-closing='true']), .outil-dp:not([data-closing='true']), .wd-menu, .fc-attach-menu-list:not([data-closing='true']), .av-size:not([data-closing='true'])";
const ACTIVE_DRAW_SEL = "[data-drawing='true'], .sk-layer, .sk-recover, .tm-layer:not([data-closing='true']), .outil-frame[data-draw-state='pending'], .outil-frame[data-draw-state='drawing']";
const RICH_STATUS_SEL = ".oui-sheet:not([data-closing='true']), .outil-status-card:not([data-closing='true']), .wd-sp-surface:not([data-closing='true']), .rich-draw-card:not([data-closing='true'])";
const hasOpenNotebook = () => {
  const wrap = document.querySelector<HTMLElement>("[data-testid='openui-notebook-board'] .nb-board-wrap:not(.is-closing)");
  return Boolean(wrap && !wrap.closest("[data-closing='true']"));
};
const SR_ONLY: CSSProperties = { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" };
const notifyHits = () => window.dispatchEvent(new CustomEvent("forma:hit-regions-dirty"));

export interface ReperesOverlayProps { win: LinkedWindowInfo; lang: "fr" | "en"; leaving: boolean; onUnlink: () => void; onApplied: () => void }

export function ReperesOverlay({ win, lang, leaving, onUnlink, onApplied }: ReperesOverlayProps): JSX.Element {
  const fr = lang === "fr";
  const [draft, setDraft] = useState("");
  const [dockOpen, setDockOpen] = useState(true);
  const dockPresent = usePanelPresence(dockOpen, 210);
  const [dismissing, setDismissing] = useState(false);
  const dismissTimer = useRef<number | null>(null);
  const focusTimer = useRef<number | null>(null);
  const pulseAnimRef = useRef<Animation | null>(null);
  const prevDockOpen = useRef(true);
  const dockOpenRef = useRef(dockOpen);
  dockOpenRef.current = dockOpen;
  const lastPulse = useRef(0);
  const cancelDismiss = useCallback(() => {
    if (dismissTimer.current !== null) { window.clearTimeout(dismissTimer.current); dismissTimer.current = null; }
    setDismissing(false);
  }, []);
  const runDismiss = useCallback((commit: () => void, hasMarks: boolean) => {
    if (dismissTimer.current !== null) return;
    pulseAnimRef.current?.cancel();
    pulseAnimRef.current = null;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !hasMarks) { cancelDismiss(); commit(); return; }
    setDismissing(true);
    dismissTimer.current = window.setTimeout(() => {
      dismissTimer.current = null;
      commit();
      setDismissing(false);
    }, 230);
  }, [cancelDismiss]);
  const onNavClear = useCallback((commit: () => void) => runDismiss(commit, true), [runDismiss]);
  const { state, ask, act, undo, select, clear, onRelBoundsResize } = useReperes(win.id, win.title, lang, onApplied, onNavClear);
  const refs = useRef<SyncRefs>({
    layer: { current: null }, card: { current: null }, dock: { current: null }, scan: { current: null }, marks: { current: [] }, pins: { current: [] },
  }).current;
  const fresh = state.marks.filter((m) => !m.stale);
  const sel = Math.min(state.sel, Math.max(0, state.marks.length - 1));
  const realTarget = win.kind === "real" || win.id.startsWith("real-");
  const z = win.z + 1;
  const current = state.marks[sel];
  const hasAnswer = state.status !== "idle";
  const cardOpen = hasAnswer && fresh.length > 0 && Boolean(current && !current.stale);
  const cardVisible = cardOpen && !dismissing;
  const cardPresent = usePanelPresence(cardVisible, 230);
  const cardClosing = !cardVisible;
  const qOpen = Boolean(state.question) && !dismissing;
  const qPresent = usePanelPresence(qOpen, 190);
  const lastQRef = useRef(state.question); if (state.question) lastQRef.current = state.question;
  const shownQ = state.question || lastQRef.current;
  const scanOpen = Boolean(state.seq) && !dismissing;
  const scanPresent = usePanelPresence(scanOpen, 190);
  const lastScanRef = useRef(state.seq); if (state.seq) lastScanRef.current = state.seq;
  const shownScan = state.seq || lastScanRef.current;
  const syncKey = (dockPresent ? 1 : 0) | (cardPresent ? 2 : 0);
  useRepereSync(win.id, state.marks, sel, refs, !realTarget, syncKey);
  useRealRepereSync(win.id, state.marks, sel, refs, realTarget, onRelBoundsResize, syncKey);
  const lastCardRef = useRef<{ mark: LiveMark; index: number; count: number; streaming: boolean } | null>(null);
  if (cardOpen && current) {
    lastCardRef.current = { mark: current, index: sel, count: fresh.length, streaming: state.status === "thinking" };
  }
  const activeCard = cardOpen && current
    ? { mark: current, index: sel, count: fresh.length, streaming: state.status === "thinking" }
    : lastCardRef.current;

  // Truncate element ref arrays whenever mark count shrinks so detached nodes never linger.
  if (refs.marks.current && refs.marks.current.length > state.marks.length) refs.marks.current.length = state.marks.length;
  if (refs.pins.current && refs.pins.current.length > state.marks.length) refs.pins.current.length = state.marks.length;

  useEffect(() => () => {
    if (dismissTimer.current !== null) window.clearTimeout(dismissTimer.current);
    pulseAnimRef.current?.cancel();
    pulseAnimRef.current = null;
  }, []);
  useEffect(() => { cancelDismiss(); }, [state.seq, win.id, cancelDismiss]);
  useEffect(() => { setDockOpen(true); }, [win.id]);
  useEffect(() => {
    if (leaving || !dockOpenRef.current) return undefined;
    const timer = window.setTimeout(() => {
      if (!dockOpenRef.current) return;
      const active = document.activeElement;
      const busy = active instanceof Element && Boolean(active.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='textbox']"));
      if (busy || document.querySelector(MENU_MODAL_SEL)) return;
      refs.dock.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [win.id, leaving, refs]);
  useEffect(() => {
    const onToggle = () => setDockOpen((prev) => !prev);
    window.addEventListener("forma:toggle-link-dock", onToggle);
    return () => window.removeEventListener("forma:toggle-link-dock", onToggle);
  }, []);

  // Pure post-render dock transition: focus on reopen and wake hit regions / sync without mount resize churn.
  useEffect(() => {
    const reopened = dockOpen && !prevDockOpen.current;
    prevDockOpen.current = dockOpen;
    notifyHits();
    if (focusTimer.current !== null) { window.clearTimeout(focusTimer.current); focusTimer.current = null; }
    if (!reopened) return undefined;
    const raf = requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    focusTimer.current = window.setTimeout(() => {
      focusTimer.current = null;
      refs.dock.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    }, 40);
    return () => {
      cancelAnimationFrame(raf);
      if (focusTimer.current !== null) { window.clearTimeout(focusTimer.current); focusTimer.current = null; }
    };
  }, [dockOpen, refs]);

  useEffect(() => { if (!cardPresent) lastCardRef.current = null; }, [cardPresent]);
  useEffect(() => { if (!qPresent && !state.question) lastQRef.current = ""; }, [qPresent, state.question]);
  useEffect(() => { if (!scanPresent && !state.seq) lastScanRef.current = 0; }, [scanPresent, state.seq]);
  useEffect(() => { notifyHits(); }, [dockPresent, cardPresent, dismissing, leaving, cardOpen, state.status, fresh.length]);

  // The avatar looks at the active positioned pin; releases gaze cleanly when closed or on whole-window marks.
  useEffect(() => {
    const slot = document.querySelector('[data-testid="desktop-companion-orb"]');
    const a = traitActorOf(slot);
    if (!a) return;
    if (!fresh.length || dismissing || !current || current.stale || current.anchor === "win") { a.gaze(null); return; }
    const pin = refs.pins.current?.[sel];
    const body = (slot?.querySelector(".trait-body") ?? slot?.querySelector(".trait-hit"))?.getBoundingClientRect();
    if (!pin || !body || pin.style.visibility === "hidden" || !pin.style.translate) { a.gaze(null); return; }
    const p = pin.getBoundingClientRect();
    const dx = (p.left + p.width / 2 - (body.left + body.width / 2)) / 260, dy = (p.top - body.top) / 260;
    a.gaze(Math.max(-1, Math.min(1, dx)), Math.max(0.2, Math.min(1, dy)));
  }, [sel, fresh.length, dismissing, current, refs]);

  // "Show me": pulse ONCE per `go` click via WAAPI (no forced reflow, never replay on pin/arrow switches).
  useEffect(() => {
    if (!state.pulse) { lastPulse.current = 0; return; }
    if (state.pulse <= lastPulse.current) return;
    lastPulse.current = state.pulse;
    const mk = refs.marks.current?.[sel];
    if (!mk || mk.style.visibility === "hidden" || typeof mk.animate !== "function") return;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    pulseAnimRef.current?.cancel();
    const kind = mk.dataset.kind;
    const px = kind === "line" ? 1.03 : kind === "zone" ? 2.2 : 1.05;
    const py = kind === "line" ? 1.24 : kind === "zone" ? 1.06 : 1.08;
    mk.classList.add("rp-pulse");
    let anim: Animation;
    try {
      anim = mk.animate(
        [{ transform: "scale(1)", opacity: 0.72 }, { transform: `scale(${px}, ${py})`, opacity: 0 }],
        { duration: 720, easing: "cubic-bezier(.22, 1, .36, 1)", pseudoElement: "::after" },
      );
    } catch {
      anim = mk.animate(
        [{ transform: "scale(1)" }, { transform: "scale(1.03)", offset: 0.3 }, { transform: "scale(1)" }],
        { duration: 480, easing: "cubic-bezier(.22, 1, .36, 1)" },
      );
    }
    pulseAnimRef.current = anim;
    const done = () => { if (pulseAnimRef.current === anim) { pulseAnimRef.current = null; mk.classList.remove("rp-pulse"); } };
    anim.finished.then(done, done);
  }, [state.pulse, sel, refs]);

  // Close with a soft GPU exit first (+30ms buffer), then clear the answer; reduced motion closes at once.
  const dismiss = useCallback(() => runDismiss(clear, state.marks.length > 0), [runDismiss, clear, state.marks.length]);

  // Decision #3 Escape ladder: IME -> menu/modal -> active draw -> rich/status card -> repere dismiss -> hide dock -> unlink.
  useEffect(() => {
    const onDocKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.key !== "Escape" || leaving) return;
      if (document.querySelector(MENU_MODAL_SEL) || document.querySelector(ACTIVE_DRAW_SEL) || document.querySelector(RICH_STATUS_SEL) || hasOpenNotebook()) return;
      if (cardOpen && !dismissing) { e.preventDefault(); e.stopPropagation(); dismiss(); return; }
      if (dismissing) { e.preventDefault(); e.stopPropagation(); return; }
      if (dockOpen) { e.preventDefault(); e.stopPropagation(); setDockOpen(false); }
    };
    document.addEventListener("keydown", onDocKey);
    return () => document.removeEventListener("keydown", onDocKey);
  }, [cardOpen, dismiss, dismissing, dockOpen, leaving]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (leaving || state.status === "thinking") return;
    const q = draft.trim();
    if (!q) return;
    cancelDismiss();
    setDraft("");
    void ask(q);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || leaving) return;
    if ((e.target as Element | null)?.closest?.("input, textarea, [contenteditable]")) return;
    if (e.key === "ArrowRight") { e.preventDefault(); select(sel + 1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); select(sel - 1); }
  };

  const thinking = state.status === "thinking";
  const closeLabel = thinking
    ? (fr ? "Annuler" : "Cancel")
    : hasAnswer ? (fr ? "Fermer la réponse" : "Close reply") : (fr ? "Masquer la barre" : "Hide bar");
  const handleDockClose = () => {
    if (thinking) { cancelDismiss(); clear(); return; }
    if (hasAnswer) { dismiss(); return; }
    setDockOpen(false);
  };
  const scope = win.id === "terminal" ? (fr ? "ces logs" : "these logs") : win.id === "chrome" ? (fr ? "cette page" : "this page") : win.id === "explorer" ? (fr ? "ce dossier" : "this folder") : (fr ? "cette fenêtre" : "this window");
  const unlinkLabel = !cardOpen && !dockOpen ? (fr ? "Délier (Échap)" : "Unlink (Esc)") : (fr ? "Délier" : "Unlink");
  const liveMsg = state.status === "error" && current ? current.title : state.status === "ready" && fresh.length ? (fr ? `${fresh.length} repère${fresh.length > 1 ? "s" : ""}` : `${fresh.length} marker${fresh.length > 1 ? "s" : ""}`) : "";

  return (
    <div ref={refs.layer} className="rp" data-status={state.status} data-leaving={leaving ? "" : undefined} inert={leaving || undefined} onKeyDown={onKey}>
      <span role="status" aria-live="polite" style={SR_ONLY}>{liveMsg}</span>
      {scanPresent && shownScan ? <span key={shownScan} ref={refs.scan} className="rp-scan" data-closing={!scanOpen ? "true" : undefined} style={{ zIndex: z }} aria-hidden="true" /> : null}
      {state.marks.map((m, i) => {
        const done = m.status === "done", tone = done ? "ok" : m.form === "prive" ? "private" : m.tone;
        return (
          <span key={m.uid ?? `m${state.seq}-${i}`} ref={(el) => { if (refs.marks.current) refs.marks.current[i] = el; }}
            className="rp-mark" data-tone={tone} data-sel={i === sel && !m.stale ? "" : undefined} data-stale={m.stale ? "" : undefined}
            data-closing={dismissing ? "true" : undefined} style={{ zIndex: z, "--i": i } as CSSProperties} aria-hidden="true" />
        );
      })}
      {state.marks.map((m, i) => {
        const done = m.status === "done", tone = done ? "ok" : m.form === "prive" ? "private" : m.tone;
        return (
          <button key={m.uid ?? `p${state.seq}-${i}`} ref={(el) => { if (refs.pins.current) refs.pins.current[i] = el; }} type="button"
            className="rp-pin" data-tone={tone} data-stale={m.stale ? "" : undefined} data-closing={dismissing ? "true" : undefined} aria-pressed={i === sel} disabled={m.stale || leaving}
            aria-label={`${fr ? "Repère" : "Marker"} ${i + 1} : ${m.title}`} style={{ zIndex: z + 1, "--i": i } as CSSProperties} onClick={() => select(i)}>
            {done ? <Check size={12} strokeWidth={3} /> : m.form === "prive" ? <Lock size={11} strokeWidth={2.4} /> : <LiquidTime text={String(i + 1)} running={false} done={false} />}
          </button>
        );
      })}
      {cardPresent && activeCard ? (
        <div ref={refs.card} className="rp-card" style={{ zIndex: z + 1 }} data-closing={cardClosing ? "true" : undefined} inert={cardClosing || undefined} data-testid="linked-chat" role="dialog" aria-label={fr ? `TRAIT, relié à ${win.title}` : `TRAIT, linked to ${win.title}`}>
          <MarkCard lang={lang} mark={activeCard.mark} index={activeCard.index} count={activeCard.count} streaming={activeCard.streaming} onStep={(d) => select(sel + d)} onAct={() => act(sel)} onUndo={() => undo(sel)} onClose={dismiss} />
        </div>
      ) : null}
      {dockPresent ? (
        <div ref={refs.dock} className="rp-dock" data-closing={!dockOpen ? "true" : undefined} inert={!dockOpen || undefined} style={{ zIndex: z + 1 }}>
          {qPresent && shownQ ? <span className="rp-q-wrap" data-closing={!qOpen ? "true" : undefined}><span className="rp-q" title={shownQ} data-closing={dismissing ? "true" : undefined}>{shownQ}</span></span> : null}
          <form onSubmit={submit}>
            <input className="forma-field-flat" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={fr ? "Demander à TRAIT" : "Ask TRAIT"} autoComplete="off"
              placeholder={state.question ? (fr ? "Autre question…" : "Another question…") : fr ? `Demander sur ${scope}…` : `Ask about ${scope}…`} />
            <button type="submit" className="rp-send" data-thinking={thinking ? "true" : undefined} disabled={!draft.trim() || thinking} aria-label={fr ? "Envoyer" : "Send"}><ArrowUp size={16} strokeWidth={2.2} /></button>
          </form>
          <button type="button" className="rp-ib rp-ib-close forma-close-x" data-testid="repere-dock-close" onClick={handleDockClose}
            aria-label={closeLabel} title={closeLabel}><X size={15} strokeWidth={2} /></button>
          <button type="button" className="rp-ib lc-ib" onClick={onUnlink} aria-label={fr ? "Délier" : "Unlink"} title={unlinkLabel}><Unlink size={15} strokeWidth={1.8} /></button>
        </div>
      ) : null}
    </div>
  );
}
