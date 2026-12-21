/** Repères of a linked window: answers stream as marks pinned to blocks ONLY when the person asks.
 * Acting on a mark reveals its place, asks a follow-up, draws an OpenUI tool, or applies a patch. */
import { useCallback, useEffect, useRef, useState } from "react";
import { matchTraitMemePrompt, triggerTraitMeme } from "@/components/companion/memes/memeTrigger";
import { traitActorOf } from "@/components/companion/trait/traitSendActor";
import { isSystemToolId, routeSystemPrompt } from "@/engine/systemOutilsIntent";
import { detectOsPlatform } from "@/utils/osPlatform";
import { markOfflinePromptHint } from "../desktopOverlayPlacement";
import { checkPatch } from "./aiPatch";
import { AgentUnavailable, askLinkAgent, type ChatTurn } from "./linkAgent";
import { detectUnambiguousLinkDraw, type LinkDrawDetail } from "./linkDrawIntent";
import { providerOf } from "./linkProviders";
import { normalizeRealTitle, reanchorRealMarks, recordRealMarkBases, type RealBoundsBase } from "./realRepereBounds";
import type { Box } from "./repereGeometry";
import { fallbackReplyMark, MAX_MARKS, parseReperes, replyForHistory, type Verdict } from "./repereProtocol";
import { canvasHostMark, captureWindowSnapshot, drawContext, formatBlocksForPrompt, hashSnapshot, liveMarksOf, markSignature, mergeStreamingMarks, patchMarks, verdictFallbackMark, type LiveMark, type Snapshot } from "./reperesCapture";
import { REPERES_COPY } from "./reperesCopy";
import { matchLiveBlock, placeKey } from "./reperesScroll";
import { reveal } from "./windowBlocks";
import { isPrivateLinkPath } from "./windowPrivacy";
import { linkWindowById } from "./windowTargets";
export { hashSnapshot, type LiveMark, type MarkStatus } from "./reperesCapture";
export { placeKey } from "./reperesScroll";
export { normalizeRealTitle } from "./realRepereBounds";
export type { LinkDrawDetail } from "./linkDrawIntent";
export type ReperesStatus = "idle" | "thinking" | "ready" | "error";
export interface ReperesState {
  readonly question: string; readonly status: ReperesStatus; readonly verdict: Verdict | null;
  readonly marks: readonly LiveMark[]; readonly sel: number; readonly seq: number; readonly pulse: number;
  readonly canvasCode?: string;
}
export const LINK_DRAW_EVENT = "forma:link-draw";
export const LINK_PLACE_CHANGE_EVENT = "forma:link-place-change";
const REAL_RESIZE_EVENT = "forma:real-bounds-resize";
const SLOT = '[data-testid="desktop-companion-orb"]';
const actor = () => traitActorOf(document.querySelector(SLOT));
const isBrowserOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;
const INITIAL: ReperesState = { question: "", status: "idle", verdict: null, marks: [], sel: 0, seq: 0, pulse: 0 };

