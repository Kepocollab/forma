/* Shared CalendarPlanner helpers, pointer tracker & detail/add popover. */
import type { JSX, PointerEvent as ReactPointerEvent } from "react";
import { CAL_END_MIN, CAL_START_MIN, fmtHm, type CalDayMeta, type CalEvent } from "./workspaceLogic";

export const PX_PER_HR = 34;
export const PX_PER_MIN = PX_PER_HR / 60;
export const SLIDE_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
export const START_H = Math.floor(CAL_START_MIN / 60);
export const END_H = Math.ceil(CAL_END_MIN / 60);
export const HOURS = Array.from({ length: END_H - START_H + 1 }, (_, i) => START_H + i);
export const TIMELINE_H = ((CAL_END_MIN - CAL_START_MIN) / 60) * PX_PER_HR;
export const FALLBACK_DAY: CalDayMeta = {
  iso: "2026-12-15", shortFr: "Mar", shortEn: "Tue", num: 15,
  labelFr: "Mardi 15 déc.", labelEn: "Tuesday, Dec 15", isToday: true, nowMin: 645,
};

export const topFor = (start: number): number => (start - CAL_START_MIN) * PX_PER_MIN + 1;
export const heightFor = (dur: number): number => Math.max(20, dur * PX_PER_MIN - 2);

export type PopState =
  | { readonly mode: "event"; readonly id: string }
  | { readonly mode: "add"; readonly start: number; readonly maxDur: number };

export type PopView =
  | { readonly mode: "event"; readonly ev: CalEvent }
  | { readonly mode: "add"; readonly start: number; readonly maxDur: number };

export function placePill(el: HTMLDivElement | null, btn: HTMLButtonElement | null, show = true): void {
  if (!el || !btn) return;
  el.style.width = `${btn.offsetWidth}px`;
  el.style.transform = `translate3d(${btn.offsetLeft - 3}px, 0, 0)`;
  if (show) el.style.opacity = "1";
}

export function trackVertical(
  e: ReactPointerEvent<HTMLElement>,
  handle: HTMLElement | null,
  onMove: (dy: number) => void,
  onEnd: () => void,
): () => void {
  const y0 = e.clientY;
  const target = handle ?? e.currentTarget;
  let done = false;
  try { target.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
  const move = (me: PointerEvent) => { if (!done) onMove(me.clientY - y0); };
  const cleanup = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    window.removeEventListener("blur", finish);
    try {
      if (target.hasPointerCapture?.(e.pointerId)) target.releasePointerCapture(e.pointerId);
    } catch { /* noop */ }
  };
  const finish = () => {
    if (done) return;
    done = true;
    cleanup();
    onEnd();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
  window.addEventListener("blur", finish);
  return () => {
    if (done) return;
    done = true;
    cleanup();
  };
}

interface CalendarPopProps {
  readonly popOpen: boolean;
  readonly shownEv: CalEvent | null;
  readonly shownAdd: { readonly mode: "add"; readonly start: number; readonly maxDur: number } | null;
  readonly addTitle: string;
  readonly fr: boolean;
  readonly onAddTitle: (value: string) => void;
  readonly onClose: () => void;
  readonly onCloseAdd: () => void;
  readonly onAddSubmit: (start: number, maxDur: number, title: string) => void;
  readonly onOpenMeet: (ev: CalEvent, msg: string) => void;
  readonly onNudge: (ev: CalEvent, dS: number, dD: number) => void;
  readonly onRemove: (ev: CalEvent) => void;
}

export function CalendarPop({
  popOpen, shownEv, shownAdd, addTitle, fr, onAddTitle, onClose, onCloseAdd, onAddSubmit, onOpenMeet, onNudge, onRemove,
}: CalendarPopProps): JSX.Element {
  return (
    <div className="ws-cal-pop" data-no-drag="true" data-open={popOpen ? "true" : "false"} aria-hidden={!popOpen} aria-live="polite">
      {shownEv ? (
        <>
          <div className="ws-cal-pop-head">
            <div>
              <div className="ws-cal-pop-title">{shownEv.title}</div>
              <div className="ws-cal-pop-time num">{fmtHm(shownEv.start)} – {fmtHm(shownEv.start + shownEv.dur)} · {shownEv.meta}</div>
            </div>
            <button type="button" className="ws-cal-pop-close" aria-label={fr ? "Fermer" : "Close"} onClick={onClose}>×</button>
          </div>
          <div className="ws-cal-pop-note">{shownEv.note}</div>
          <div className="ws-cal-pop-acts">
            {shownEv.visio ? (
              <button type="button" className="ws-mini-pill done" onClick={() => { onClose(); onOpenMeet(shownEv, fr ? `Visio ouverte · ${shownEv.title}` : `Meeting opened · ${shownEv.title}`); }}>Meet ↗</button>
            ) : null}
            <button type="button" className="ws-mini-pill" title={fr ? "Décaler de 30 min" : "Shift 30 min later"} onClick={() => onNudge(shownEv, 30, 0)}>+30 min</button>
            <button type="button" className="ws-mini-pill" title={fr ? "Prolonger de 15 min" : "Extend by 15 min"} onClick={() => onNudge(shownEv, 0, 15)}>+15 min</button>
            <button type="button" className="ws-mini-pill" onClick={() => onRemove(shownEv)}>{fr ? "Retirer" : "Remove"}</button>
          </div>
        </>
      ) : shownAdd ? (
        <>
          <div className="ws-cal-pop-head">
            <div>
              <div className="ws-cal-pop-title">{fr ? "Bloquer ce créneau" : "Block this slot"}</div>
              <div className="ws-cal-pop-time num" style={{ color: "var(--ws-forest)" }}>{fmtHm(shownAdd.start)} – {fmtHm(shownAdd.start + Math.min(60, shownAdd.maxDur))}</div>
            </div>
            <button type="button" className="ws-cal-pop-close" aria-label={fr ? "Fermer" : "Close"} onClick={onCloseAdd}>×</button>
          </div>
          <form className="ws-cal-add-row" onSubmit={(e) => { e.preventDefault(); const title = addTitle.trim(); if (title) onAddSubmit(shownAdd.start, shownAdd.maxDur, title); }}>
            <input className="ws-cal-add-in forma-field-flat" value={addTitle} onChange={(e) => onAddTitle(e.target.value)} maxLength={60} autoComplete="off" autoFocus={popOpen} aria-label={fr ? "Titre du rendez-vous" : "Event title"} placeholder={fr ? "Titre du rendez-vous… (Entrée)" : "Event title… (Enter)"} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onCloseAdd(); } }} />
            <button type="submit" className="ws-mini-pill done ws-cal-add-btn">{fr ? "Ajouter" : "Add"}</button>
          </form>
        </>
      ) : null}
    </div>
  );
}
