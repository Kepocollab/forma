import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { formatCentsValue } from "../../contextFunctions";
import { clamp, formatNumber } from "../../format";
import { useFormaHost } from "../../hostContext";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import { BudgetContext, BudgetControlContext, clampPairSplit, createSliceStore, formatShare, sliceColorForIndex, useBudget, type BudgetSliceEntry, type BudgetState, type BudgetTone, type SliceStore } from "./budgetContext";
import { FormaRange } from "./FormaRange";

export const BudgetSlice = defineComponent({
  name: "BudgetSlice",
  description: 'One allocation inside BudgetSplit: a label, a 0–100 percentage $variable slider, an optional targetPct and a tone for its dot and bar segment. Its amount recalculates from the split total as the slider moves. Do not use outside BudgetSplit.',
  props: z.object({ id: z.string(), label: z.string(), pct: reactive(z.number()), targetPct: z.number().optional(), tone: z.enum(["neutral", "positive", "signal", "warning"]).optional() }),
  component: ({ props, bindSource }) => {
    const lang = useFormaHost()?.lang ?? "en", fr = lang === "fr", id = props.id;
    const field = useStateField(id, props.pct), ctx = useBudget(), control = useContext(BudgetControlContext);
    const hoveredId = useSyncExternalStore(control ? control.subscribeHover : () => () => undefined, control ? control.getHovered : () => null, () => null);
    const sliceColor = useSyncExternalStore(control ? control.subscribe : () => () => undefined, control ? () => control.colorForId(id) : () => sliceColorForIndex(0), () => sliceColorForIndex(0));
    const pct = clamp(Number.isFinite(field.value) ? field.value : 0, 0, 100);
    const originRef = useRef<number | null>(null);
    if (originRef.current === null && Number.isFinite(field.value)) originRef.current = pct;
    const [editing, setEditing] = useState(false), [draft, setDraft] = useState("");
    const cancelRef = useRef(false), doneRef = useRef(false);
    const tone: BudgetTone = props.tone ?? "neutral";
    const register = ctx?.registerSlice, remove = ctx?.removeSlice;
    const setValueRef = useRef(field.setValue); setValueRef.current = field.setValue;
    const entryMetaRef = useRef({ register, id, label: props.label, tone }); entryMetaRef.current = { register, id, label: props.label, tone };
    const handleRangeChange = useCallback((next: number) => {
      const m = entryMetaRef.current;
      m.register?.({ id: m.id, label: m.label, pct: next, tone: m.tone });
      setValueRef.current(next);
    }, []);
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => { register?.({ id, label: props.label, pct, tone }); }, [register, id, props.label, pct, tone]);
    useLayoutEffect(() => { control?.registerSetter(id, handleRangeChange); return () => control?.removeSetter(id); }, [control, id, handleRangeChange]);
    const beginEdit = () => { cancelRef.current = false; doneRef.current = false; setDraft(String(Math.round(pct))); setEditing(true); };
    const commitEdit = () => {
      if (doneRef.current) return; doneRef.current = true; setEditing(false);
      if (cancelRef.current) { cancelRef.current = false; return; }
      const parsed = Number.parseFloat(draft);
      if (draft.trim().length > 0 && Number.isFinite(parsed)) handleRangeChange(clamp(parsed, 0, 100));
    };

    const amount = ((ctx?.total ?? 0) * pct) / 100;
    const unitTrimmed = ctx?.unit?.trim();
    const share = ctx?.symbol && (unitTrimmed === "/ mo" || unitTrimmed === "/ mois") && !Number.isInteger(amount)
      ? formatCentsValue(Math.round(Math.round(ctx.total * 100) * pct / 100), ctx.symbol)
      : formatShare(amount, ctx?.symbol ?? "", ctx?.unit ?? "");
    const target = typeof props.targetPct === "number" && Number.isFinite(props.targetPct) ? props.targetPct : null;
    const targetMarks = useMemo(() => (target !== null ? [{ value: target, kind: "target" as const }] : undefined), [target]);
    const isHighlighted = hoveredId === id;
    const isDimmed = hoveredId !== null && hoveredId !== id;
    const editLabel = fr ? `Modifier le pourcentage de ${props.label}` : `Edit ${props.label} percentage`;

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        style={{ "--ink-data": sliceColor } as CSSProperties}
        onPointerEnter={() => control?.setHovered(id)}
        onPointerLeave={() => { if (control?.getHovered() === id) control.setHovered(null); }}
        className={`flex flex-col gap-1.5 px-4 py-2 transition-[background-color,opacity] duration-150 ${isHighlighted ? "bg-[var(--surface-hover)]" : ""} ${isDimmed ? "opacity-70" : ""}`}
      >
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="h-3.5 w-1.5 shrink-0 rounded-full transition-transform duration-150"
            style={{ backgroundColor: sliceColor, boxShadow: isHighlighted ? `0 0 10px ${sliceColor}` : undefined, transform: isHighlighted ? "scaleY(1.18)" : undefined }} />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-5 text-[var(--fg)]">{props.label}</span>
          {target !== null && Math.round(pct) !== Math.round(target) ? (
            <span className="shrink-0 text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">{fr ? `cible ${Math.round(target)} %` : `target ${Math.round(target)}%`}</span>
          ) : null}
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] leading-5 tabular-nums">
            <span className="font-medium text-[var(--fg-muted)]">{share}</span>
            <span aria-hidden="true" className="text-[var(--fg-muted)] opacity-55">·</span>
            {editing ? (
              <input type="number" inputMode="decimal" min={0} max={100} step={1} value={draft} autoFocus aria-label={editLabel}
                onFocus={(event) => event.currentTarget.select()} onChange={(event) => setDraft(event.currentTarget.value)} onBlur={commitEdit}
                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitEdit(); } else if (event.key === "Escape") { cancelRef.current = true; setEditing(false); } }}
                className="forma-focus-glow w-[3.6rem] shrink-0 rounded-[8px] border border-[color:var(--signal)] bg-[var(--surface)] px-1.5 py-0.5 text-right text-[13px] font-semibold leading-5 tabular-nums text-[var(--fg)] outline-none" />
            ) : (
              <button type="button" onClick={beginEdit} title={fr ? "Cliquer pour saisir un pourcentage exact" : "Click to type exact percentage"} aria-label={editLabel}
                className="forma-focus-glow inline-flex min-h-[28px] min-w-[3.6ch] shrink-0 cursor-text items-center justify-end rounded-[8px] border border-[color:var(--line)] bg-[var(--surface-alt)] px-2 py-0.5 text-right text-[13px] font-semibold leading-4 tabular-nums text-[var(--fg)] transition-colors duration-150 hover:border-[color:var(--line-strong)] hover:bg-[var(--surface-hover)]">
                {fr ? `${Math.round(pct)} %` : `${Math.round(pct)}%`}
              </button>
            )}
          </span>
        </div>
        <FormaRange min={0} max={100} step={1} value={pct} defaultValue={originRef.current ?? undefined} marks={targetMarks} ariaLabel={props.label} onChange={handleRangeChange} />
      </div>
    );
  },
});

