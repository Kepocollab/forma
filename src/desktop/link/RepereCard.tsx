/** What the card beside a linked window says: one repère. */
import { useEffect, useRef, type JSX } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, LayoutGrid, Lock, MessageCircle, PenLine, Undo2, X } from "lucide-react";
import { usePanelPresence } from "@/components/studio/Popup";
import { isEditableEventTarget } from "@/desktop/lasso/lassoEvents";
import { LiquidTime } from "@/openui/components/outils/temps/LiquidTime";
import { LinkCanvasSlot } from "./LinkCanvasSlot";
import { MENU_MODAL_SEL } from "./linkPerch";
import type { LiveMark } from "./useReperes";

const LABEL = {
  fr: { point: "Point clé", chiffre: "Chiffre", faire: "À faire", prive: "Privé", reponse: "Réponse", applied: "Appliqué", seen: "Vu", drawn: "Tracé", undo: "Annuler", prev: "Repère précédent", next: "Repère suivant", close: "Fermer" },
  en: { point: "Key point", chiffre: "Number", faire: "To do", prive: "Private", reponse: "Answer", applied: "Applied", seen: "Shown", drawn: "Drawn", undo: "Undo", prev: "Previous", next: "Next", close: "Close" },
};
type Lang = "fr" | "en";

export interface MarkCardProps {
  lang: Lang;
  mark: LiveMark;
  index: number;
  count: number;
  streaming?: boolean;
  canvasCode?: string;
  onStep: (d: number) => void;
  onAct: () => void;
  onUndo: () => void;
  onClose: () => void;
}

function NoteSlot({ note }: { note: LiveMark["note"] }): JSX.Element {
  const lastRef = useRef<NonNullable<LiveMark["note"]> | null>(note ?? null);
  if (note) lastRef.current = note;
  const open = Boolean(note);
  const present = usePanelPresence(open, 220);
  const shown = note ?? lastRef.current;
  useEffect(() => { if (!present) lastRef.current = null; }, [present]);
  return (
    <div className="rp-note-wrap" data-open={open ? "true" : "false"} aria-hidden={!open || undefined}>
      <div className="rp-note-inner">
        {present && shown ? <div className="rp-note" data-tone={shown.tone}>{shown.text}</div> : null}
      </div>
    </div>
  );
}

interface ActionSlotProps {
  done: boolean;
  kind: NonNullable<LiveMark["action"]>["kind"];
  label: string;
  doneLabel: string;
  undoLabel: string;
  icon: JSX.Element;
  onAct: () => void;
  onUndo: () => void;
}

