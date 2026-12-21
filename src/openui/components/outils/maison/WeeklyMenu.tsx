/* 12 · Menu de la semaine — grille réglée, popover custom à reflet glissant (zéro <select>), envoi vers Courses. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useFormaHost } from "@/openui/hostContext";
import { z } from "zod";
import "@/styles/outils-maison.css";
import { usePanelPresence } from "@/components/studio/Popup";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import {
  EASE, OutilFrame, addDays, anim, appendSharedShoppingItems, clamp,
  dayIdx, daysShortFor, emitOutilToast, fly, inkWrite, isoWeek, today, useOutilSelection,
} from "../cadre";
import {
  catOf, defaultMenu, dishLabelOf, ingredientsOf, matchDishKey, parseMenuMeals,
  type MenuCellEntry, type MenuGrid,
} from "./maisonShoppingLogic";
import { isCleanOutilPaste } from "./maisonHomeLogic";
import { LiquidTime } from "../temps/LiquidTime";
import { useMaisonState } from "./maisonState";
import { WeeklyMenuPopover } from "./WeeklyMenuPopover";

interface MenuState {
  readonly cells: MenuGrid;
  readonly sent: boolean;
}

const propsSchema = z.object({
  meals: z.array(z.string()).default([]),
  state: reactive(z.string()),
  lang: z.enum(["fr", "en"]).optional(),
});

const cellId = (d: number, m: 0 | 1) => `${d}:${m}`;

export const WeeklyMenu = defineComponent({
  name: "WeeklyMenu",
  description:
    'Interactive weekly meal planner that dispatches ingredients to ShoppingList. Pass optional meals array (e.g. ["Mar. soir : Curry de lentilles"]), reactive $state initialized to "", and lang ("fr" | "en").',
  props: propsSchema,
  component: ({ props }) => {
    const field = useStateField("state", props.state);
    const host = useFormaHost();
    const lang = props.lang ?? host?.lang ?? "fr";
    const fr = lang === "fr";
    const daysShort = daysShortFor(lang);
    const tDay = dayIdx();
    const mon = addDays(today(), -tDay);
    const week = isoWeek(today());

    const rawMeals = Array.isArray(props.meals) ? props.meals.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
    const seedKey = rawMeals.join("|");
    const buildFromProps = useCallback(
      (): MenuState => ({ cells: rawMeals.length > 0 ? parseMenuMeals(rawMeals, tDay) : defaultMenu(tDay), sent: false }),
      [seedKey, tDay],
    );

    const [state, commit] = useMaisonState<MenuState>({
      toolId: "menu",
      field,
      seedKey,
      hasExplicitSeed: rawMeals.length > 0,
      buildFromProps,
    });

    const [picker, setPicker] = useState<{ d: number; m: 0 | 1; anchorEl: HTMLButtonElement | null; left: number; top: number; bottom: number; seq: number } | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const pickerPresent = usePanelPresence(pickerOpen, 160);
    const pickerRef = useRef(picker);
    pickerRef.current = picker;
    const pickerSeqRef = useRef(0);
    const gridRef = useRef<HTMLDivElement | null>(null);
    const sendRef = useRef<HTMLButtonElement | null>(null);
    const lastChosenCellRef = useRef<string | null>(null);
    const gridRoving = useRovingHighlight(".mn-cell:not([aria-disabled='true'])");

    const orderedCellIds = useMemo(() => {
      const ids: string[] = [];
      for (let d = 0; d < 7; d += 1) ids.push(cellId(d, 0), cellId(d, 1));
      return ids;
    }, []);
    const selection = useOutilSelection(orderedCellIds);
    const clearSelection = selection.clearSelection;
    useEffect(() => {
      if (typeof window === "undefined") return;
      const onWinDown = (e: PointerEvent) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest(".mn-cell, .mn-pop, .outil-ctx-menu")) return;
        clearSelection();
      };
      window.addEventListener("pointerdown", onWinDown, true);
      return () => window.removeEventListener("pointerdown", onWinDown, true);
    }, [clearSelection]);

    const closePicker = useCallback((refocus: boolean) => {
      const prev = pickerRef.current;
      setPickerOpen(false);
      if (refocus && prev) {
        window.requestAnimationFrame(() => {
          gridRef.current?.querySelector<HTMLButtonElement>(`[data-d="${prev.d}"][data-m="${prev.m}"]`)?.focus();
        });
      }
    }, []);

    useLayoutEffect(() => {
      const targetId = lastChosenCellRef.current;
      if (!targetId || !gridRef.current) return;
      lastChosenCellRef.current = null;
      const [d, m] = targetId.split(":");
      const cell = gridRef.current.querySelector<HTMLButtonElement>(`[data-d="${d}"][data-m="${m}"]`);
      if (cell) { inkWrite(cell); cell.focus(); }
    }, [state.cells]);

    const openCell = (cellEl: HTMLButtonElement, d: number, m: 0 | 1) => {
      const cur = pickerRef.current;
      if (pickerOpen && cur?.d === d && cur.m === m) { setPickerOpen(false); return; }
      const r = cellEl.getBoundingClientRect();
      pickerSeqRef.current += 1;
      setPicker({ d, m, anchorEl: cellEl, left: r.left, top: r.top, bottom: r.bottom, seq: pickerSeqRef.current });
      setPickerOpen(true);
    };

    const chooseDish = (d: number, m: 0 | 1, val: MenuCellEntry) => {
      const nextCells: MenuGrid = state.cells.map((row, rIdx) =>
        rIdx === d ? [m === 0 ? val : row[0], m === 1 ? val : row[1]] : [row[0], row[1]],
      );
      lastChosenCellRef.current = cellId(d, m);
      setPickerOpen(false);
      commit({ cells: nextCells, sent: false });
    };

    const upcomingIngredients = useMemo(() => ingredientsOf(state.cells, tDay, lang), [state.cells, tDay, lang]);
    const plannedCount = state.cells.flat().filter(Boolean).length;

    const sendToShopping = () => {
      if (upcomingIngredients.length === 0 || state.sent) return;
      commit({ ...state, sent: true });
      const targetBody = typeof document !== "undefined" ? document.querySelector<HTMLElement>('[data-outil-id="courses"] .cl-body') : null;
      fly(sendRef.current, targetBody, upcomingIngredients, () => {
        appendSharedShoppingItems(upcomingIngredients.map((name) => ({ label: name, category: catOf(name), source: "menu" })));
        const n = upcomingIngredients.length;
        emitOutilToast(fr ? `${n} ingrédient${n > 1 ? "s" : ""} ajouté${n > 1 ? "s" : ""} aux Courses.` : `${n} ingredient(s) sent to Groceries.`, "courses");
      });
    };

    const selectedText = useMemo(() => {
      const lines: string[] = [];
      state.cells.forEach((row, d) => {
        row.forEach((val, m) => {
          if (!selection.isSelected(cellId(d, m as 0 | 1))) return;
          const slotLabel = m === 0 ? (fr ? "midi" : "lunch") : fr ? "soir" : "dinner";
          lines.push(`${daysShort[d] ?? ""} ${slotLabel} : ${dishLabelOf(val, lang) || (fr ? "vide" : "empty")}`);
        });
      });
      return lines.join("\n");
    }, [state.cells, selection, fr, lang, daysShort]);

    const onPasteText = (txt: string) => {
      if (txt.includes("\n") || txt.includes("\r")) return;
      const clean = txt.trim().replace(/\s+/g, " ");
      if (!isCleanOutilPaste(clean) || clean.length > 48) return;
      const targetId = selection.selectedIds.find((id) => Number(id.split(":")[0]) >= tDay) ?? cellId(tDay, 1);
      const [dStr, mStr] = targetId.split(":");
      chooseDish(clamp(Number(dStr), 0, 6), Number(mStr) === 1 ? 1 : 0, matchDishKey(clean) ?? clean);
    };

    const onSignature = useCallback(() => {
      gridRef.current?.querySelectorAll<HTMLElement>(".mn-cell.is-full").forEach((cell, k) => {
        anim(cell, [{ transform: "translate(-18px,-24px) rotate(-6deg)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 320, delay: k * 45, easing: EASE.settle, fill: "backwards" });
      });
    }, []);

    const activeCur = picker ? (state.cells[picker.d]?.[picker.m] ?? null) : null;
    const title = fr ? "Menu de la semaine" : "Weekly menu";

    return (
      <OutilFrame
        toolId="menu" title={title} ink="terra"
        collapsedLabel={fr ? `${plannedCount} repas · S${week}` : `${plannedCount} meals · W${week}`}
        selectedText={selectedText}
        canPaste={(txt) => !txt.includes("\n") && !txt.includes("\r") && txt.trim().length <= 48 && isCleanOutilPaste(txt)}
        onPasteText={onPasteText}
        onSignature={onSignature}
      >
        <div className="obj paper mn">
          <div className="mn-head">
            <span className="sec mn-week">{fr ? `Semaine ${week}` : `Week ${week}`}</span>
          </div>
          <div className="mn-cols" aria-hidden="true">
            <span /><span>{fr ? "Midi" : "Lunch"}</span><span>{fr ? "Soir" : "Dinner"}</span>
          </div>
          <div
            ref={(el) => { gridRef.current = el; gridRoving.containerRef.current = el; }}
            className="mn-grid forma-roving-host" data-sk data-sk-shape="top" data-ink data-no-drag=""
            onPointerMove={gridRoving.onPointerMove} onPointerLeave={gridRoving.onPointerLeave}
            onFocusCapture={gridRoving.onFocusCapture} onBlurCapture={gridRoving.onBlurCapture}
          >
            <RovingPill style={gridRoving.pillStyle} />
            {state.cells.map((row, d) => {
              const past = d < tDay;
              const isToday = d === tDay;
              return (
                <div key={d} className={`mn-row ${past ? "is-past" : ""} ${isToday ? "is-today" : ""}`}>
                  <span className="mn-day">{daysShort[d]} <span className="num">{addDays(mon, d).getDate()}</span></span>
                  {([0, 1] as const).map((m) => {
                    const val = row[m];
                    const label = dishLabelOf(val, lang);
                    const id = cellId(d, m);
                    const slotLabel = m === 0 ? (fr ? "midi" : "lunch") : fr ? "soir" : "dinner";
                    return (
                      <button
                        key={m} type="button" data-d={d} data-m={m}
                        className={`mn-cell ${val ? "is-full" : ""}`}
                        aria-disabled={past || undefined} tabIndex={past ? -1 : undefined}
                        data-selected={selection.isSelected(id) ? "true" : undefined}
                        aria-label={`${daysShort[d]} ${slotLabel} : ${label || (fr ? "vide" : "empty")}`}
                        onMouseDown={(e) => { if (e.button === 2 && !selection.isSelected(id)) selection.toggleSelect(id); }}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey) { e.preventDefault(); selection.toggleSelect(id, e); return; }
                          selection.toggleSelect(id);
                          if (!past) openCell(e.currentTarget, d, m);
                        }}
                      >
                        {label ? <span>{label}</span> : <span className="mn-plus">+</span>}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
          <div className="mn-foot">
            <button ref={sendRef} type="button" className="btn-primary mn-send" disabled={upcomingIngredients.length === 0 || state.sent} onClick={sendToShopping}>
              {state.sent
                ? (fr ? "Ingrédients envoyés aux Courses" : "Sent to Groceries")
                : (fr ? <>Ajouter les ingrédients à la liste · <span className="num"><LiquidTime text={String(upcomingIngredients.length)} running={false} done={false} /></span></> : <>Add ingredients to list · <span className="num"><LiquidTime text={String(upcomingIngredients.length)} running={false} done={false} /></span></>)}
            </button>
          </div>
          {pickerPresent && picker ? (
            <WeeklyMenuPopover
              key={`${picker.d}:${picker.m}:${picker.seq}`} open={pickerOpen}
              d={picker.d} m={picker.m} anchorEl={picker.anchorEl} left={picker.left} top={picker.top} bottom={picker.bottom} activeCur={activeCur}
              fr={fr} onChoose={chooseDish} onClose={closePicker}
            />
          ) : null}
        </div>
      </OutilFrame>
    );
  },
});
