/* Scrollable grouped rows, header count cross-fade, and footer actions for ShoppingList. */
import { useRef, type JSX, type MouseEvent, type MutableRefObject } from "react";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, type RovingHighlight } from "@/hooks/useRovingHighlight";
import { LiquidTime } from "../temps/LiquidTime";
import type { SelectionModifiers } from "../cadre";
import { CopyMorphIcon } from "./maisonCopyMorph";
import { aisleLabel, type ShoppingCategory, type ShoppingItem } from "./maisonShoppingLogic";

export interface ShoppingGroup {
  readonly cat: ShoppingCategory;
  readonly rows: readonly ShoppingItem[];
}

export interface ShoppingListRowsProps {
  readonly bodyRef: MutableRefObject<HTMLDivElement | null>;
  readonly roving: RovingHighlight;
  readonly grouped: readonly ShoppingGroup[];
  readonly lang: "fr" | "en";
  readonly removingIds: readonly string[];
  readonly isSelected: (id: string) => boolean;
  readonly toggleSelect: (id: string, modifiers?: SelectionModifiers) => void;
  readonly toggleItem: (id: string) => void;
  readonly stepQty: (id: string, delta: number, e: MouseEvent<HTMLButtonElement>) => void;
  readonly removeItem: (id: string, e: MouseEvent<HTMLButtonElement>) => void;
}

export function ShoppingListRows({
  bodyRef, roving, grouped, lang, removingIds, isSelected, toggleSelect, toggleItem, stepQty, removeItem,
}: ShoppingListRowsProps): JSX.Element {
  const fr = lang === "fr";
  return (
    <div
      ref={(el) => { bodyRef.current = el; roving.containerRef.current = el; }}
      className="cl-body forma-roving-host"
      data-ink
      onPointerMove={roving.onPointerMove}
      onPointerLeave={roving.onPointerLeave}
      onFocusCapture={roving.onFocusCapture}
      onBlurCapture={roving.onBlurCapture}
    >
      <RovingPill style={roving.pillStyle} />
      {grouped.map((g) => (
        <div key={g.cat}>
          <div className="cl-sec" data-flip-id={`sec:${g.cat}`} data-c={g.cat}>{aisleLabel(g.cat, lang)}</div>
          {g.rows.map((it) => (
            <div
              key={it.id}
              data-item-id={it.id}
              data-flip-id={`it:${it.id}`}
              data-selected={isSelected(it.id) ? "true" : undefined}
              className={`cl-it${it.done ? " is-done" : ""}${removingIds.includes(it.id) ? " is-removing" : ""}`}
              onMouseDown={(e) => { if (e.button === 2 && !isSelected(it.id)) toggleSelect(it.id); }}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey) { e.preventDefault(); toggleSelect(it.id, e); return; }
                if (!(e.target as HTMLElement).closest(".cl-tick, .cl-b")) toggleSelect(it.id, e);
              }}
            >
              <button
                type="button"
                className="cl-tick"
                role="checkbox"
                aria-checked={it.done}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) { e.preventDefault(); toggleSelect(it.id, e); return; }
                  e.stopPropagation();
                  toggleItem(it.id);
                }}
              >
                <span className="cl-n">{it.name}</span>
              </button>
              {it.src ? <span className="cl-src">{it.src}</span> : null}
              <span className="cl-qty">
                <button type="button" className="cl-b" aria-label={fr ? "Un de moins" : "One less"} onClick={(e) => stepQty(it.id, -1, e)}>−</button>
                <b className="num"><LiquidTime text={`×${it.q}`} running={false} done={false} /></b>
                <button type="button" className="cl-b" aria-label={fr ? "Un de plus" : "One more"} onClick={(e) => stepQty(it.id, 1, e)}>+</button>
                <button type="button" className="cl-b cl-x" aria-label={fr ? `Retirer ${it.name}` : `Remove ${it.name}`} onClick={(e) => removeItem(it.id, e)}>×</button>
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export interface ShoppingListHeaderProps {
  readonly showTitle: boolean;
  readonly title: string;
  readonly leftCount: number;
  readonly countLabel: string;
  readonly fr: boolean;
}

export function ShoppingListHeader({ showTitle, title, leftCount, countLabel, fr }: ShoppingListHeaderProps): JSX.Element {
  const lastLeftRef = useRef(leftCount > 0 ? leftCount : 1);
  if (leftCount > 0) lastLeftRef.current = leftCount;
  const leftPresent = usePanelPresence(leftCount > 0, 170);
  const allPickedPresent = usePanelPresence(leftCount === 0, 170);
  return (
    <div className="cl-head">
      {showTitle ? <span className="ttl">{title}</span> : <span />}
      <span className="cl-count num" data-ink aria-label={countLabel}>
        {leftPresent ? (
          <span className="cl-count-pane" data-closing={leftCount === 0 || undefined} aria-hidden={leftCount === 0 || undefined}>
            <LiquidTime text={String(leftCount > 0 ? leftCount : lastLeftRef.current)} running={false} done={false} />
            <span className="cl-count-lbl" aria-hidden="true">{"\u00A0"}{fr ? "à prendre" : "left"}</span>
          </span>
        ) : null}
        {allPickedPresent ? (
          <span className="cl-count-pane" data-closing={leftCount > 0 || undefined} aria-hidden={leftCount > 0 || undefined}>
            <span className="cl-count-lbl">{fr ? "Tout est pris" : "All picked"}</span>
          </span>
        ) : null}
      </span>
    </div>
  );
}

export interface ShoppingListFooterProps {
  readonly doneCount: number;
  readonly fr: boolean;
  readonly copied: boolean;
  readonly onClearDone: () => void;
  readonly onCopy: () => void;
}

export function ShoppingListFooter({ doneCount, fr, copied, onClearDone, onCopy }: ShoppingListFooterProps): JSX.Element {
  const lastDoneRef = useRef(doneCount > 0 ? doneCount : 1);
  if (doneCount > 0) lastDoneRef.current = doneCount;
  const clearPresent = usePanelPresence(doneCount > 0, 170);
  const shown = doneCount > 0 ? doneCount : lastDoneRef.current;
  return (
    <div className="cl-foot" data-no-drag="">
      {clearPresent ? (
        <button type="button" className="link cl-clear" data-closing={doneCount === 0 || undefined} inert={doneCount === 0} onClick={onClearDone}>
          {fr ? <>Retirer les cochés (<LiquidTime text={String(shown)} running={false} done={false} />)</> : <>Clear checked (<LiquidTime text={String(shown)} running={false} done={false} />)</>}
        </button>
      ) : null}
      <button type="button" className="outil-util-btn" data-testid="shopping-copy-summary" data-copied={copied ? "true" : undefined} onClick={onCopy}>
        <CopyMorphIcon /><span>{fr ? "Copier" : "Copy"}</span>
      </button>
    </div>
  );
}