function ActionSlot({ done, kind, label, doneLabel, undoLabel, icon, onAct, onUndo }: ActionSlotProps): JSX.Element {
  const isDone = done && kind !== "ask";
  const donePresent = usePanelPresence(isDone, 180);
  const ctaPresent = usePanelPresence(!isDone, 180);
  return (
    <div className="rp-acts">
      <div className="rp-acts-stack">
        {ctaPresent ? (
          <div className="rp-acts-pane" data-closing={isDone ? "true" : undefined} inert={isDone || undefined}>
            <button type="button" className="rp-act" onClick={onAct}>{icon}{label}</button>
          </div>
        ) : null}
        {donePresent ? (
          <div className="rp-acts-pane rp-acts-done" data-closing={!isDone ? "true" : undefined} inert={!isDone || undefined}>
            <span className="rp-done"><Check size={14} strokeWidth={2.4} aria-hidden="true" />{doneLabel}</span>
            {kind === "fix" ? <button type="button" className="rp-act" data-soft="" onClick={onUndo}><Undo2 size={14} strokeWidth={2} aria-hidden="true" />{undoLabel}</button> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function MarkCard({ lang, mark: m, index, count, streaming = false, canvasCode, onStep, onAct, onUndo, onClose }: MarkCardProps): JSX.Element {
  const t = LABEL[lang], done = m.status === "done";
  const tone = done ? "ok" : m.form === "prive" ? "point" : m.tone;
  const ActIcon = m.action?.kind === "fix" ? PenLine : m.action?.kind === "draw" ? LayoutGrid : m.action?.kind === "ask" ? MessageCircle : ArrowRight;
  const showBody = Boolean(m.body && m.body.trim().toLowerCase() !== m.title.trim().toLowerCase());
  const canAct = Boolean(m.action && (m.action.kind !== "fix" || (!streaming && m.patch)));
  const prevIndexRef = useRef(index);
  const dirRef = useRef<"next" | "prev" | undefined>(undefined);
  if (count <= 1) dirRef.current = undefined;
  if (index !== prevIndexRef.current) {
    const prev = prevIndexRef.current;
    if (count > 1 && prev === count - 1 && index === 0) dirRef.current = "next";
    else if (count > 1 && prev === 0 && index === count - 1) dirRef.current = "prev";
    else if (count > 1) dirRef.current = index > prev ? "next" : "prev";
    prevIndexRef.current = index;
  }
  const stepRef = useRef(onStep);
  stepRef.current = onStep;
  useEffect(() => {
    if (typeof window === "undefined" || count <= 1) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || isEditableEventTarget(e.target)) return;
      if (typeof document !== "undefined" && document.querySelector(MENU_MODAL_SEL)) return;
      if (typeof Element !== "undefined" && e.target instanceof Element && e.target.closest('[role="slider"], [role="spinbutton"], [role="listbox"], [role="combobox"], [role="menu"], [role="tablist"]')) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); stepRef.current(-1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); stepRef.current(1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [count]);
  return (
    <div className="rp-body" data-has-canvas={canvasCode ? "true" : undefined}>
      <div className="rp-k" data-tone={tone}>
        <span>{t[m.form]}</span>
        {count > 1 ? <>
          <em><LiquidTime text={String(index + 1)} running={false} done={false} />/<LiquidTime text={String(count)} running={false} done={false} /></em>
          <button type="button" className="rp-nav" aria-label={t.prev} onClick={() => onStep(-1)}><ChevronLeft size={15} strokeWidth={2} /></button>
          <button type="button" className="rp-nav" aria-label={t.next} onClick={() => onStep(1)}><ChevronRight size={15} strokeWidth={2} /></button>
        </> : null}
        <button type="button" className="rp-nav rp-close forma-close-x" data-testid="repere-close" aria-label={t.close} onClick={onClose}><X size={14} strokeWidth={2} /></button>
      </div>
      <div className="rp-step" key={index} data-dir={dirRef.current}>
        {m.big ? <div className="rp-big" data-tone={tone}>{m.big}</div> : null}
        <div className="rp-t">{m.title}</div>
        {m.form === "prive"
          ? <div className="rp-hatch"><Lock size={13} strokeWidth={1.8} aria-hidden="true" />{m.body}</div>
          : showBody ? <div className="rp-b">{m.body}</div> : null}
        {m.patch?.diff.length ? (
          <div className="rp-diff" data-applied={done ? "" : undefined}>
            {m.patch.diff.map((d, i) => (
              <div key={i} data-kind={d.kind}>{d.kind === "del" ? "− " : d.kind === "add" ? "+ " : "  "}{d.text}</div>
            ))}
          </div>
        ) : null}
        {m.facts?.length ? <div className="rp-facts">{m.facts.slice(0, 3).map(([v, l], i) => <div key={`${i}-${v}-${l}`}><b>{v}</b><span>{l}</span></div>)}</div> : null}
        {canAct && m.action ? (
          <ActionSlot
            done={done}
            kind={m.action.kind}
            label={m.action.label}
            doneLabel={m.action.kind === "fix" ? t.applied : m.action.kind === "draw" ? t.drawn : t.seen}
            undoLabel={t.undo}
            icon={<ActIcon size={14} strokeWidth={2} aria-hidden="true" />}
            onAct={onAct}
            onUndo={onUndo}
          />
        ) : null}
        <NoteSlot note={m.note} />
      </div>
      {canvasCode ? <LinkCanvasSlot code={canvasCode} lang={lang} streaming={streaming} title={m.title} onExpand={onClose} /> : null}
    </div>
  );
}
