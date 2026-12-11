import { useCallback, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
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
import { FormaRange } from "./FormaRange";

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

const EMPTY_SLICES: BudgetSliceEntry[] = [];

/**
 * Tiny subscription store for slice entries. BudgetSlice pushes into it;
 * only BudgetStatusBar subscribes (useSyncExternalStore), so a drag
 * re-renders that slice + the stacked bar — never BudgetSplit or siblings.
 */
interface SliceStore {
  getSnapshot: () => BudgetSliceEntry[];
  getServerSnapshot: () => BudgetSliceEntry[];
  subscribe: (listener: () => void) => () => void;
  upsert: (entry: BudgetSliceEntry) => void;
  remove: (id: string) => void;
}

function createSliceStore(): SliceStore {
  let slices: BudgetSliceEntry[] = EMPTY_SLICES;
  const listeners = new Set<() => void>();
  const notify = (): void => {
    listeners.forEach((listener) => listener());
  };
  return {
    getSnapshot: () => slices,
    getServerSnapshot: () => EMPTY_SLICES,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    upsert: (entry) => {
      const next = upsertSlice(slices, entry);
      if (next === slices) return;
      slices = next;
      notify();
    },
    remove: (id) => {
      if (!slices.some((entry) => entry.id === id)) return;
      slices = slices.filter((entry) => entry.id !== id);
      notify();
    },
  };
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
    const register = ctx?.registerSlice;
    const remove = ctx?.removeSlice;
    const setValueRef = useRef(field.setValue);
    setValueRef.current = field.setValue;
    const entryMetaRef = useRef({ register, id: props.id, label: props.label, tone });
    entryMetaRef.current = { register, id: props.id, label: props.label, tone };
    const handleRangeChange = useCallback((next: number) => {
      const m = entryMetaRef.current;
      m.register?.({ id: m.id, label: m.label, pct: next, tone: m.tone });
      setValueRef.current(next);
    }, []);
    const id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => {
      register?.({ id, label: props.label, pct, tone });
    }, [register, id, props.label, pct, tone]);

    const amount = ((ctx?.total ?? 0) * pct) / 100;
    const share = formatShare(amount, ctx?.symbol ?? "", ctx?.unit ?? "");
    const target = typeof props.targetPct === "number" && Number.isFinite(props.targetPct)
      ? props.targetPct
      : null;

    return (
      <div {...(bindSource ? bindSource() : {})} className="flex flex-col gap-1.5 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${budgetToneDot[tone]}`} />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-5 text-[var(--fg)]">
            {props.label}
          </span>
          {target !== null ? (
            <span className="shrink-0 text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
              target {Math.round(target)}%
            </span>
          ) : null}
          <span className="shrink-0 text-[14px] font-semibold leading-5 tabular-nums text-[var(--fg)]">
            {Math.round(pct)}%
          </span>
          <span className="min-w-[4.5rem] shrink-0 text-right text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">
            {share}
          </span>
        </div>
        <FormaRange
          min={0}
          max={100}
          step={5}
          value={pct}
          ariaLabel={props.label}
          onChange={handleRangeChange}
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

/** The only subscriber to the slice store: status pill + stacked bar. */
function BudgetStatusBar({ store }: { store: SliceStore }) {
  const slices = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  const sumPct = slices.reduce((sum, slice) => sum + clamp(slice.pct, 0, 100), 0);
  const barTotal = Math.max(sumPct, 100);
  const status = allocationStatus(sumPct);
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium leading-4 text-[var(--fg-muted)]">
          Allocation
        </span>
        <span
          className={`rounded-full px-2.5 py-1 text-[12px] font-medium leading-4 tabular-nums ${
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
        style={{ contain: "layout style" }}
        className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-[var(--surface-alt)]"
      >
        {slices.map((slice) => (
          <span
            key={slice.id}
            className={`h-full rounded-[2px] transition-none ${budgetToneDot[slice.tone]}`}
            style={{ width: `${(clamp(slice.pct, 0, 100) / barTotal) * 100}%` }}
          />
        ))}
      </div>
    </>
  );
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
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const storeRef = useRef<SliceStore | null>(null);
    if (!storeRef.current) storeRef.current = createSliceStore();
    const store = storeRef.current;
    const registerSlice = useCallback((entry: BudgetSliceEntry) => {
      storeRef.current?.upsert(entry);
    }, []);
    const removeSlice = useCallback((id: string) => {
      storeRef.current?.remove(id);
    }, []);

    const total = Number.isFinite(props.total) ? props.total : 0;
    const unit = props.unit ?? "";
    const symbol = props.symbol ?? "";
    // Context depends only on scalars + stable store writers — never slices.
    const value: BudgetState = useMemo(
      () => ({ total, unit, symbol, registerSlice, removeSlice }),
      [total, unit, symbol, registerSlice, removeSlice],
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
            <BudgetStatusBar store={store} />
          </div>
          <div className="forma-budget-rows divide-y divide-[color:var(--line)]">
            <BudgetContext.Provider value={value}>
              {renderNode(props.slices ?? [])}
            </BudgetContext.Provider>
          </div>
        </div>
      </section>
    );
  },
});