export function useReperes(windowId: string, title: string, lang: "fr" | "en", onApplied: () => void, onNavClear?: (commit: () => void) => void) {
  const t = REPERES_COPY[lang];
  const [state, setState] = useState<ReperesState>(INITIAL);
  const stateRef = useRef(state); stateRef.current = state;
  const titleRef = useRef(title); titleRef.current = title;
  const onNavClearRef = useRef(onNavClear); onNavClearRef.current = onNavClear;
  const history = useRef<ChatTurn[]>([]), abort = useRef<AbortController | null>(null), timers = useRef<number[]>([]);
  const genRef = useRef(0), busyRef = useRef(false), mountedRef = useRef(true);
  const realBaseRef = useRef<RealBoundsBase | null>(null), lastRealSizeRef = useRef<{ w: number; h: number } | null>(null);
  const capturedPlaceRef = useRef<string | null>(null);

  const clearTimers = useCallback(() => { timers.current.forEach((id) => window.clearTimeout(id)); timers.current = []; }, []);
  const stopWork = useCallback((clearHistory: boolean) => {
    genRef.current += 1; busyRef.current = false; abort.current?.abort(); abort.current = null;
    clearTimers(); realBaseRef.current = null; lastRealSizeRef.current = null; capturedPlaceRef.current = null;
    if (clearHistory) history.current = [];
    const a = actor(); a?.setBase("idle"); a?.gaze(null);
  }, [clearTimers]);
  const reset = useCallback((clearHistory = false) => { stopWork(clearHistory); setState(INITIAL); }, [stopWork]);
  const clearMarks = useCallback(() => {
    stopWork(true);
    if (onNavClearRef.current && stateRef.current.marks.length > 0) { onNavClearRef.current(() => setState(INITIAL)); return; }
    setState(INITIAL);
  }, [stopWork]);
  useEffect(() => { mountedRef.current = true; stopWork(true); setState(INITIAL); return () => { mountedRef.current = false; stopWork(false); }; }, [windowId, stopWork]);

  const patchMark = useCallback((i: number, seq: number, fn: (m: LiveMark) => LiveMark) => {
    setState((s) => (s.seq !== seq ? s : { ...s, marks: s.marks.map((m, k) => (k === i ? fn(m) : m)) }));
  }, []);
  const errCard = useCallback((question: string, seq: number, heading: string, body: string, el: Element | null, retry = false) => {
    setState({ ...INITIAL, question, status: "error", seq, marks: [{ anchor: "win", form: "reponse", tone: "warn", title: heading, body, ...(retry ? { action: { kind: "ask" as const, label: t.retry } } : {}), el, status: "open", uid: `${seq}-0` }] });
  }, [t.retry]);

  /** Pure local geometric rescaling of real-window AX pins on resize (never calls `/api/live`). */
  const onRelBoundsResize = useCallback((rect: Box) => {
    if (!Number.isFinite(rect.w) || !Number.isFinite(rect.h) || rect.w <= 4 || rect.h <= 4) return;
    const prev = lastRealSizeRef.current;
    if (prev && Math.abs(prev.w - rect.w) <= 1 && Math.abs(prev.h - rect.h) <= 1) return;
    lastRealSizeRef.current = { w: rect.w, h: rect.h };
    setState((s) => {
      if (!s.marks.some((m) => !m.stale && m.anchor !== "win" && Boolean(m.relBox))) return s;
      const cur = realBaseRef.current, w = linkWindowById(windowId), wBox = w?.rawRect ?? w?.rect;
      const base: RealBoundsBase = cur && cur.seq === s.seq ? cur : { seq: s.seq, w: wBox?.w || rect.w, h: wBox?.h || rect.h, app: w?.app, dx: 0, dy: 0, boxes: new Map() };
      s.marks.forEach((m, i) => { const k = m.uid ?? `${m.anchor}-${i}`; if (m.relBox && !m.stale && m.anchor !== "win" && !base.boxes.has(k)) base.boxes.set(k, m.relBox); });
      realBaseRef.current = base;
      return { ...s, marks: reanchorRealMarks(s.marks, base.boxes, base, rect, base.app) };
    });
  }, [windowId]);

  const runQuery = useCallback(async (question: string, snap: Snapshot, seq: number, gen: number) => {
    if (!mountedRef.current || gen !== genRef.current) return;
    clearTimers(); abort.current?.abort();
    const ac = new AbortController(); abort.current = ac;
    let started = false, lastSig = "";
    try {
      const full = await askLinkAgent(question, history.current, {
        title: snap.title || title, blocks: formatBlocksForPrompt(snap.blocks, lang),
        ...(snap.provider?.place ? { place: snap.provider.place } : {}),
        ...(snap.extra ? { extra: snap.extra } : {}), ...(snap.files ? { files: snap.files } : {}),
      }, lang, (text) => {
        if (ac.signal.aborted || !mountedRef.current || gen !== genRef.current) return;
        if (!started) { started = true; actor()?.setBase("work"); }
        const r = parseReperes(text, snap.known, false, MAX_MARKS), sig = markSignature(r);
        if (sig === lastSig) return;
        lastSig = sig;
        if (!ac.signal.aborted) {
          const base = realBaseRef.current?.seq === seq ? realBaseRef.current : null;
          const nextMarks = r.marks.length ? (base ? recordRealMarkBases(base, liveMarksOf(snap, r, seq, false), lastRealSizeRef.current) : liveMarksOf(snap, r, seq, false)) : r.canvasCode ? [r.verdict ? verdictFallbackMark(r.verdict, snap.win.el, seq) : canvasHostMark(snap.title || title, snap.win.el, seq)] : [];
          setState((s) => (s.seq !== seq ? s : { ...s, verdict: r.verdict, marks: nextMarks.length ? mergeStreamingMarks(s.marks, nextMarks) : s.marks, ...(r.canvasCode ? { canvasCode: r.canvasCode } : {}) }));
        }
      }, ac.signal, "ask");
      if (ac.signal.aborted || !mountedRef.current || gen !== genRef.current) return;
      const r = parseReperes(full, snap.known, true, MAX_MARKS), rawBound = patchMarks(snap, r, full, seq);
      const base = realBaseRef.current?.seq === seq ? realBaseRef.current : null;
      const bound = base ? recordRealMarkBases(base, rawBound, lastRealSizeRef.current) : rawBound;
      const fb = !bound.length && !r.verdict ? fallbackReplyMark(full) : null;
      const marks = bound.length ? bound : (r.verdict ? [verdictFallbackMark(r.verdict, snap.win.el, seq)] : fb ? [{ ...fb, el: snap.win.el, status: "open" as const, uid: `${seq}-0` }] : r.canvasCode ? [canvasHostMark(snap.title || title, snap.win.el, seq)] : []);
      if (!marks.length) { errCard(question, seq, t.downT, t.downB, snap.win.el, true); const a = actor(); a?.setBase("idle"); a?.cue("oops"); return; }
      setState((s) => (s.seq !== seq ? s : { ...s, question, status: "ready", verdict: r.verdict, marks, sel: 0, ...(r.canvasCode ? { canvasCode: r.canvasCode } : { canvasCode: undefined }) }));
      const replyText = replyForHistory(fb ? { verdict: r.verdict, marks: [fb], ...(r.canvasCode ? { canvasCode: r.canvasCode } : {}) } : r);
      if (replyText) history.current = [...history.current, { role: "user" as const, content: question }, { role: "assistant" as const, content: replyText }].slice(-6);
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
    const question = raw.trim(); if (!question || busyRef.current || stateRef.current.status === "thinking") return false;
    const meme = matchTraitMemePrompt(question); if (meme && triggerTraitMeme(meme)) { actor()?.setBase("idle"); return true; }
    const gen = ++genRef.current, seq = stateRef.current.seq + 1; busyRef.current = true;
    try {
      clearTimers(); abort.current?.abort(); abort.current = null;
      setState((s) => ({ ...s, question, status: "thinking", verdict: null, canvasCode: undefined, marks: s.marks.map((m) => ({ ...m, stale: true })), sel: 0, seq }));
      actor()?.setBase("think");
      const snap = await captureWindowSnapshot(windowId, title, lang);
      if (!mountedRef.current || gen !== genRef.current) return false;
      if (!snap) { actor()?.setBase("idle"); errCard(question, seq, t.gone, "", null, true); return true; }
      if (snap.win.kind === "real") {
        const sizeBox = snap.win.rawRect ?? snap.win.rect;
        const dx = snap.win.rawRect ? snap.win.rect.x - snap.win.rawRect.x : 0, dy = snap.win.rawRect ? snap.win.rect.y - snap.win.rawRect.y : 0;
        realBaseRef.current = { seq, w: sizeBox.w, h: sizeBox.h, app: snap.win.app, dx, dy, boxes: new Map() };
        lastRealSizeRef.current = { w: sizeBox.w, h: sizeBox.h };
        capturedPlaceRef.current = normalizeRealTitle(linkWindowById(windowId)?.title ?? "") || null;
      } else capturedPlaceRef.current = placeKey((providerOf(windowId)?.place ?? "").split(' · "')[0] ?? "");
      const unreadable = snap.untrusted || (snap.win.kind === "real" && snap.blocks.length === 0) || (snap.readReason !== "ok" && snap.readReason !== "dom" && snap.blocks.length === 0);
      const directDraw = detectUnambiguousLinkDraw(question, { title: snap.title || title, app: snap.win.app, place: snap.provider?.place, extra: snap.extra, blocks: snap.blocks }, lang);
      const isSysDraw = Boolean(directDraw && (isSystemToolId(directDraw.targetToolId) || routeSystemPrompt(directDraw.brief, lang)));
      if (directDraw && (!unreadable || isSysDraw || directDraw.mode !== "rich")) {
        if (isSysDraw || isBrowserOffline()) markOfflinePromptHint(directDraw.brief);
        reset(false);
        window.dispatchEvent(new CustomEvent<LinkDrawDetail>(LINK_DRAW_EVENT, { detail: directDraw }));
        return true;
      }
      if (unreadable) {
        const a = actor(), os = detectOsPlatform(), r = snap.readReason;
        a?.setBase("idle"); a?.cue("oops");
        const [h, b] = snap.untrusted ? (os === "mac" ? [t.axT, t.axB] : [t.unsupT, t.unsupB])
          : r === "no_readable_text" || r === "ok" || !r ? [t.noTextT, os === "windows" ? t.noTextWinB : t.noTextB]
            : r === "unsupported" ? [t.unsupT, t.unsupB] : r === "window_offscreen" || r === "ax_window_mismatch" ? [t.offT, t.offB] : [t.readT, t.readB];
        errCard(question, seq, h, b, snap.win.el, true); return true;
      }
      await runQuery(question, snap, seq, gen);
      return true;
    } catch {
      if (mountedRef.current && gen === genRef.current) { errCard(question, seq, t.downT, t.downB, null, true); const a = actor(); a?.setBase("idle"); a?.cue("oops"); }
      return true;
    } finally { if (gen === genRef.current) busyRef.current = false; }
  }, [clearTimers, errCard, lang, reset, runQuery, t, title, windowId]);

  // Clear stale marks on navigation/tab switch (event-driven; poll only while active marks exist).
  const watchActive = state.marks.length > 0 && state.status !== "thinking";
  useEffect(() => {
    const onPlaceChange = (e: Event) => {
      const id = (e as CustomEvent<{ windowId?: string } | undefined>).detail?.windowId;
      if (!id || id === windowId) clearMarks();
    };
    const onRealResize = (e: Event) => {
      const d = (e as CustomEvent<{ windowId?: string; x?: number; y?: number; w?: number; h?: number } | undefined>).detail;
      if (d && (!d.windowId || d.windowId === windowId) && typeof d.w === "number" && typeof d.h === "number") onRelBoundsResize({ x: d.x ?? 0, y: d.y ?? 0, w: d.w, h: d.h });
    };
    window.addEventListener?.(LINK_PLACE_CHANGE_EVENT, onPlaceChange); window.addEventListener?.(REAL_RESIZE_EVENT, onRealResize);
    return () => { window.removeEventListener?.(LINK_PLACE_CHANGE_EVENT, onPlaceChange); window.removeEventListener?.(REAL_RESIZE_EVENT, onRealResize); };
  }, [windowId, clearMarks, onRelBoundsResize]);
  useEffect(() => {
    if (!watchActive) return undefined;
    const isReal = () => windowId.startsWith("real-") || linkWindowById(windowId)?.kind === "real";
    const basePlace = () => {
      if (isReal()) { const win = linkWindowById(windowId); return win ? normalizeRealTitle(win.title || titleRef.current || "") : ""; }
      const raw = providerOf(windowId)?.place ?? ""; return placeKey(raw.split(' · "')[0] ?? raw);
    };
    let place = basePlace();
    if (capturedPlaceRef.current !== null) { place = capturedPlaceRef.current; capturedPlaceRef.current = null; }
    const placeWatch = window.setInterval(() => {
      if (document.hidden || busyRef.current || stateRef.current.status === "thinking") return;
      const next = basePlace();
      if (isReal() && !next) return;
      if (next !== place) { place = next; clearMarks(); }
    }, 350);
    return () => { window.clearInterval(placeWatch); };
  }, [windowId, watchActive, clearMarks]);

  const select = useCallback((i: number) => {
    const marks = stateRef.current.marks;
    if (!marks.length || marks.every((m) => m.stale)) return;
    const next = ((i % marks.length) + marks.length) % marks.length, target = marks[next];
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
      setState((cur) => ({ ...cur, pulse: cur.pulse + 1 })); patchMark(i, seq, (x) => ({ ...x, status: "done" })); return;
    }
    if (m.action.kind === "draw") {
      if (routeSystemPrompt(m.action.brief, lang) || isBrowserOffline()) markOfflinePromptHint(m.action.brief);
      window.dispatchEvent(new CustomEvent<LinkDrawDetail>(LINK_DRAW_EVENT, { detail: { brief: m.action.brief, context: drawContext(windowId, title, m) } }));
      patchMark(i, seq, (x) => ({ ...x, status: "done" })); return;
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
  }, [ask, clearTimers, lang, onApplied, patchMark, select, t, title, windowId]);

  const undo = useCallback((i: number) => {
    const s = stateRef.current, m = s.marks[i], files = providerOf(windowId)?.files;
    if (!m?.patch || !files || m.patch.before === undefined || isPrivateLinkPath(m.patch.proposal.path, files.privatePaths)) return;
    const current = files.read(m.patch.proposal.path);
    if (current === null || (m.patch.afterHash !== undefined && hashSnapshot(current) !== m.patch.afterHash)) {
      patchMark(i, s.seq, (x) => ({ ...x, note: { tone: "warn", text: t.undoBlocked } })); return;
    }
    clearTimers(); files.write(m.patch.proposal.path, m.patch.before);
    patchMark(i, s.seq, (x) => ({ ...x, status: "open", note: undefined })); onApplied();
  }, [clearTimers, onApplied, patchMark, t.undoBlocked, windowId]);

  const clear = useCallback(() => { reset(false); }, [reset]);
  return { state, ask, act, undo, select, clear, onRelBoundsResize };
}
