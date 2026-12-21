/* 01 · GmailStack — pile d’enveloppes persistante, lettre 3D, réponse 1 ligne, état synchronisé. */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import "@/styles/outils-workspace.css";
import { GmailIcon } from "@/components/studio/GoogleBrandIcons";
import { usePanelPresence } from "@/components/studio/Popup";
import { useFormaHost } from "@/openui/hostContext";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { fetchGoogleGmail, subscribeGoogleScope } from "@/engine/googleBridgeClient";
import { OutilFrame } from "../cadre/OutilFrame";
import { loadLastToolState, saveLastToolState } from "../cadre/outilBudgetStore";
import { EASE, anim, emitOutilToast, prefersReduced } from "../cadre/outilKit";
import { DEFAULT_GMAIL_STATE, GmailLoadingCard, LABELS, coerceGmailState, excerpt } from "./gmailSub";
import { buildGmailItems, buildGmailLiveQuery, formatGmailCopy, mapLiveGmailMessages, reorderGmailStack, type GmailFilter, type GmailItem, type GmailPersistedState, type WorkspaceLang } from "./workspaceLogic";

const schema = z.object({
  filter: z.enum(["inbox", "unread", "archive", "trash", "spam", "all"]).default("inbox"), query: z.string().default(""),
  state: reactive(z.string()), lang: z.enum(["fr", "en"]).optional(),
});
const BODY_CLAMP: CSSProperties = { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 3, overflow: "hidden" };
const FIT_BOX: CSSProperties = { maxWidth: 368, marginLeft: "auto", marginRight: "auto" };

