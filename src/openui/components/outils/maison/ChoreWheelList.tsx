/* Chore checklist rows with SVG draw tick, liquid roving pill, and Escape-safe inline editing. */
import type { FocusEvent as ReactFocusEvent, JSX, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { RovingPill, type RovingHighlight } from "@/hooks/useRovingHighlight";
import type { SelectionModifiers } from "../cadre";

export interface ChoreListProps {
  readonly roving: RovingHighlight;
  readonly onPointerLeave: (e: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onFocusCapture: (e: ReactFocusEvent<HTMLDivElement>) => void;
  readonly assignments: readonly (readonly [string, string])[];
  readonly steps: number;
  readonly count: number;
  readonly doneSet: ReadonlySet<string>;
  readonly edit: { k: string; v: string; orig: string } | null;
  readonly setEdit: (next: { k: string; v: string; orig: string } | null) => void;
  readonly fr: boolean;
  readonly isSelected: (id: string) => boolean;
  readonly toggleSelect: (id: string, modifiers?: SelectionModifiers) => void;
  readonly onToggleDone: (chore: string, btn: HTMLButtonElement) => void;
  readonly onRenamePerson: (idx: number, next: string) => void;
  readonly onRenameChore: (choreIdx: number, prev: string, next: string) => void;
}

export function ChoreWheelList({
  roving, onPointerLeave, onFocusCapture, assignments, steps, count, doneSet,
  edit, setEdit, fr, isSelected, toggleSelect, onToggleDone, onRenamePerson, onRenameChore,
}: ChoreListProps): JSX.Element {
  return (
    <div
      ref={roving.containerRef}
      className="wh-list-host forma-roving-host"
      onPointerMove={roving.onPointerMove}
      onPointerLeave={onPointerLeave}
      onFocusCapture={onFocusCapture}
      onBlurCapture={roving.onBlurCapture}
    >
      <RovingPill style={roving.pillStyle} />
      <ul className="wh-list" data-ink data-no-drag="">
        {assignments.map(([person, chore], i) => {
          const rowId = `p:${person}`, done = doneSet.has(`${steps}:${chore}`);
          const choreIdx = (((i + steps) % count) + count) % count;
          const pKey = `p-${i}`, cKey = `c-${i}`;
          const closeOnKey = (e: ReactKeyboardEvent<HTMLInputElement>, onEsc: () => void) => {
            if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); }
            else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onEsc(); setEdit(null); e.currentTarget.blur(); }
          };
          return (
            <li
              key={`row-${i}`}
              className={done ? "is-done" : ""}
              data-selected={isSelected(rowId) ? "true" : undefined}
              onMouseDown={(e) => { if (e.button === 2 && !isSelected(rowId)) toggleSelect(rowId); }}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey) { e.preventDefault(); toggleSelect(rowId, e); return; }
                if (!(e.target as HTMLElement).closest(".wh-chk, input")) toggleSelect(rowId, e);
              }}
            >
              <button
                type="button"
                className="wh-chk"
                role="checkbox"
                aria-checked={done}
                aria-label={fr ? `${chore} faite` : `${chore} done`}
                onClick={(e) => { e.stopPropagation(); onToggleDone(chore, e.currentTarget); }}
              >
                <svg className="wh-chk-svg" viewBox="0 0 14 14" aria-hidden="true">
                  <path d="M3 7.2L5.8 10L11 4.2" pathLength={1} className={done ? "forma-tick-draw" : "forma-tick"} />
                </svg>
              </button>
              <span className="wh-edit-wrap wh-person-wrap" onClick={(e) => e.stopPropagation()}>
                <input
                  type="text" className="wh-edit-in wh-edit-p" maxLength={20}
                  aria-label={fr ? `Personne ${i + 1}` : `Person ${i + 1}`}
                  value={edit?.k === pKey ? edit.v : person}
                  onFocus={() => setEdit({ k: pKey, v: person, orig: person })}
                  onChange={(e) => { const v = e.target.value; setEdit({ k: pKey, v, orig: edit?.k === pKey ? edit.orig : person }); if (v.trim()) onRenamePerson(i, v.trim().slice(0, 20)); }}
                  onBlur={() => setEdit(null)}
                  onKeyDown={(e) => closeOnKey(e, () => { if (edit?.k === pKey) onRenamePerson(i, edit.orig); })}
                />
              </span>
              <span className="wh-edit-wrap wh-chore-wrap" onClick={(e) => e.stopPropagation()}>
                <input
                  type="text" className="wh-edit-in wh-edit-c" maxLength={24}
                  aria-label={fr ? `Corvée de ${person}` : `${person}'s chore`}
                  value={edit?.k === cKey ? edit.v : chore}
                  onFocus={() => setEdit({ k: cKey, v: chore, orig: chore })}
                  onChange={(e) => { const v = e.target.value; setEdit({ k: cKey, v, orig: edit?.k === cKey ? edit.orig : chore }); if (v.trim()) onRenameChore(choreIdx, chore, v.trim().slice(0, 24)); }}
                  onBlur={() => setEdit(null)}
                  onKeyDown={(e) => closeOnKey(e, () => { if (edit?.k === cKey) onRenameChore(choreIdx, chore, edit.orig); })}
                />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
