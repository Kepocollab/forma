import { useCallback, useId, useMemo, useRef, useState } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import {
  BudgetContext,
  BudgetControlContext,
  createSliceStore,
  formatExactAmount,
  sliceColorForIndex,
  type BudgetSliceEntry,
  type BudgetState,
  type SliceStore,
} from "./budgetContext";
import { BudgetSlice } from "./BudgetSlice";
import { BudgetStatusBar } from "./BudgetStatusBar";
import { BudgetDragContext, LiquidValue } from "./interactiveMotion";

export { BudgetSlice };

export const BudgetSplit = defineComponent({
  name: "BudgetSplit",
  description:
    "A live allocation & cost-breakdown surface: a proportional stacked bar plus BudgetSlice rows whose sliders recompute shares from total. Pass exact line amounts as the 6th argument of BudgetSlice for invoices, receipts, and CSV breakdowns.",
  props: z.object({
    title: z.string(),
    total: z.number(),
    unit: z.string(),
    slices: z.array(BudgetSlice.ref),
    symbol: z.string().optional(),
  }),
  component: ({ props, renderNode, bindSource }) => {
    const host = useFormaHost();
    const lang = host?.lang ?? "en";
    const readOnly = Boolean(host?.readOnly);
    const uid = useId().replace(/:/g, "");
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const [barDragging, setBarDragging] = useState(false);
    const storeRef = useRef<SliceStore | null>(null);
    if (!storeRef.current) storeRef.current = createSliceStore(`budget-${uid}`);
    const store = storeRef.current;

    const registerSlice = useCallback((entry: BudgetSliceEntry, animate = false) => { storeRef.current?.upsert(entry, animate); }, []);
    const removeSlice = useCallback((id: string) => { storeRef.current?.remove(id); }, []);
    const setHoveredId = useCallback((id: string | null) => { storeRef.current?.setHovered(id); }, []);
    const colorForId = useCallback((id: string) => storeRef.current?.colorForId(id) ?? sliceColorForIndex(0), []);
    const domIdFor = useCallback((id: string) => storeRef.current?.domIdFor(id) ?? `budget-${uid}-${id}`, [uid]);

    const total = Number.isFinite(props.total) ? props.total : 0;
    const unit = typeof props.unit === "string" ? props.unit : "";
    const symbol = typeof props.symbol === "string" ? props.symbol : "";
    const unitLabel = unit.trim();
    const hasCents = Math.round(total * 100) % 100 !== 0;
    const unitIsFrEuro = !symbol.trim() && lang === "fr" && /^eur$/i.test(unitLabel);
    const display = unitIsFrEuro
      ? formatExactAmount(total, "", unitLabel, lang, hasCents)
      : formatExactAmount(total, symbol, "", lang, hasCents);
    const trailingUnit = unitIsFrEuro ? "" : unitLabel;

    const value: BudgetState = useMemo(
      () => ({ total, unit, symbol, lang, readOnly, domIdFor, registerSlice, removeSlice, hoveredId: null, setHoveredId, colorForId }),
      [total, unit, symbol, lang, readOnly, domIdFor, registerSlice, removeSlice, setHoveredId, colorForId],
    );

    return (
      <section {...bind} {...patchAttrs(isPatched, pulseKey)} aria-label={props.title} className={`forma-reveal flex flex-col gap-2.5 pb-4 scroll-mb-6 ${patchClass(isPatched, pulseKey)}`}>
        <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-0.5">
          <h3 className="font-[family-name:var(--font-display)] text-[13px] font-medium leading-5 tracking-[-0.01em] text-[var(--fg-muted)]">{props.title}</h3>
          <p className="flex items-baseline gap-1.5 whitespace-nowrap tabular-nums">
            <span data-testid="budget-split-total" className="font-[family-name:var(--font-display)] text-[28px] font-semibold leading-none tracking-[-0.035em] text-[var(--fg)] max-sm:text-[24px]">
              <LiquidValue text={display} active={!barDragging} />
            </span>
            {trailingUnit ? <span className="text-[12px] font-medium leading-4 text-[var(--fg-muted)]">{trailingUnit}</span> : null}
          </p>
        </header>
        <div style={{ contain: "layout style" }} className="overflow-x-clip rounded-[18px] border border-[color:var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
          <div className="flex flex-col gap-2.5 [@media(pointer:coarse)]:gap-3 px-4 pb-2.5 pt-3"><BudgetStatusBar store={store} lang={lang} readOnly={readOnly} onDraggingChange={setBarDragging} /></div>
          <div className="forma-budget-rows divide-y divide-[color:var(--line)]">
            <BudgetDragContext.Provider value={barDragging}>
              <BudgetContext.Provider value={value}><BudgetControlContext.Provider value={store}>{renderNode(props.slices ?? [])}</BudgetControlContext.Provider></BudgetContext.Provider>
            </BudgetDragContext.Provider>
          </div>
        </div>
      </section>
    );
  },
});
