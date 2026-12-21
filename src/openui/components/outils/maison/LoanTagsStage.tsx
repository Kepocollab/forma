/* Hanging kraft loan tags stage & active/idle bar panes (extracted from LoanTags). */
import type { JSX, MouseEvent as ReactMouseEvent, MutableRefObject, RefObject } from "react";
import { LiquidTime } from "../temps/LiquidTime";
import { CopyMorphIcon } from "./maisonCopyMorph";
import { OVERDUE_DAYS, computeLoanTagTransform, type LoanEntry } from "./maisonHomeLogic";

export interface LoanTagsStageProps {
  readonly items: readonly LoanEntry[];
  readonly tagsRef: RefObject<HTMLDivElement | null>;
  readonly tagBtnRefs: MutableRefObject<Record<string, HTMLButtonElement | null>>;
  readonly compact: boolean;
  readonly tagW: number;
  readonly tagsWidth: number;
  readonly activeId: string | null;
  readonly droppingId: string | null;
  readonly fr: boolean;
  readonly isSelected: (id: string) => boolean;
  readonly onTagMouseDown: (id: string, button: number) => void;
  readonly onTagClick: (id: string, e: ReactMouseEvent<HTMLButtonElement>) => void;
}

export function LoanTagsStage({
  items, tagsRef, tagBtnRefs, compact, tagW, tagsWidth, activeId, droppingId, fr,
  isSelected, onTagMouseDown, onTagClick,
}: LoanTagsStageProps): JSX.Element {
  return (
    <div className="ln-stage">
      <svg className="ln-cord" viewBox="0 0 400 64" preserveAspectRatio="none" aria-hidden="true">
        <path d="M8 18Q200 58 392 18" data-sk />
        <circle cx="8" cy="18" r="3.5" /><circle cx="392" cy="18" r="3.5" />
      </svg>
      <div ref={tagsRef} className="ln-tags">
        {items.map((it, idx) => {
          const late = it.days > OVERDUE_DAYS && it.dir === "out";
          const selected = isSelected(it.id);
          const pressed = activeId === it.id || selected;
          return (
            <button
              key={it.id}
              ref={(el) => { tagBtnRefs.current[it.id] = el; }}
              type="button"
              data-no-drag=""
              className={`ln-tag ${late ? "is-late" : ""}${droppingId === it.id ? " is-dropping" : ""}`}
              aria-pressed={pressed}
              data-selected={selected ? "true" : undefined}
              style={compact ? undefined : { width: `${tagW}px`, transform: computeLoanTagTransform(idx, items.length, tagsWidth) }}
              onMouseDown={(e) => onTagMouseDown(it.id, e.button)}
              onClick={(e) => onTagClick(it.id, e)}
            >
              <span className="ln-card">
                <span className="ln-hole" aria-hidden="true" />
                <b>{it.item}</b>
                <span className="ln-who">{it.dir === "out" ? `→ ${it.person}` : `← ${fr ? "de" : "from"} ${it.person}`}</span>
                <span className="ln-days num">
                  <LiquidTime text={String(it.days)} running={false} done={false} /> {fr ? "j" : "d"}
                  {late ? (fr ? " · à relancer" : " · overdue") : ""}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface LoanBarInfoPanesProps {
  readonly fr: boolean;
  readonly activePresent: boolean;
  readonly activeOpen: boolean;
  readonly shownActive: LoanEntry | null;
  readonly remindPresent: boolean;
  readonly remindOpen: boolean;
  readonly shownRemind: LoanEntry | null;
  readonly copied: boolean;
  readonly idlePresent: boolean;
  readonly idleOpen: boolean;
  readonly outCount: number;
  readonly inCount: number;
  readonly onCopyReminder: (loan: LoanEntry) => void;
  readonly onMarkReturned: (id: string) => void;
  readonly onStartAdd: () => void;
}

export function LoanBarInfoPanes({
  fr, activePresent, activeOpen, shownActive, remindPresent, remindOpen, shownRemind,
  copied, idlePresent, idleOpen, outCount, inCount, onCopyReminder, onMarkReturned, onStartAdd,
}: LoanBarInfoPanesProps): JSX.Element {
  return (
    <>
      {activePresent && shownActive ? (
        <div className="ln-bar-pane" data-closing={!activeOpen || undefined} inert={!activeOpen || undefined}>
          <span className="ln-sum">
            <b>{shownActive.item}</b> · {shownActive.dir === "out" ? (fr ? `chez ${shownActive.person}` : `with ${shownActive.person}`) : (fr ? `à rendre à ${shownActive.person}` : `return to ${shownActive.person}`)} {fr ? "depuis " : "for "}<LiquidTime text={String(shownActive.days)} running={false} done={false} />{fr ? " j" : " d"}
          </span>
          {remindPresent && shownRemind ? (
            <button type="button" className="chip ln-remind" data-closing={!remindOpen || undefined} data-copied={copied ? "true" : undefined} inert={!remindOpen || undefined} onClick={() => onCopyReminder(shownRemind)}>
              <CopyMorphIcon /><span>{fr ? "Copier un rappel" : "Copy reminder"}</span>
            </button>
          ) : null}
          <button type="button" className="btn-primary ln-back" onClick={() => onMarkReturned(shownActive.id)}>{fr ? "Rendu" : "Returned"}</button>
        </div>
      ) : null}
      {idlePresent ? (
        <div className="ln-bar-pane" data-closing={!idleOpen || undefined} inert={!idleOpen || undefined}>
          <span className="ln-sum">
            <LiquidTime text={String(outCount)} running={false} done={false} />{fr ? ` prêté${outCount > 1 ? "s" : ""} · ` : " lent · "}<LiquidTime text={String(inCount)} running={false} done={false} />{fr ? ` emprunté${inCount > 1 ? "s" : ""}` : " borrowed"}
          </span>
          <button type="button" className="chip ln-add" onClick={onStartAdd}>{fr ? "+ Prêter quelque chose" : "+ Lend something"}</button>
        </div>
      ) : null}
    </>
  );
}
