import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { clamp, formatNumber } from "../../format";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import {
  BudgetContext,
  budgetToneDot,
  formatShare,
  useBudget,
  type BudgetSliceEntry,
  type BudgetState,
  type BudgetTone,
} from "./budgetContext";

function upsertSlice(list: BudgetSliceEntry[], entry: BudgetSliceEntry): BudgetSliceEntry[] {
  const index = list.findIndex((item) => item.id === entry.id);
  const current = list[index];
  if (index < 0) return [...list, entry];
  if (
    current &&
    current.label === entry.label &&
    current.pct === entry.pct &&
    current.tone === entry.tone
  ) {
    return list;
  }
  const next = list.slice();
  next[index] = entry;
  return next;
}

export const BudgetSlice = defineComponent({
  name: "BudgetSlice",
  description:
    'One allocation inside BudgetSplit: a label, a 0–100 percentage $variable slider, an optional targetPct and a tone for its dot and bar segment. Its amount recalculates from the split total as the slider moves. Do not use outside BudgetSplit.',
  props: z.object({
    id: z.string(),
    label: z.string(),
    pct: reactive(z.number()),
    targetPct: z.number().optional(),
    tone: z.enum(["neutral", "positive", "signal", "warning"]).optional(),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.id, props.pct);
    const ctx = useBudget();
    const pct = clamp(Number.isFinite(field.value) ? field.value : 0, 0, 100);
    const tone: BudgetTone = props.tone ?? "neutral";
    const latest = useRef<BudgetSliceEntry>({ id: props.id, label: props.label, pct, tone });
    latest.current = { id: props.id, label: props.label, pct, tone };
    const register = ctx?.registerSlice;
    const remove = ctx?.removeSlice;
    const id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => {
      register?.(latest.current);
    }, [register, id, props.label, pct, tone]);

    const amount = ((ctx?.total ?? 0) * pct) / 100;
    const share = formatShare(amount, ctx?.symbol ?? "", ctx?.unit ?? "");
    const target = typeof props.targetPct === "number" && Number.isFinite(props.targetPct)
      ? props.targetPct
      : null;

    return (
      <div {...(bindSource ? bindSource() : {})} className="flex flex-col gap-2 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${budgetToneDot[tone]}`} />
          <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium leading-5 text-[var(--fg)]">
            {props.label}
          </span>
          {target !== null ? (
            <span className="shrink-0 text-[11px] leading-4 tabular-nums text-[var(--fg-muted)]">
              target {Math.round(target)}%
            </span>
          ) : null}
          <span className="shrink-0 text-[13.5px] font-semibold leading-5 tabular-nums text-[var(--fg)]">
            {Math.round(pct)}%
          </span>
          <span className="min-w-[4.5rem] shrink-0 text-right text-[11.5px] leading-4 tabular-nums text-[var(--fg-muted)]">
            {share}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={pct}
          style={{ "--fill": `${pct}%` } as CSSProperties}
          aria-label={props.label}
          onChange={(event) => field.setValue(Number(event.currentTarget.value))}
          className="forma-range w-full cursor-pointer"
        />
      </div>
    );
  },
});

function allocationStatus(sumPct: number): { label: string; settled: boolean } {
  const gap = Math.abs(sumPct - 100);
  if (gap < 0.01) return { label: "100% allocated", settled: true };
  const amount = formatNumber(gap, Number.isInteger(gap) ? 0 : 1);
  return {
    label: `${sumPct < 100 ? "Under" : "Over"} by ${amount}%`,
    settled: false,
  };
}

export const BudgetSplit = defineComponent({
  name: "BudgetSplit",
  description:
    'A live allocation surface: a proportional stacked bar plus BudgetSlice rows whose 0–100 sliders recompute every amount from total instantly. The header reports 100% allocated, Under by X% or Over by X%.',
  props: z.object({
    title: z.string(),
    total: z.number(),
    unit: z.string(),
    slices: z.array(BudgetSlice.ref),
    symbol: z.string().optional(),
  }),
  component: ({ props, renderNode, bindSource }) => {
    const [slices, setSlices] = useState<BudgetSliceEntry[]>([]);
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const registerSlice = useCallback((entry: BudgetSliceEntry) => {
      setSlices((prev) => upsertSlice(prev, entry));
    }, []);
    const removeSlice = useCallback((id: string) => {
      setSlices((prev) =>
        prev.some((entry) => entry.id === id) ? prev.filter((entry) => entry.id !== id) : prev,
      );
    }, []);

    const total = Number.isFinite(props.total) ? props.total : 0;
    const unit = props.unit ?? "";
    const symbol = props.symbol ?? "";
    const sumPct = useMemo(
      () => slices.reduce((sum, slice) => sum + clamp(slice.pct, 0, 100), 0),
      [slices],
    );
    const barTotal = useMemo(() => Math.max(sumPct, 100), [sumPct]);
    const status = useMemo(() => allocationStatus(sumPct), [sumPct]);
    const value: BudgetState = useMemo(
      () => ({ total, unit, symbol, slices, registerSlice, removeSlice }),
      [total, unit, symbol, slices, registerSlice, removeSlice],
    );

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        aria-label={props.title}
        className={`forma-reveal flex flex-col gap-2.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-0.5">
          <h3 className="text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">
            {props.title}
          </h3>
          <span className="text-[12.5px] font-semibold leading-5 tabular-nums text-[var(--fg)]">
            {`${symbol}${formatNumber(total)}${unit}`}
          </span>
        </div>
        <div className="overflow-hidden rounded-[18px] border border-[color:var(--line)] bg-[var(--surface)]">
          <div className="flex flex-col gap-3 px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11.5px] font-medium leading-4 text-[var(--fg-muted)]">
                Allocation
              </span>
              <span
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium leading-4 tabular-nums ${
                  status.settled
                    ? "bg-[var(--positive-soft)] text-[var(--positive)]"
                    : "bg-[var(--warning-soft)] text-[var(--warning)]"
                }`}
              >
                {status.label}
              </span>
            </div>
            <div
              aria-hidden="true"
              className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-[var(--surface-alt)]"
            >
              {slices.map((slice) => (
                <span
                  key={slice.id}
                  className={`h-full rounded-[2px] transition-none ${
                    budgetToneDot[slice.tone]
                  }`}
                  style={{ width: `${(clamp(slice.pct, 0, 100) / barTotal) * 100}%` }}
                />
              ))}
            </div>
          </div>
          <div className="divide-y divide-[color:var(--line)]">
            <BudgetContext.Provider value={value}>
              {renderNode(props.slices ?? [])}
            </BudgetContext.Provider>
          </div>
        </div>
      </section>
    );
  },
});
