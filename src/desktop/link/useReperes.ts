/** Repères of a linked window: answers stream as marks pinned to blocks ONLY when the person asks.
 * Acting on a mark reveals its place, asks a follow-up, draws an OpenUI tool, or applies a patch. */
import { useCallback, useEffect, useRef, useState } from "react";
import { traitActorOf } from "@/components/companion/trait/traitSendActor";
import { detectOsPlatform } from "@/utils/osPlatform";
import { checkPatch } from "./aiPatch";
import { AgentUnavailable, askLinkAgent, type ChatTurn } from "./linkAgent";
import { detectUnambiguousLinkDraw, type LinkDrawDetail } from "./linkDrawIntent";
import { providerOf } from "./linkProviders";
import { fallbackReplyMark, MAX_MARKS, parseReperes, replyForHistory, type Verdict } from "./repereProtocol";
import {
  captureWindowSnapshot, drawContext, formatBlocksForPrompt, hashSnapshot,
  liveMarksOf, markSignature, mergeStreamingMarks, patchMarks, verdictFallbackMark,
  type LiveMark, type Snapshot,
} from "./reperesCapture";
import { REPERES_COPY } from "./reperesCopy";
import { matchLiveBlock, placeKey } from "./reperesScroll";
import { reveal } from "./windowBlocks";
import { isPrivateLinkPath } from "./windowPrivacy";
import { linkWindowById } from "./windowTargets";

export { hashSnapshot, type LiveMark, type MarkStatus } from "./reperesCapture";
export { placeKey } from "./reperesScroll";
export type { LinkDrawDetail } from "./linkDrawIntent";

export type ReperesStatus = "idle" | "thinking" | "ready" | "error";
export interface ReperesState {
  readonly question: string; readonly status: ReperesStatus; readonly verdict: Verdict | null;
  readonly marks: readonly LiveMark[]; readonly sel: number; readonly seq: number; readonly pulse: number;
}
export const LINK_DRAW_EVENT = "forma:link-draw";
const SLOT = '[data-testid="desktop-companion-orb"]';
const actor = () => traitActorOf(document.querySelector(SLOT));
const INITIAL: ReperesState = { question: "", status: "idle", verdict: null, marks: [], sel: 0, seq: 0, pulse: 0 };