export const GmailStack = defineComponent({
  name: "GmailStack",
  description: 'Interactive Gmail envelope stack with 3D flap open, one-line reply, handled/shuffle/undo controls, filters (inbox, unread, archive, trash, spam, all) and accent-folded query search. Pass filter, query, $state bound to "", and lang ("fr" | "en").',
  props: schema,
  component: ({ props, bindSource }) => {
    const field = useStateField("state", props.state), host = useFormaHost();
    const lang: WorkspaceLang = props.lang ?? host?.lang ?? "en", fr = lang === "fr";
    const seedFilter: GmailFilter = props.filter;
    const seedQuery = props.query ?? "";
    const explicitSeed = seedFilter !== "inbox" || seedQuery.trim().length > 0;
    const seedKey = `${seedFilter}::${seedQuery}`;
    const [model, setModel] = useState<GmailPersistedState>(() => {
      const base = coerceGmailState(field.value) ?? coerceGmailState(loadLastToolState<unknown>("gmail")) ?? DEFAULT_GMAIL_STATE;
      return explicitSeed ? { ...base, filter: seedFilter, query: seedQuery } : base;
    });
    const [open, setOpen] = useState(false);
    const [reply, setReply] = useState("");
    const [liveOn, setLiveOn] = useState(false);
    const [liveItems, setLiveItems] = useState<readonly GmailItem[] | null>(null);
    const [liveTick, setLiveTick] = useState(0);
    const modelRef = useRef(model); modelRef.current = model;
    const openRef = useRef(open); openRef.current = open;
    const lastSavedRef = useRef(""); const lastSeedRef = useRef(seedKey);
    const busyRef = useRef(false); const mountedRef = useRef(true);
    const stageRef = useRef<HTMLDivElement | null>(null); const frontRef = useRef<HTMLDivElement | null>(null);
    const b2Ref = useRef<HTMLDivElement | null>(null); const replyRef = useRef<HTMLInputElement | null>(null);
    const clickCleanupRef = useRef<(() => void) | null>(null);

    useEffect(() => subscribeGoogleScope("gmail", (on) => { setLiveOn(on); setLiveTick((n) => n + 1); }), []);
    useEffect(() => {
      if (!liveOn) { setLiveItems(null); return; }
      setLiveItems(null);
      let alive = true; const ac = new AbortController();
      void fetchGoogleGmail(buildGmailLiveQuery(model.filter, model.query), ac.signal)
        .then((res) => { if (alive && !ac.signal.aborted) setLiveItems(res ? mapLiveGmailMessages(res.messages, lang) : []); })
        .catch(() => { if (alive && !ac.signal.aborted) setLiveItems([]); });
      return () => { alive = false; ac.abort(); };
    }, [liveOn, model.filter, model.query, lang, liveTick]);

    const isLoading = liveOn && liveItems === null;
    const baseItems = liveOn ? (liveItems ?? []) : buildGmailItems(model.filter, model.query, lang);
    const baseItemsRef = useRef(baseItems); baseItemsRef.current = baseItems;
    const stack = reorderGmailStack(baseItems, model.archivedIds, model.order);
    const topMail: GmailItem | undefined = stack[0];
    const topId = topMail?.id ?? "";
    const stackRef = useRef(stack); stackRef.current = stack;
    const topMailRef = useRef(topMail); topMailRef.current = topMail;
    const prevTopRef = useRef(topId);

    const commit = useCallback((next: GmailPersistedState) => {
      modelRef.current = next; setModel(next);
      const serialized = JSON.stringify(next);
      lastSavedRef.current = serialized; field.setValue(serialized); saveLastToolState("gmail", next);
    }, [field]);

    useEffect(() => {
      if (typeof field.value !== "string" || !field.value.trim().startsWith("{") || field.value === lastSavedRef.current) return;
      const parsed = coerceGmailState(field.value);
      if (!parsed) return;
      lastSavedRef.current = field.value;
      const next = explicitSeed ? { ...parsed, filter: seedFilter, query: seedQuery } : parsed;
      modelRef.current = next; setModel(next);
    }, [field.value, explicitSeed, seedFilter, seedQuery]);
    useEffect(() => {
      if (seedKey === lastSeedRef.current) return;
      lastSeedRef.current = seedKey;
      const cur = modelRef.current;
      if (cur.filter === seedFilter && cur.query === seedQuery) return;
      commit({ order: [], archivedIds: cur.archivedIds, filter: seedFilter, query: seedQuery });
      setOpen(false);
    }, [seedKey, seedFilter, seedQuery, commit]);
    useEffect(() => {
      if (prevTopRef.current === topId) return;
      prevTopRef.current = topId; setReply(""); setOpen(false);
    }, [topId]);
    useEffect(() => {
      if (!open) { replyRef.current?.blur(); return; }
      const timer = window.setTimeout(() => { if (!busyRef.current && openRef.current) replyRef.current?.focus({ preventScroll: true }); }, prefersReduced() ? 0 : 280);
      const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
      window.addEventListener("keydown", onKey, true);
      return () => { window.clearTimeout(timer); window.removeEventListener("keydown", onKey, true); };
    }, [open]);
    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false; clickCleanupRef.current?.(); clickCleanupRef.current = null;
        frontRef.current?.getAnimations?.().forEach((a) => a.cancel());
        stageRef.current?.querySelectorAll(".ws-env-ghost").forEach((g) => g.remove());
      };
    }, []);

    const finishArchive = useCallback((message: string) => {
      const top = topMailRef.current;
      if (!top) { busyRef.current = false; return; }
      const cur = modelRef.current;
      const next: GmailPersistedState = { ...cur, archivedIds: cur.archivedIds.includes(top.id) ? cur.archivedIds : [...cur.archivedIds, top.id] };
      if (frontRef.current) { frontRef.current.style.transform = ""; frontRef.current.style.opacity = ""; }
      setOpen(false); setReply("");
      flushSync(() => commit(next));
      busyRef.current = false; emitOutilToast(message);
    }, [commit]);

    const archiveTop = useCallback((message: string) => {
      if (busyRef.current || !topMailRef.current) return;
      busyRef.current = true;
      const run = () => {
        const front = frontRef.current;
        if (!topMailRef.current) { busyRef.current = false; return; }
        setOpen(false);
        const fromTf = front?.style.transform || "translate3d(0,0,0) rotate(0deg)";
        const kf = [{ transform: fromTf, opacity: 1 }, { transform: "translate3d(210px,-28px,0) rotate(13deg) scale(0.94)", opacity: 0 }];
        const a = front ? anim(front, kf, { duration: 300, easing: EASE.settle }) : null;
        if (a) { a.onfinish = () => finishArchive(message); a.oncancel = () => { busyRef.current = false; }; } else finishArchive(message);
      };
      if (openRef.current) { setOpen(false); window.setTimeout(() => { if (mountedRef.current) run(); else busyRef.current = false; }, prefersReduced() ? 0 : 260); } else run();
    }, [finishArchive]);

    const shuffleNext = useCallback(() => {
      if (busyRef.current || stackRef.current.length < 2) return;
      busyRef.current = true;
      const run = () => {
        const front = frontRef.current, stage = stageRef.current, cur = modelRef.current, currentStack = stackRef.current;
        const first = currentStack[0];
        if (!first || !front || !stage) { busyRef.current = false; return; }
        const visibleIds = new Set(currentStack.map((item) => item.id));
        const nextOrder = [...currentStack.slice(1).map((item) => item.id), first.id, ...cur.order.filter((id) => !visibleIds.has(id))];
        if (prefersReduced()) { busyRef.current = false; flushSync(() => commit({ ...cur, order: nextOrder })); return; }
        const ghost = front.cloneNode(true) as HTMLElement;
        ghost.removeAttribute("id"); ghost.removeAttribute("data-sk"); ghost.classList.add("ws-env-ghost");
        ghost.style.zIndex = "10"; ghost.style.transition = "none"; stage.append(ghost);
        flushSync(() => commit({ ...cur, order: nextOrder }));
        anim(front, [{ transform: "translate3d(7px, 4px, 0) rotate(1.8deg) scale(0.985)", opacity: 0.9 }, { transform: "translate3d(0, 0, 0) rotate(0deg) scale(1)", opacity: 1 }], { duration: 340, easing: EASE.settle });
        anim(b2Ref.current, [{ transform: "translate3d(-7px, 7px, 0) rotate(-2.2deg)", opacity: 0.76 }, { transform: "translate3d(7px, 4px, 0) rotate(1.8deg)", opacity: 0.92 }], { duration: 300, easing: EASE.settle });
        const finish = () => { ghost.remove(); busyRef.current = false; };
        const a1 = anim(ghost, [{ transform: "translate3d(0,0,0) rotate(0deg) scale(1)", opacity: 1 }, { transform: "translate3d(-46px,-74px,0) rotate(-6.5deg) scale(0.97)", opacity: 1 }], { duration: 220, easing: EASE.settle, fill: "forwards" });
        if (!a1) { finish(); return; }
        a1.onfinish = () => {
          ghost.style.zIndex = "0";
          const a2 = anim(ghost, [{ transform: "translate3d(-46px,-74px,0) rotate(-6.5deg) scale(0.97)", opacity: 1 }, { transform: "translate3d(-7px,7px,0) rotate(-2.2deg) scale(0.98)", opacity: 0.76 }], { duration: 280, easing: EASE.settle, fill: "forwards" });
          if (a2) { a2.onfinish = finish; a2.oncancel = finish; } else finish();
        };
        a1.oncancel = finish;
      };
      if (openRef.current) { setOpen(false); window.setTimeout(() => { if (mountedRef.current) run(); else busyRef.current = false; }, prefersReduced() ? 0 : 360); } else run();
    }, [commit]);

    const restoreLast = useCallback(() => {
      if (busyRef.current) return;
      const cur = modelRef.current, lastId = cur.archivedIds[cur.archivedIds.length - 1];
      if (!lastId) return;
      const inView = baseItemsRef.current.some((item) => item.id === lastId);
      const next: GmailPersistedState = { order: [lastId, ...cur.order.filter((id) => id !== lastId)], archivedIds: cur.archivedIds.slice(0, -1), filter: inView ? cur.filter : "inbox", query: inView ? cur.query : "" };
      setOpen(false); setReply("");
      flushSync(() => commit(next));
      anim(frontRef.current, [{ transform: "translate3d(140px,-18px,0) rotate(9deg) scale(0.95)", opacity: 0 }, { transform: "translate3d(0,0,0) rotate(0deg) scale(1)", opacity: 1 }], { duration: 320, easing: EASE.settle });
    }, [commit]);

    const resetFilters = useCallback(() => { commit({ order: [], archivedIds: modelRef.current.archivedIds, filter: "inbox", query: "" }); setOpen(false); }, [commit]);
    const showAll = useCallback(() => { commit({ ...DEFAULT_GMAIL_STATE }); setOpen(false); }, [commit]);

    const onFrontPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
      clickCleanupRef.current?.(); clickCleanupRef.current = null;
      if (e.button !== 0 || busyRef.current || stackRef.current.length === 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, button, form, a, [data-no-drag]")) return;
      const pointerId = e.pointerId, x0 = e.clientX, y0 = e.clientY;
      const cleanup = () => { window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onCancel); clickCleanupRef.current = null; };
      const onCancel = () => cleanup();
      const onUp = (ev: PointerEvent) => {
        cleanup();
        if (ev.pointerId !== pointerId) return;
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6 && !busyRef.current) setOpen((prev) => !prev);
      };
      clickCleanupRef.current = cleanup;
      window.addEventListener("pointerup", onUp); window.addEventListener("pointercancel", onCancel);
    };
    const onReplySubmit = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!reply.trim() || !topMailRef.current) return;
      setReply(""); archiveTop(fr ? "Réponse envoyée" : "Reply sent");
    };

    const trimmedQuery = model.query.trim();
    const hasFilter = model.filter !== "inbox" || trimmedQuery.length > 0;
    const filterText = fr ? LABELS[model.filter][0] : LABELS[model.filter][1];
    const chipText = model.filter !== "inbox" && trimmedQuery ? `${filterText} · "${trimmedQuery}"` : trimmedQuery ? `"${trimmedQuery}"` : filterText;
    const active = stack.length > 0;
    const hasArchived = model.archivedIds.length > 0;
    const attachText = topMail?.attachment ?? "";
    const lastChipRef = useRef(chipText); if (hasFilter) lastChipRef.current = chipText;
    const lastAttachRef = useRef(attachText); if (attachText) lastAttachRef.current = attachText;
    const loadingPresent = usePanelPresence(isLoading, 180);
    const filterPresent = usePanelPresence(hasFilter, 170);
    const undoPresent = usePanelPresence(hasArchived, 170);
    const attachPresent = usePanelPresence(Boolean(attachText), 170);
    const emptyRestorePresent = usePanelPresence(!isLoading && !active && hasArchived, 170);
    const emptyShowAllPresent = usePanelPresence(!isLoading && !active, 170);
    const collapsed = isLoading ? (fr ? "Chargement…" : "Loading…") : topMail ? `${topMail.from} · ${topMail.subject}` : (fr ? "Pile vide" : "Inbox clear");

    return (
      <OutilFrame toolId="gmail" title="Gmail" ink="verm" selectedText={formatGmailCopy(topMail, lang)} collapsedLabel={collapsed}>
        <div ref={stageRef} {...(bindSource ? bindSource() : {})} className="obj ws-env-stage" data-open={open ? "true" : "false"} data-loading={isLoading ? "true" : "false"} data-empty={!isLoading && !active ? "true" : "false"} data-testid="outil-gmail-stack" data-sk-nocontour="true">
          <div ref={b2Ref} className={`ws-env-back b2${isLoading || stack.length < 3 ? " is-hidden" : ""}`} style={FIT_BOX} aria-hidden="true" />
          <div className={`ws-env-back b1${isLoading || stack.length < 2 ? " is-hidden" : ""}`} style={FIT_BOX} aria-hidden="true" />
          <div ref={frontRef} className="ws-env-front" style={FIT_BOX} data-open={open ? "true" : "false"} data-sk="contour" onPointerDown={onFrontPointerDown}>
            <div className="ws-env-inside" />
            <div className="ws-env-flap-persp"><div className="ws-env-flap">
              <svg viewBox="0 0 376 118" preserveAspectRatio="none" aria-hidden="true"><path d="M0,14 Q0,0 14,0 H362 Q376,0 376,14 L188,112 Z" fill="var(--ws-paper-2, var(--paper))" stroke="var(--line, currentColor)" strokeWidth="1.1" /></svg>
            </div></div>
            <div className="ws-env-letter" data-no-drag="true" aria-hidden={!open ? true : undefined}>
              {topMail ? (<>
                <div>
                  <div className="ws-env-letter-head"><span className="ws-env-letter-from">{topMail.from}</span><span className="ws-env-letter-time num">{topMail.time}</span></div>
                  <div className="ws-env-letter-subj">{topMail.subject}</div>
                  <div className="ws-env-letter-body" style={BODY_CLAMP}>{excerpt(topMail.body)}</div>
                  {attachPresent && lastAttachRef.current ? (
                    <div className="ws-env-attach-chip ws-presence-pop" data-closing={!attachText ? "true" : undefined}>
                      <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m11.5 4.5-5.6 5.6a1.5 1.5 0 0 0 2.1 2.1l5.6-5.6a3 3 0 0 0-4.2-4.2L3.8 8a4.5 4.5 0 0 0 6.4 6.4l4.3-4.3" /></svg>
                      <span>{attachText || lastAttachRef.current}</span>
                    </div>
                  ) : null}
                </div>
                <form className="ws-env-reply-row" onSubmit={onReplySubmit}>
                  <input ref={replyRef} className="ws-env-reply-in forma-field-flat" tabIndex={open ? 0 : -1} value={reply} onChange={(e) => setReply(e.target.value)} placeholder={fr ? "Répondre en 1 ligne… (Entrée)" : "Reply in one line… (Enter)"} autoComplete="off" aria-label={fr ? "Répondre à l’e-mail" : "Reply to email"} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setOpen(false); } }} />
                  <button type="submit" className="ws-env-send-b" tabIndex={open ? 0 : -1}>{fr ? "Envoyer" : "Send"}</button>
                </form>
              </>) : null}
            </div>
            <div className="ws-env-pocket">
              <svg viewBox="0 0 376 262" preserveAspectRatio="none" aria-hidden="true">
                <path d="M0,16 L188,132 L376,16 L376,262 L0,262 Z" fill="var(--ws-paper, var(--paper))" />
                <path d="M0,262 L140,148 M376,262 L236,148" stroke="var(--line, currentColor)" strokeWidth="1.2" fill="none" />
              </svg>
            </div>
            <div className="ws-env-stamp" aria-hidden="true"><GmailIcon size={20} /></div>
            <div className="ws-env-seal num" aria-hidden={open}><LiquidValue text={String(stack.length)} /></div>
            <div className="ws-env-face-info">
              <div className="ws-env-face-from"><span>{topMail?.from ?? ""}</span><span className="num">{topMail?.time ?? ""}</span></div>
              <div className="ws-env-face-subj">{topMail?.subject ?? ""}</div>
            </div>
          </div>
          {loadingPresent ? <GmailLoadingCard closing={!isLoading} label={fr ? "Chargement…" : "Loading…"} /> : null}
          <div className="ws-env-dock" data-no-drag="true" aria-hidden={!active || isLoading ? true : undefined}>
            {filterPresent ? <button type="button" className="ws-mini-pill ws-filter-chip ws-presence-pop" data-closing={!hasFilter ? "true" : undefined} tabIndex={active && !isLoading ? 0 : -1} onClick={resetFilters} aria-label={fr ? "Retirer le filtre" : "Clear filter"}><span className="ws-filter-chip-lbl">{hasFilter ? chipText : lastChipRef.current}</span><span aria-hidden="true">×</span></button> : null}
            <button type="button" className="ws-mini-pill done" tabIndex={active && !isLoading ? 0 : -1} onClick={() => archiveTop(fr ? "Courrier traité ✓" : "Handled ✓")}>{fr ? "Traité ✓" : "Done ✓"}</button>
            <button type="button" className="ws-mini-pill" tabIndex={active && !isLoading ? 0 : -1} onClick={shuffleNext}>{fr ? "Suivant →" : "Next →"}</button>
            {undoPresent ? <button type="button" className="ws-mini-pill ws-presence-pop" data-closing={!hasArchived ? "true" : undefined} tabIndex={active && !isLoading ? 0 : -1} onClick={restoreLast}>{fr ? "Annuler" : "Undo"}</button> : null}
          </div>
          <div className="ws-env-empty" style={FIT_BOX} aria-hidden={active || isLoading ? true : undefined}>
            <GmailIcon size={28} />
            <strong>{fr ? "Pile vide" : "Inbox clear"}</strong>
            {emptyRestorePresent ? <button type="button" className="ws-mini-pill ws-presence-pop" data-closing={isLoading || active || !hasArchived ? "true" : undefined} onClick={restoreLast}>{fr ? "Remettre le dernier" : "Restore last"}</button> : null}
            {emptyShowAllPresent ? <button type="button" className="ws-mini-pill ws-presence-pop" data-closing={isLoading || active ? "true" : undefined} onClick={showAll}>{fr ? "Tout afficher" : "Show all"}</button> : null}
          </div>
        </div>
      </OutilFrame>
    );
  },
});