function allocationStatus(sumPct: number, lang: "fr" | "en"): { label: string; settled: boolean } {
  const fr = lang === "fr";
  const gap = Math.abs(sumPct - 100);
  if (gap < 0.01) return { label: fr ? "100 % alloué" : "100% allocated", settled: true };
  const amount = formatNumber(gap, Number.isInteger(gap) ? 0 : 1);
  if (fr) return { label: sumPct < 100 ? `Reste ${amount} %` : `Dépassement de ${amount} %`, settled: false };
  return { label: `${sumPct < 100 ? "Under" : "Over"} by ${amount}%`, settled: false };
}

interface DividerDrag {
  index: number; pointerId: number; startX: number; startLeftPct: number;
  startRightPct: number; barWidth: number; barTotal: number; lastLeft: number; lastRight: number;
}

/** The only subscriber to the slice store: status pill + luminous stacked bar with draggable dividers. */
function BudgetStatusBar({ store, lang }: { store: SliceStore; lang: "fr" | "en" }) {
  const fr = lang === "fr";
  const readOnly = Boolean(useFormaHost()?.readOnly);
  const slices = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const hoveredId = useSyncExternalStore(store.subscribeHover, store.getHovered, () => null);
  const sumPct = slices.reduce((sum, slice) => sum + clamp(slice.pct, 0, 100), 0);
  const barTotal = Math.max(sumPct, 100);
  const status = allocationStatus(sumPct, lang);

  const barRef = useRef<HTMLDivElement | null>(null);
  const barWidthRef = useRef(0);
  const dragRef = useRef<DividerDrag | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const sync = () => { barWidthRef.current = Math.max(1, el.clientWidth - 4); };
    sync();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);

  let cumPct = 0;
  const boundaries = !readOnly && barTotal > 0 && slices.length > 1
    ? slices.slice(0, -1).map((left, index) => {
        const right = slices[index + 1]!, leftPct = clamp(left.pct, 0, 100), rightPct = clamp(right.pct, 0, 100);
        cumPct += leftPct;
        return { index, left, right, leftPct, rightPct, posPct: (cumPct / barTotal) * 100 };
      })
    : [];

  return (
    <>
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-medium leading-4 text-[var(--fg-muted)]">{fr ? "Répartition" : "Allocation"}</span>
        <span className="flex flex-wrap items-center gap-1.5 whitespace-nowrap">
          {slices.length > 1 ? (
            <button type="button" data-testid="budget-preset-equal" onClick={() => store.applyPreset("equal")}
              className="forma-press forma-focus-glow cursor-pointer rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)] hover:border-[color:var(--line-strong)] hover:text-[var(--fg)]">{fr ? "Égal" : "Equal"}</button>
          ) : null}
          {slices.length === 3 ? (
            <button type="button" data-testid="budget-preset-503020" onClick={() => store.applyPreset("50-30-20")}
              className="forma-press forma-focus-glow cursor-pointer rounded-full border border-[color:var(--line)] bg-[var(--surface-alt)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)] hover:border-[color:var(--line-strong)] hover:text-[var(--fg)]">50/30/20</button>
          ) : null}
          <span className={`rounded-full px-2.5 py-1 text-[12px] font-medium leading-4 tabular-nums ${status.settled ? "bg-[var(--positive-soft)] text-[var(--positive)]" : "bg-[var(--warning-soft)] text-[var(--warning)]"}`}>{status.label}</span>
          {!status.settled && slices.length > 0 && sumPct > 0 ? (
            <button type="button" onClick={() => store.balance()}
              className="forma-press forma-focus-glow cursor-pointer rounded-full border border-[color:color-mix(in_srgb,var(--signal)_40%,transparent)] bg-[var(--signal-soft)] px-2.5 py-1 text-[12px] font-semibold leading-4 tabular-nums text-[var(--signal-ink)] transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--signal)_20%,transparent)]">
              {fr ? "Équilibrer à 100 %" : "Auto-balance 100%"}
            </button>
          ) : null}
        </span>
      </div>
      <div className="relative">
        <div ref={barRef} style={{ contain: "layout style" }} className="flex h-3.5 w-full gap-[3px] overflow-hidden rounded-full bg-[var(--surface-alt)] p-[2px] shadow-[inset_0_1px_2px_rgba(0,0,0,0.16)]">
          {slices.map((slice, index) => {
            const color = sliceColorForIndex(index), pct = clamp(slice.pct, 0, 100);
            const active = hoveredId === slice.id, dimmed = hoveredId !== null && hoveredId !== slice.id;
            return (
              <span key={slice.id} title={`${slice.label}: ${Math.round(pct)}%`}
                onPointerEnter={() => store.setHovered(slice.id)}
                onPointerLeave={() => { if (store.getHovered() === slice.id) store.setHovered(null); }}
                className={`h-full rounded-full motion-reduce:transition-none ${draggingIdx !== null ? "transition-[opacity,filter,transform] duration-150" : "transition-[width,opacity,filter,transform] duration-[240ms] ease-[var(--ease-morph)]"}`}
                style={{ width: `${(pct / barTotal) * 100}%`, minWidth: pct > 0 ? "4px" : undefined, backgroundColor: color, opacity: dimmed ? 0.42 : 1, boxShadow: active ? `0 0 12px ${color}` : "inset 0 1px 0 rgba(255,255,255,0.22)", transform: active ? "scaleY(1.14)" : undefined }}
              />
            );
          })}
        </div>
        {boundaries.length > 0 ? (
          <div className="pointer-events-none absolute inset-x-[2px] inset-y-0">
            {boundaries.map(({ index, left, right, leftPct, rightPct, posPct }) => {
              const { lo, hi } = clampPairSplit(leftPct, rightPct, leftPct);
              const isDragging = draggingIdx === index;
              const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
                const drag = dragRef.current;
                if (!drag || drag.pointerId !== event.pointerId || drag.index !== index) return;
                dragRef.current = null;
                setDraggingIdx(null);
                if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
              };
              const onMove = (event: React.PointerEvent<HTMLDivElement>) => {
                const drag = dragRef.current;
                if (!drag || drag.pointerId !== event.pointerId || drag.index !== index) return;
                const coalesced = event.nativeEvent.getCoalescedEvents?.();
                const clientX = coalesced?.length ? coalesced[coalesced.length - 1]!.clientX : event.clientX;
                const { left: nextLeft, right: nextRight } = clampPairSplit(drag.startLeftPct, drag.startRightPct, drag.startLeftPct + ((clientX - drag.startX) / drag.barWidth) * drag.barTotal);
                if (nextLeft === drag.lastLeft && nextRight === drag.lastRight) return;
                drag.lastLeft = nextLeft; drag.lastRight = nextRight;
                store.rebalancePair(left.id, right.id, nextLeft, nextRight);
              };
              return (
                <div key={`${left.id}-${right.id}`}>
                  {isDragging ? (
                    <div aria-hidden="true" data-testid="budget-bar-drag-pill"
                      className="pointer-events-none absolute bottom-[calc(100%+6px)] z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-[color:var(--glass-capsule-border)] bg-[var(--glass-capsule)] px-2 py-0.5 text-[12px] font-semibold leading-4 tabular-nums text-[var(--fg)] shadow-[var(--shadow-z2)] backdrop-blur-md"
                      style={{ left: `clamp(38px, ${posPct}%, calc(100% - 38px))` }}>
                      {fr ? `${Math.round(leftPct)} % · ${Math.round(rightPct)} %` : `${Math.round(leftPct)}% · ${Math.round(rightPct)}%`}
                    </div>
                  ) : null}
                  <div
                    data-testid={`budget-bar-handle-${index}`} role="separator" aria-orientation="vertical"
                    aria-label={fr ? `Ajuster la répartition ${left.label} / ${right.label}` : `Adjust ${left.label} / ${right.label} split`}
                    aria-valuemin={lo} aria-valuemax={hi} aria-valuenow={Math.round(leftPct)}
                    aria-valuetext={`${left.label} ${Math.round(leftPct)}%, ${right.label} ${Math.round(rightPct)}%`}
                    tabIndex={0} style={{ left: `${posPct}%` }}
                    className="group forma-focus-glow pointer-events-auto absolute top-1/2 z-10 flex h-7 w-5 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center rounded-full outline-none"
                    onPointerDown={(event) => {
                      if (event.button !== 0 || (event.pointerType === "touch" && !event.isPrimary)) return;
                      const measured = barRef.current ? Math.max(1, barRef.current.getBoundingClientRect().width - 4) : barWidthRef.current;
                      if (measured <= 0) return;
                      barWidthRef.current = measured;
                      event.preventDefault();
                      event.currentTarget.setPointerCapture(event.pointerId);
                      dragRef.current = { index, pointerId: event.pointerId, startX: event.clientX, startLeftPct: leftPct, startRightPct: rightPct, barWidth: measured, barTotal, lastLeft: Math.round(leftPct), lastRight: Math.round(rightPct) };
                      setDraggingIdx(index);
                      event.currentTarget.focus({ preventScroll: true });
                    }}
                    onPointerMove={onMove} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
                    onKeyDown={(event) => {
                      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                      event.preventDefault();
                      const step = (event.shiftKey ? 5 : 1) * (event.key === "ArrowLeft" ? -1 : 1);
                      const { left: nextLeft, right: nextRight } = clampPairSplit(leftPct, rightPct, Math.round(leftPct) + step);
                      if (nextLeft !== Math.round(leftPct) || nextRight !== Math.round(rightPct)) store.rebalancePair(left.id, right.id, nextLeft, nextRight);
                    }}
                  >
                    <span aria-hidden="true" className={`pointer-events-none rounded-full transition-[width,height,background-color,box-shadow] duration-150 ease-[var(--ease-tactile)] motion-reduce:transition-none ${isDragging ? "h-5 w-2 bg-[var(--surface)] ring-1 ring-[var(--signal)] shadow-[var(--shadow-thumb)]" : "h-3.5 w-[2px] bg-[var(--fg)]/45 ring-1 ring-[var(--surface)]/70 group-hover:h-[18px] group-hover:w-1.5 group-hover:bg-[var(--surface)] group-hover:ring-[var(--line-strong)] group-hover:shadow-[var(--shadow-thumb)] group-focus-visible:h-[18px] group-focus-visible:w-1.5 group-focus-visible:bg-[var(--surface)] group-focus-visible:ring-[var(--signal)]"}`} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </>
  );
}

export const BudgetSplit = defineComponent({
  name: "BudgetSplit",
  description: 'A live allocation surface: a proportional stacked bar plus BudgetSlice rows whose 0–100 sliders recompute every amount from total instantly. The header reports 100% allocated, Under by X% or Over by X%.',
  props: z.object({ title: z.string(), total: z.number(), unit: z.string(), slices: z.array(BudgetSlice.ref), symbol: z.string().optional() }),
  component: ({ props, renderNode, bindSource }) => {
    const lang = useFormaHost()?.lang ?? "en";
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const storeRef = useRef<SliceStore | null>(null);
    if (!storeRef.current) storeRef.current = createSliceStore();
    const store = storeRef.current;
    const registerSlice = useCallback((entry: BudgetSliceEntry) => { storeRef.current?.upsert(entry); }, []);
    const removeSlice = useCallback((id: string) => { storeRef.current?.remove(id); }, []);
    const setHoveredId = useCallback((id: string | null) => { storeRef.current?.setHovered(id); }, []);
    const colorForId = useCallback((id: string) => storeRef.current?.colorForId(id) ?? sliceColorForIndex(0), []);
    const total = Number.isFinite(props.total) ? props.total : 0;
    const unit = typeof props.unit === "string" ? props.unit : "", symbol = typeof props.symbol === "string" ? props.symbol : "";
    const display = symbol && !Number.isInteger(total) ? formatCentsValue(Math.round(total * 100), symbol) : symbol + formatNumber(total);
    const value: BudgetState = useMemo(() => ({ total, unit, symbol, registerSlice, removeSlice, hoveredId: null, setHoveredId, colorForId }),
      [total, unit, symbol, registerSlice, removeSlice, setHoveredId, colorForId]);

    return (
      <section {...bind} {...patchAttrs(isPatched, pulseKey)} aria-label={props.title} className={`forma-reveal flex flex-col gap-2.5 ${patchClass(isPatched, pulseKey)}`}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5">
          <h3 className="font-[family-name:var(--font-display)] text-[14px] font-semibold leading-5 tracking-[-0.015em] text-[var(--fg)]">{props.title}</h3>
          <span className="whitespace-nowrap text-[13px] font-semibold leading-5 tabular-nums text-[var(--fg)]">{`${display}${unit}`}</span>
        </div>
        <div className="overflow-hidden rounded-[18px] border border-[color:var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
          <div className="flex flex-col gap-3 px-4 py-3"><BudgetStatusBar store={store} lang={lang} /></div>
          <div className="forma-budget-rows divide-y divide-[color:var(--line)]">
            <BudgetContext.Provider value={value}><BudgetControlContext.Provider value={store}>{renderNode(props.slices ?? [])}</BudgetControlContext.Provider></BudgetContext.Provider>
          </div>
        </div>
      </section>
    );
  },
});
