/** Repères of a linked window: answers stream as marks pinned to blocks ONLY when the person asks.
 * Acting on a mark reveals its place, asks a follow-up, draws an OpenUI tool, or applies a patch. */
import { useCallback, useEffect, useRef, useState } from "react";
import { traitActorOf } from "@/components/companion/trait/traitSendActor";
import { sanitizeUntrustedData } from "@/engine/openuiSanitize";
import { checkPatch, parsePatches, type DiffLine, type PatchProposal } from "./aiPatch";
import { AgentUnavailable, askLinkAgent, type ChatTurn } from "./linkAgent";
import { providerOf, type LinkFiles, type LinkProvider } from "./linkProviders";
import { readRealWindow } from "../native/realWindows";
import type { WinBox } from "./linkTypes";
import { MAX_MARKS, parseReperes, replyForHistory, type Repere, type ReperesReply, type Verdict } from "./repereProtocol";
import { anchorRatioOf, anchorRatioXOf, placeKey } from "./reperesScroll";
import { collectBlocks, redactSecrets, reveal } from "./windowBlocks";
import { linkWindowById, type LinkWindow } from "./windowTargets";

export { placeKey } from "./reperesScroll";

export type MarkStatus = "open" | "done";
export interface LiveMark extends Repere {
  readonly el: Element | null; readonly status: MarkStatus;
  readonly anchorText?: string; readonly anchorRatioX?: number; readonly anchorRatioY?: number;
  /** Real OS window block box, relative to the window's clipped top-left. */
  readonly relBox?: WinBox;
  readonly patch?: { readonly proposal: PatchProposal; readonly diff: readonly DiffLine[]; readonly before?: string };
  readonly stale?: boolean;
  readonly note?: { readonly tone: "ok" | "warn"; readonly text: string };
}
export type ReperesStatus = "idle" | "thinking" | "ready" | "error";
export interface ReperesState {
  readonly question: string; readonly status: ReperesStatus; readonly verdict: Verdict | null; readonly marks: readonly LiveMark[];
  readonly sel: number; readonly seq: number; readonly pulse: number;
}
export interface LinkDrawDetail { readonly brief: string; readonly context: string }
export const LINK_DRAW_EVENT = "forma:link-draw";
const SLOT = '[data-testid="desktop-companion-orb"]';
const actor = () => traitActorOf(document.querySelector(SLOT));
const COPY = {
  fr: { downT: "L'IA ne répond pas", downB: "Réessaie, ou ajoute ta clé dans Réglages.", quotaT: "Quota IA gratuit atteint", quotaB: "Reset à 00:00 UTC, ou ajoute ta clé dans Réglages.", retry: "Réessayer", fixed: "Vérifié : plus d'erreur.", still: "Toujours en erreur après le correctif.", gone: "Je ne vois plus cette fenêtre." },
  en: { downT: "The AI isn't answering", downB: "Try again, or add your key in Settings.", quotaT: "Free AI quota reached", quotaB: "Resets at 00:00 UTC, or add your key in Settings.", retry: "Try again", fixed: "Checked: no more error.", still: "Still failing after the fix.", gone: "I can't see this window anymore." },
};
const INITIAL: ReperesState = { question: "", status: "idle", verdict: null, marks: [], sel: 0, seq: 0, pulse: 0 };
/** Fast deterministic 32-bit FNV-1a hash of a window snapshot. */
export function hashSnapshot(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0");
}
interface SnapBlock { readonly id: string; readonly text: string; readonly el?: Element; readonly rel?: WinBox }
interface Snapshot {
  readonly win: LinkWindow; readonly blocks: readonly SnapBlock[]; readonly byId: ReadonlyMap<string, Element>;
  readonly known: (id: string) => boolean; readonly provider: LinkProvider | undefined;
  readonly extra: string | undefined; readonly files: LinkFiles | undefined; readonly hash: string;
}
function liveMarksOf(snap: Snapshot, r: ReperesReply): LiveMark[] {
  const hasBlock = r.marks.some((m) => m.anchor !== "win" && snap.known(m.anchor));
  const picked = hasBlock ? r.marks.filter((m) => m.anchor !== "win" && snap.known(m.anchor)) : r.marks;
  return picked.map((m) => {
    const block = m.anchor === "win" ? undefined : snap.blocks.find((b) => b.id === m.anchor);
    const el = m.anchor === "win" ? snap.win.el : snap.byId.get(m.anchor) ?? snap.win.el;
    const domWin = snap.win.el, domBlock = block?.el;
    const ratioX = domBlock && domWin ? anchorRatioXOf(domBlock, domWin) : undefined;
    const ratio = domBlock && domWin ? anchorRatioOf(domBlock, domWin) : undefined;
    return { ...m, el, status: "open", ...(block ? { anchorText: block.text } : {}), ...(block?.rel ? { relBox: block.rel } : {}), ...(ratioX !== undefined ? { anchorRatioX: ratioX } : {}), ...(ratio !== undefined ? { anchorRatioY: ratio } : {}) };
  });
}
function patchMarks(snap: Snapshot, r: ReperesReply, full: string): LiveMark[] {
  const proposals = snap.files ? parsePatches(full) : [];
  return liveMarksOf(snap, r).map((m) => {
    if (m.action?.kind !== "fix") return m;
    const path = m.action.path, files = snap.files;
    const proposal = files && proposals.find((p) => p.path === path || p.path.endsWith(`/${path}`) || path.endsWith(`/${p.path}`));
    const check = proposal && files ? checkPatch(proposal, files.read(proposal.path), files.privatePaths) : null;
    if (proposal && check?.ok) return { ...m, patch: { proposal, diff: check.diff.filter((d) => d.kind !== "ctx").slice(0, 4) } };
    const { action: _dropped, ...rest } = m;
    void _dropped;
    return rest;
  });
}
function drawContext(windowId: string, title: string, mark: LiveMark): string {
  const provider = providerOf(windowId), win = linkWindowById(windowId), parts = [title];
  if (provider?.place) parts.push(provider.place);
  if (win?.el) {
    const blocks = collectBlocks(win.el).blocks, hit = blocks.find((b) => b.id === mark.anchor);
    if (hit) parts.push(hit.text); else if (blocks.length) parts.push(blocks.slice(0, 4).map((b) => b.text).join(" "));
  } else if (mark.anchorText) parts.push(mark.anchorText);
  const note = [mark.title, mark.body].filter(Boolean).join(" — ");
  if (note) parts.push(note);
  return sanitizeUntrustedData(parts.join("\n"), title, 1200).text;
}
export function useReperes(windowId: string, title: string, lang: "fr" | "en", onApplied: () => void) {
  const t = COPY[lang];
  const [state, setState] = useState<ReperesState>(INITIAL);
  const stateRef = useRef(state);
  stateRef.current = state;
  const history = useRef<ChatTurn[]>([]), abort = useRef<AbortController | null>(null), timers = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  }, []);
  const reset = useCallback(() => { abort.current?.abort(); abort.current = null; actor()?.setBase("idle"); setState(INITIAL); }, []);
  useEffect(() => {
    abort.current?.abort(); abort.current = null; clearTimers(); actor()?.setBase("idle"); setState(INITIAL);
    history.current = [];
    return () => { abort.current?.abort(); abort.current = null; clearTimers(); actor()?.setBase("idle"); };
  }, [windowId, clearTimers]);
  const patchMark = useCallback((i: number, fn: (m: LiveMark) => LiveMark) =>
    setState((s) => ({ ...s, marks: s.marks.map((m, k) => (k === i ? fn(m) : m)) })), []);
  const capture = useCallback(async (): Promise<Snapshot | null> => {
    const win = linkWindowById(windowId);
    if (!win) return null;
    const provider = providerOf(windowId);
    if (win.kind === "real" || !win.el) {
      if (win.kind !== "real" || !win.pid || !win.windowId) return null;
      const res = await readRealWindow(win.pid, win.windowId);
      if (!linkWindowById(windowId)) return null;
      let masked = 0, total = 0;
      const blocks: SnapBlock[] = [];
      for (const b of res.blocks.slice(0, 60)) {
        const raw = b.text.replace(/\s+/g, " ").trim();
        if (!raw) continue;
        const redacted = redactSecrets(raw);
        if (redacted !== raw) masked += 1;
        let text = redacted;
        if (text.length > 200) text = `${text.slice(0, 199)}…`;
        if (total + text.length > 7000) continue;
        total += text.length;
        blocks.push({ id: `b${blocks.length + 1}`, text, rel: { x: b.x, y: b.y, w: Math.max(8, b.w), h: Math.max(12, b.h) } });
      }
      const meta = [`Fenêtre réelle : ${win.app ?? "application"} — ${win.title}`];
      if (!res.trusted) meta.push("Contenu non lisible : autorisation Accessibilité non accordée à Forma.");
      else if (!blocks.length) meta.push("Aucun texte accessible dans cette fenêtre.");
      meta.push("Réponds uniquement à partir des blocs fournis ; s'ils sont absents, dis que le contenu n'est pas lisible.");
      const extra = meta.join("\n");
      const readText = blocks.map((b) => `[${b.id}] ${b.text}`).join("\n");
      const hash = hashSnapshot(JSON.stringify([windowId, lang, title, readText, extra]));
      const sample = blocks.slice(0, 4).map((b) => b.text.slice(0, 80));
      window.dispatchEvent(new CustomEvent("forma:link-read", { detail: { windowId, kind: "real", blocks: blocks.length, trusted: res.trusted, masked, reason: res.reason, app: win.app ?? "", sample } }));
      return { win, blocks, byId: new Map(), known: (id) => blocks.some((b) => b.id === id), provider: provider ?? { place: win.app }, extra, files: undefined, hash };
    }
    const read = collectBlocks(win.el), byId = new Map(read.blocks.map((b) => [b.id, b.el]));
    const blocks: SnapBlock[] = read.blocks.map((b) => ({ id: b.id, text: b.text, el: b.el }));
    const extra = provider?.read?.() || undefined;
    const hash = hashSnapshot(JSON.stringify([windowId, lang, title, provider?.place ?? "", read.text, extra ?? ""]));
    window.dispatchEvent(new CustomEvent("forma:link-read", { detail: { windowId, kind: "dom", blocks: blocks.length, trusted: true, masked: read.masked, reason: "dom" } }));
    return { win, blocks, byId, known: (id) => byId.has(id), provider, extra, files: provider?.files, hash };
  }, [windowId, title, lang]);
  const runQuery = useCallback(async (question: string, snap: Snapshot) => {
    if (!linkWindowById(windowId)) { reset(); return; }
    const seq = stateRef.current.seq + 1, a = actor();
    abort.current?.abort();
    const ac = new AbortController(); abort.current = ac;
    setState((s) => ({ ...s, question, status: "thinking", verdict: null, marks: s.marks.map((m) => ({ ...m, stale: true })), sel: 0, seq }));
    a?.setBase("think");
    let started = false;
    try {
      const full = await askLinkAgent(question, history.current, {
        title, blocks: snap.blocks.map((b) => `[${b.id}] ${b.text}`).join("\n"), ...(snap.provider?.place ? { place: snap.provider.place } : {}),
        ...(snap.extra ? { extra: snap.extra } : {}), ...(snap.files ? { files: snap.files } : {}),
      }, lang, (text) => {
        if (!linkWindowById(windowId)) { ac.abort(); reset(); return; }
        if (!started) { started = true; a?.setBase("work"); }
        const r = parseReperes(text, snap.known, false, MAX_MARKS);
        setState((s) => (s.seq !== seq ? s : { ...s, verdict: r.verdict, marks: r.marks.length ? liveMarksOf(snap, r) : s.marks }));
      }, ac.signal, "ask");
      if (ac.signal.aborted || !linkWindowById(windowId)) { if (!ac.signal.aborted) reset(); return; }
      const r = parseReperes(full, snap.known, true, MAX_MARKS);
      const marks = patchMarks(snap, r, full);
      if (ac.signal.aborted) return;
      if (!linkWindowById(windowId)) { reset(); return; }
      setState((s) => (s.seq !== seq ? s : { ...s, question, status: "ready", verdict: r.verdict, marks }));
      history.current = [...history.current, { role: "user" as const, content: question }, { role: "assistant" as const, content: replyForHistory(r) }].slice(-6);
      a?.setBase("idle"); a?.cue("wink");
    } catch (error) {
      if (ac.signal.aborted && (!(error instanceof AgentUnavailable) || abort.current !== ac)) return;
      if (!linkWindowById(windowId)) { reset(); return; }
      const isQuota = error instanceof AgentUnavailable && error.reason === "quota";
      setState((s) => (s.seq !== seq ? s : { ...s, status: "error", verdict: null, marks: [{ anchor: "win", form: "reponse", tone: "warn", title: isQuota ? t.quotaT : t.downT, body: isQuota ? t.quotaB : t.downB, action: { kind: "ask", label: t.retry }, el: snap.win.el, status: "open" }] }));
      a?.setBase("idle"); a?.cue("oops");
    } finally { if (abort.current === ac) abort.current = null; }
  }, [windowId, title, lang, reset, t]);
  const ask = useCallback(async (raw: string) => {
    const question = raw.trim();
    if (!question || stateRef.current.status === "thinking") return;
    const snap = await capture();
    if (!snap) {
      abort.current?.abort(); actor()?.setBase("idle");
      setState({ ...INITIAL, question, status: "error", seq: stateRef.current.seq + 1, marks: [{ anchor: "win", form: "reponse", tone: "warn", title: t.gone, body: "", el: null, status: "open" }] });
      return;
    }
    await runQuery(question, snap);
  }, [capture, runQuery, t]);
  // Clear stale marks only on a genuine page/folder navigation — never auto-scan on link, scroll, or navigation.
  useEffect(() => {
    let place = placeKey(providerOf(windowId)?.place ?? "");
    const placeWatch = window.setInterval(() => {
      const next = placeKey(providerOf(windowId)?.place ?? "");
      if (next !== place) { place = next; reset(); }
    }, 350);
    return () => { window.clearInterval(placeWatch); };
  }, [windowId, reset]);
  const select = useCallback((i: number) => {
    const n = stateRef.current.marks.length;
    if (!n) return;
    const next = ((i % n) + n) % n, el = stateRef.current.marks[next]?.el, win = linkWindowById(windowId)?.el;
    if (el && win && el !== win) reveal(el, win);
    setState((s) => ({ ...s, sel: next }));
  }, [windowId]);
  const act = useCallback((i: number) => {
    const s = stateRef.current, m = s.marks[i];
    if (!m?.action) return;
    if (m.action.kind === "ask") { void ask(s.status === "error" ? s.question : `${m.action.label} — ${m.title}`); return; }
    if (m.action.kind === "go") {
      const win = linkWindowById(windowId)?.el;
      if (m.el && win) reveal(m.el, win);
      if (m.el instanceof HTMLElement && m.el.matches("input, textarea, select, button, [tabindex]")) m.el.focus({ preventScroll: true });
      setState((cur) => ({ ...cur, pulse: cur.pulse + 1 }));
      patchMark(i, (x) => ({ ...x, status: "done" }));
      return;
    }
    if (m.action.kind === "draw") {
      const context = drawContext(windowId, title, m);
      window.dispatchEvent(new CustomEvent<LinkDrawDetail>(LINK_DRAW_EVENT, { detail: { brief: m.action.brief, context } }));
      patchMark(i, (x) => ({ ...x, status: "done" }));
      actor()?.cue("done");
      return;
    }
    const files = providerOf(windowId)?.files, p = m.patch;
    if (!files || !p) return;
    const current = files.read(p.proposal.path);
    const check = checkPatch(p.proposal, current, files.privatePaths);
    if (!check.ok || current === null) { patchMark(i, (x) => ({ ...x, note: { tone: "warn", text: lang === "fr" ? "Le fichier a changé : patch périmé." : "The file changed: patch is stale." } })); return; }
    files.write(p.proposal.path, check.next);
    patchMark(i, (x) => ({ ...x, status: "done", patch: { ...p, before: current }, note: undefined }));
    onApplied();
    actor()?.cue("done");
    // The verdict comes from the app itself (a dev server reloads), a beat after the save.
    timers.current.push(window.setTimeout(() => {
      const ok = files.verify?.(p.proposal.path) ?? null;
      if (ok !== null) patchMark(i, (x) => (x.status === "done" ? { ...x, note: { tone: ok ? "ok" : "warn", text: ok ? t.fixed : t.still } } : x));
    }, 900));
    // Then on to the next thing to do, if any.
    timers.current.push(window.setTimeout(() => {
      const next = stateRef.current.marks.findIndex((x, k) => k !== i && x.action && x.status === "open");
      if (next >= 0 && stateRef.current.sel === i) select(next);
    }, 1500));
  }, [ask, lang, onApplied, patchMark, select, t, title, windowId]);
  const undo = useCallback((i: number) => {
    const m = stateRef.current.marks[i], files = providerOf(windowId)?.files;
    if (!m) return;
    if (m.patch?.before !== undefined && files) files.write(m.patch.proposal.path, m.patch.before);
    patchMark(i, (x) => ({ ...x, status: "open", note: undefined }));
  }, [patchMark, windowId]);
  const clear = useCallback(() => { reset(); }, [reset]);
  return { state, ask, act, undo, select, clear };
}