export function useReperes(windowId: string, title: string, lang: "fr" | "en", onApplied: () => void) {
  const t = REPERES_COPY[lang];
  const [state, setState] = useState<ReperesState>(INITIAL);
  const stateRef = useRef(state); stateRef.current = state;
  const history = useRef<ChatTurn[]>([]), abort = useRef<AbortController | null>(null), timers = useRef<number[]>([]);
  const genRef = useRef(0), busyRef = useRef(false), mountedRef = useRef(true);

  const clearTimers = useCallback(() => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  }, []);
  const reset = useCallback((clearHistory = false) => {
    genRef.current += 1; busyRef.current = false;
    abort.current?.abort(); abort.current = null;
    clearTimers();
    if (clearHistory) history.current = [];
    const a = actor(); a?.setBase("idle"); a?.gaze(null);
    setState(INITIAL);
  }, [clearTimers]);

  useEffect(() => {
    mountedRef.current = true; genRef.current += 1; busyRef.current = false;
    abort.current?.abort(); abort.current = null; clearTimers();
    const a = actor(); a?.setBase("idle"); a?.gaze(null);
    history.current = []; setState(INITIAL);
    return () => {
      mountedRef.current = false; genRef.current += 1; busyRef.current = false;
      abort.current?.abort(); abort.current = null; clearTimers();
      const end = actor(); end?.setBase("idle"); end?.gaze(null);
    };
  }, [windowId, clearTimers]);

  const patchMark = useCallback((i: number, seq: number, fn: (m: LiveMark) => LiveMark) => {
    setState((s) => (s.seq !== seq ? s : { ...s, marks: s.marks.map((m, k) => (k === i ? fn(m) : m)) }));
  }, []);
  const errCard = useCallback((question: string, seq: number, heading: string, body: string, el: Element | null, retry = false) => {
    setState({
      ...INITIAL, question, status: "error", seq,
      marks: [{ anchor: "win", form: "reponse", tone: "warn", title: heading, body, ...(retry ? { action: { kind: "ask" as const, label: t.retry } } : {}), el, status: "open", uid: `${seq}-0` }],
    });
  }, [t.retry]);

  const runQuery = useCallback(async (question: string, snap: Snapshot, seq: number, gen: number) => {
    if (!mountedRef.current || gen !== genRef.current) return;
    clearTimers();
    abort.current?.abort();
    const ac = new AbortController(); abort.current = ac;
    let started = false, lastSig = "";
    try {
      const full = await askLinkAgent(question, history.current, {
        title, blocks: formatBlocksForPrompt(snap.blocks, lang),
        ...(snap.provider?.place ? { place: snap.provider.place } : {}),
        ...(snap.extra ? { extra: snap.extra } : {}),
        ...(snap.files ? { files: snap.files } : {}),
      }, lang, (text) => {
        if (ac.signal.aborted || !mountedRef.current || gen !== genRef.current) return;
        if (!started) { started = true; actor()?.setBase("work"); }
        const r = parseReperes(text, snap.known, false, MAX_MARKS);
        const sig = markSignature(r);
        if (sig === lastSig) return;
        lastSig = sig;
        if (!ac.signal.aborted) {
          setState((s) => (s.seq !== seq ? s : { ...s, verdict: r.verdict, marks: r.marks.length ? mergeStreamingMarks(s.marks, liveMarksOf(snap, r, seq, false)) : s.marks }));
        }
      }, ac.signal, "ask");
      if (ac.signal.aborted || !mountedRef.current || gen !== genRef.current) return;
      const r = parseReperes(full, snap.known, true, MAX_MARKS);
      const bound = patchMarks(snap, r, full, seq);
      const fb = !bound.length && !r.verdict ? fallbackReplyMark(full) : null;
      const marks = bound.length ? bound : (r.verdict ? [verdictFallbackMark(r.verdict, snap.win.el, seq)] : fb ? [{ ...fb, el: snap.win.el, status: "open" as const, uid: `${seq}-0` }] : []);
      if (!marks.length) {
        errCard(question, seq, t.downT, t.downB, snap.win.el, true);
        const a = actor(); a?.setBase("idle"); a?.cue("oops");
        return;
      }
      setState((s) => (s.seq !== seq ? s : { ...s, question, status: "ready", verdict: r.verdict, marks, sel: 0 }));
      const replyText = replyForHistory(fb ? { verdict: r.verdict, marks: [fb] } : r);
      if (replyText) {
        history.current = [...history.current, { role: "user" as const, content: question }, { role: "assistant" as const, content: replyText }].slice(-6);
      }
      const a = actor(); a?.setBase("idle"); a?.cue("wink");
    } catch (error) {
      if (ac.signal.aborted && (!(error instanceof AgentUnavailable) || abort.current !== ac)) return;
      if (!mountedRef.current || gen !== genRef.current) return;
      const isQuota = error instanceof AgentUnavailable && error.reason === "quota";
      errCard(question, seq, isQuota ? t.quotaT : t.downT, isQuota ? t.quotaB : t.downB, snap.win.el, true);
      const a = actor(); a?.setBase("idle"); a?.cue("oops");
    } finally {
      if (abort.current === ac) abort.current = null;
      if (gen === genRef.current) busyRef.current = false;
    }
  }, [clearTimers, errCard, lang, t, title]);

  const ask = useCallback(async (raw: string): Promise<boolean> => {
    const question = raw.trim();
    if (!question || busyRef.current || stateRef.current.status === "thinking") return false;
    const gen = ++genRef.current;
    const seq = stateRef.current.seq + 1;
    busyRef.current = true;
    try {
      clearTimers();
      abort.current?.abort(); abort.current = null;
      setState((s) => ({ ...s, question, status: "thinking", verdict: null, marks: s.marks.map((m) => ({ ...m, stale: true })), sel: 0, seq }));
      actor()?.setBase("think");
      const snap = await captureWindowSnapshot(windowId, title, lang);
      if (!mountedRef.current || gen !== genRef.current) return false;
      if (!snap) {
        actor()?.setBase("idle");
        errCard(question, seq, t.gone, "", null, true);
        return true;
      }
      if (snap.untrusted || (snap.win.kind === "real" && snap.blocks.length === 0) || (snap.readReason !== "ok" && snap.readReason !== "dom" && snap.blocks.length === 0)) {
        const a = actor(); a?.setBase("idle"); a?.cue("oops");
        const os = detectOsPlatform(), r = snap.readReason;
        const [h, b] = snap.untrusted ? (os === "mac" ? [t.axT, t.axB] : [t.unsupT, t.unsupB])
          : r === "no_readable_text" || r === "ok" || !r ? [t.noTextT, os === "windows" ? t.noTextWinB : t.noTextB]
            : r === "unsupported" ? [t.unsupT, t.unsupB]
              : r === "window_offscreen" || r === "ax_window_mismatch" ? [t.offT, t.offB] : [t.readT, t.readB];
        errCard(question, seq, h, b, snap.win.el, true);
        return true;
      }
      const directDraw = detectUnambiguousLinkDraw(question, { title, app: snap.win.app, place: snap.provider?.place, extra: snap.extra, blocks: snap.blocks }, lang);
      if (directDraw) {
        reset(false);
        window.dispatchEvent(new CustomEvent<LinkDrawDetail>(LINK_DRAW_EVENT, { detail: directDraw }));
        return true;
      }
      await runQuery(question, snap, seq, gen);
      return true;
    } catch {
      if (mountedRef.current && gen === genRef.current) {
        errCard(question, seq, t.downT, t.downB, null, true);
        const a = actor(); a?.setBase("idle"); a?.cue("oops");
      }
      return true;
    } finally {
      if (gen === genRef.current) busyRef.current = false;
    }
  }, [clearTimers, errCard, lang, reset, runQuery, t, title, windowId]);

  // Clear stale marks and history only on a genuine page/folder navigation — never auto-scan.
  useEffect(() => {
    if (windowId.startsWith("real-") || linkWindowById(windowId)?.kind === "real") return undefined;
    const basePlace = () => {
      const raw = providerOf(windowId)?.place ?? "";
      return placeKey(raw.split(' · "')[0] ?? raw);
    };
    let place = basePlace();
    const placeWatch = window.setInterval(() => {
      if (document.hidden || busyRef.current || stateRef.current.status === "thinking") return;
      const next = basePlace();
      if (next !== place) { place = next; reset(true); }
    }, 350);
    return () => { window.clearInterval(placeWatch); };
  }, [windowId, reset]);

  const select = useCallback((i: number) => {
    const marks = stateRef.current.marks;
    if (!marks.length || marks.every((m) => m.stale)) return;
    const next = ((i % marks.length) + marks.length) % marks.length;
    const target = marks[next];
    if (!target || target.stale) return;
    const winEl = linkWindowById(windowId)?.el;
    if (target.el && winEl && target.el !== winEl && target.el.isConnected) reveal(target.el, winEl);
    setState((s) => ({ ...s, sel: next }));
  }, [windowId]);

  const act = useCallback((i: number) => {
    const s = stateRef.current, m = s.marks[i], seq = s.seq;
    if (!m?.action || m.stale) return;
    if (m.action.kind === "ask") { void ask(s.status === "error" ? s.question : `${m.action.label} — ${m.title}`); return; }
    if (m.action.kind === "go") {
      const win = linkWindowById(windowId)?.el;
      if (win) {
        const live = m.el && m.el.isConnected ? m.el : (m.anchorText ? matchLiveBlock(Array.from(win.querySelectorAll("[data-link-block]")), m.anchorText, { hintX: m.anchorRatioX, hintY: m.anchorRatioY }) : null);
        if (live) { reveal(live, win); if (live instanceof HTMLElement && live.matches("input, textarea, select, button, [tabindex]")) live.focus({ preventScroll: true }); }
      }
      setState((cur) => ({ ...cur, pulse: cur.pulse + 1 }));
      patchMark(i, seq, (x) => ({ ...x, status: "done" }));
      return;
    }
    if (m.action.kind === "draw") {
      window.dispatchEvent(new CustomEvent<LinkDrawDetail>(LINK_DRAW_EVENT, { detail: { brief: m.action.brief, context: drawContext(windowId, title, m) } }));
      patchMark(i, seq, (x) => ({ ...x, status: "done" }));
      return;
    }
    const files = providerOf(windowId)?.files, p = m.patch;
    if (!files || !p || isPrivateLinkPath(p.proposal.path, files.privatePaths)) return;
    const current = files.read(p.proposal.path);
    const baseOk = current !== null && (p.baseHash === undefined || hashSnapshot(current) === p.baseHash);
    const check = baseOk ? checkPatch(p.proposal, current, files.privatePaths) : null;
    if (!check?.ok || current === null) { patchMark(i, seq, (x) => ({ ...x, note: { tone: "warn", text: t.stale } })); return; }
    files.write(p.proposal.path, check.next);
    patchMark(i, seq, (x) => ({ ...x, status: "done", patch: { ...p, before: current, afterHash: hashSnapshot(check.next) }, note: undefined }));
    onApplied(); actor()?.cue("done"); clearTimers();
    timers.current.push(window.setTimeout(() => {
      if (stateRef.current.seq !== seq) return;
      const ok = files.verify?.(p.proposal.path) ?? null;
      if (ok !== null) patchMark(i, seq, (x) => (x.status === "done" ? { ...x, note: { tone: ok ? "ok" : "warn", text: ok ? t.fixed : t.still } } : x));
    }, 900));
    timers.current.push(window.setTimeout(() => {
      if (stateRef.current.seq !== seq) return;
      const next = stateRef.current.marks.findIndex((x, k) => k !== i && !x.stale && x.action && x.status === "open");
      if (next >= 0 && stateRef.current.sel === i) select(next);
    }, 1500));
  }, [ask, clearTimers, onApplied, patchMark, select, t, title, windowId]);

  const undo = useCallback((i: number) => {
    const s = stateRef.current, m = s.marks[i], files = providerOf(windowId)?.files;
    if (!m?.patch || !files || m.patch.before === undefined) return;
    if (isPrivateLinkPath(m.patch.proposal.path, files.privatePaths)) return;
    const current = files.read(m.patch.proposal.path);
    if (current === null || (m.patch.afterHash !== undefined && hashSnapshot(current) !== m.patch.afterHash)) {
      patchMark(i, s.seq, (x) => ({ ...x, note: { tone: "warn", text: t.undoBlocked } }));
      return;
    }
    clearTimers();
    files.write(m.patch.proposal.path, m.patch.before);
    patchMark(i, s.seq, (x) => ({ ...x, status: "open", note: undefined }));
    onApplied();
  }, [clearTimers, onApplied, patchMark, t.undoBlocked, windowId]);

  const clear = useCallback(() => { reset(false); }, [reset]);
  return { state, ask, act, undo, select, clear };
}
