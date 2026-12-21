import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { defineComponent, reactive, useStateField, type SourceBinding } from "@openuidev/react-lang";
import { z } from "zod";
import { clamp, formatNumber } from "../../format";
import { useFormaHost } from "../../hostContext";
import {
  BudgetControlContext,
  extractCurrencyAmountFromLabel,
  formatSliceShare,
  sliceColorForIndex,
  useBudget,
  type BudgetTone,
} from "./budgetContext";
import { FormaRange } from "./FormaRange";
import { BudgetDragContext, LiquidValue, useRangeDragActive } from "./interactiveMotion";

interface BudgetSliceRowProps {
  id: string;
  domId: string;
  label: string;
  pct: number;
  displayAmount: number;
  showDecimals: boolean;
  target: number | null;
  unit: string;
  symbol: string;
  readOnly: boolean;
  lang: "fr" | "en";
  sliceColor: string;
  hoverState: 0 | 1 | 2;
  origin: number | undefined;
  bindAttrs: SourceBinding | undefined;
  onRangeChange: (next: number) => void;
  onCommitPct: (next: number, animate?: boolean) => void;
  onHoverEnter: (id: string) => void;
  onHoverLeave: (id: string) => void;
}

const BudgetSliceRow = memo(function BudgetSliceRow({
  id, domId, label, pct, displayAmount, showDecimals, target, unit, symbol, readOnly, lang,
  sliceColor, hoverState, origin, bindAttrs, onRangeChange, onCommitPct, onHoverEnter, onHoverLeave,
}: BudgetSliceRowProps) {
  const fr = lang === "fr";
  const barDragging = useContext(BudgetDragContext);
  const rangeDrag = useRangeDragActive();
  const liquidActive = !rangeDrag.dragging && !barDragging;
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState("");
  const cancelRef = useRef(false), doneRef = useRef(false), restoreFocusRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    if (!editing && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      triggerRef.current?.focus({ preventScroll: true });
    }
  }, [editing]);

  const beginEdit = () => {
    if (readOnly) return;
    cancelRef.current = false;
    doneRef.current = false;
    setDraft(String(Math.round(pct * 10) / 10));
    setEditing(true);
  };
  const commitEdit = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    setEditing(false);
    if (cancelRef.current) { cancelRef.current = false; return; }
    const parsed = Number.parseFloat(draft.replace(",", "."));
    if (draft.trim().length > 0 && Number.isFinite(parsed)) onCommitPct(clamp(parsed, 0, 100), true);
  };

  const share = formatSliceShare(displayAmount, symbol, unit, lang, showDecimals);
  const targetMarks = useMemo(() => (target !== null ? [{ value: target, kind: "target" as const }] : undefined), [target]);
  const isHighlighted = hoverState === 1;
  const isDimmed = hoverState === 2;
  const editLabel = fr ? `Modifier le pourcentage de ${label}` : `Edit ${label} percentage`;
  const pctDecimals = Math.abs(pct - Math.round(pct)) < 0.05 ? 0 : 1;
  const pctStr = formatNumber(pct, pctDecimals);
  const pctText = fr ? `${pctStr.replace(".", ",")}\u202f%` : `${pctStr}%`;

  return (
    <div
      id={domId}
      {...(bindAttrs ?? {})}
      style={{ "--ink-data": sliceColor, contain: "layout style" } as CSSProperties}
      onPointerEnter={(event) => { if (event.pointerType === "mouse") onHoverEnter(id); }}
      onPointerLeave={(event) => { if (event.pointerType === "mouse") onHoverLeave(id); }}
      className={`flex flex-col gap-0.5 [@media(pointer:coarse)]:gap-1 px-4 py-2 last:pb-3 last:rounded-b-[17px] [@media(pointer:coarse)]:py-2.5 transition-[background-color,opacity] duration-[180ms] ease-[var(--ease-tactile)] motion-reduce:transition-none ${isHighlighted ? "bg-[var(--surface-hover)]" : ""} ${isDimmed ? "opacity-70" : ""}`}
    >
      <div className="relative z-20 flex items-center gap-2">
        <span aria-hidden="true" className="h-3.5 w-1.5 shrink-0 rounded-full transition-transform duration-[180ms] ease-[var(--ease-tactile)] motion-reduce:transition-none"
          style={{ backgroundColor: sliceColor, transform: isHighlighted ? "scaleY(1.18)" : undefined }} />
        <span className="min-w-0 flex-1 whitespace-normal break-words text-[13px] font-medium leading-5 text-[var(--fg)]">{label}</span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] leading-5 tabular-nums">
          <span data-testid={`budget-slice-amount-${id}`} className="font-medium text-[var(--fg-muted)]">
            <LiquidValue text={share} active={liquidActive} />
          </span>
          {editing ? (
            <input type="number" inputMode="decimal" min={0} max={100} step="any" value={draft} autoFocus aria-label={editLabel}
              onFocus={(event) => event.currentTarget.select()} onChange={(event) => setDraft(event.currentTarget.value)} onBlur={commitEdit}
              onKeyDown={(event) => {
                if (event.key === "Enter") { event.preventDefault(); restoreFocusRef.current = true; commitEdit(); }
                else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancelRef.current = true; restoreFocusRef.current = true; setEditing(false); }
              }}
              className="forma-field-flat min-h-[28px] max-[639px]:min-h-[44px] [@media(pointer:coarse)]:min-h-[44px] w-[4.25rem] shrink-0 rounded-[8px] border border-[color:var(--control-edge)] bg-[var(--surface)] px-1.5 py-0.5 text-right text-[13px] max-sm:text-[16px] font-semibold leading-5 tabular-nums text-[var(--fg)] outline-none" />
          ) : (
            <button ref={triggerRef} type="button" disabled={readOnly} onClick={beginEdit}
              title={readOnly ? undefined : (fr ? "Cliquer pour saisir un pourcentage exact" : "Click to type exact percentage")}
              aria-label={editLabel}
              className="group forma-press forma-focus-glow inline-flex min-h-[28px] min-w-[44px] max-[639px]:min-h-[44px] [@media(pointer:coarse)]:min-h-[44px] shrink-0 cursor-text items-center justify-end rounded-[10px] py-0.5 [@media(pointer:coarse)]:py-1.5 pl-1 outline-none disabled:cursor-default">
              <span className="inline-flex items-center justify-end rounded-[8px] border border-[color:var(--line)] bg-[var(--surface-alt)] px-2 py-0.5 text-right text-[13px] font-semibold leading-4 tabular-nums text-[var(--fg)] transition-colors duration-150 motion-reduce:transition-none [@media(hover:hover)]:group-hover:border-[color:var(--line-strong)] [@media(hover:hover)]:group-hover:bg-[var(--surface-hover)] [@media(hover:hover)]:group-disabled:group-hover:border-[color:var(--line)] [@media(hover:hover)]:group-disabled:group-hover:bg-[var(--surface-alt)]">
                <LiquidValue text={pctText} active={liquidActive} />
              </span>
            </button>
          )}
        </span>
      </div>
      <div onPointerDownCapture={rangeDrag.onPointerDownCapture} className="-my-2 [@media(pointer:coarse)]:my-0">
        <FormaRange min={0} max={100} step={1} value={pct} defaultValue={origin} showOriginMark={false} disabled={readOnly} marks={targetMarks} ariaLabel={label} onChange={onRangeChange} />
      </div>
    </div>
  );
});

export const BudgetSlice = defineComponent({
  name: "BudgetSlice",
  description:
    'One allocation inside BudgetSplit: id, label, 0–100 percentage $variable slider, optional targetPct, optional tone, and optional exact line amount (pass exact invoice/CSV line price as the 6th argument so exact amounts like 49.00 or 18.50 display verbatim without percentage rounding error). Do not use outside BudgetSplit.',
  props: z.object({
    id: z.string(),
    label: z.string(),
    pct: reactive(z.number()),
    targetPct: z.number().nullable().optional(),
    tone: z.enum(["neutral", "positive", "signal", "warning"]).nullable().optional(),
    amount: z.number().nullable().optional(),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const ctx = useBudget();
    const lang = ctx?.lang ?? host?.lang ?? "en";
    const id = props.id;
    const field = useStateField(id, props.pct);
    const control = useContext(BudgetControlContext);
    const readOnly = Boolean(ctx?.readOnly ?? host?.readOnly);
    const hoverState = useSyncExternalStore(control ? control.subscribeHover : () => () => undefined, control ? () => control.getHoverState(id) : () => 0 as const, () => 0 as const);
    const sliceColor = useSyncExternalStore(control ? control.subscribeOrder : () => () => undefined, control ? () => control.colorForId(id) : () => sliceColorForIndex(0), () => sliceColorForIndex(0));
    const total = ctx?.total ?? 0;
    const rawPct = clamp(Number.isFinite(field.value) ? field.value : 0, 0, 100);
    const [manualPct, setManualPct] = useState(false);

    const explicitAmount = typeof props.amount === "number" && Number.isFinite(props.amount) && props.amount >= 0 ? props.amount : null;
    useEffect(() => { setManualPct(false); }, [explicitAmount]);

    const exactAmount = !manualPct
      ? (explicitAmount ?? extractCurrencyAmountFromLabel(props.label, total, rawPct))
      : null;
    const effectivePct = exactAmount !== null && total > 0 ? clamp((exactAmount / total) * 100, 0, 100) : rawPct;
    const displayAmount = exactAmount !== null ? exactAmount : Math.round(total * rawPct) / 100;
    const totalHasCents = Math.round(total * 100) % 100 !== 0;
    const amountHasCents = Math.round(displayAmount * 100) % 100 !== 0;
    const showDecimals = totalHasCents || amountHasCents;

    const originRef = useRef<number | null>(null);
    if (originRef.current === null && Number.isFinite(effectivePct)) originRef.current = effectivePct;
    const tone: BudgetTone = props.tone ?? "neutral";
    const register = ctx?.registerSlice, remove = ctx?.removeSlice;
    const setValueRef = useRef(field.setValue); setValueRef.current = field.setValue;
    const entryMetaRef = useRef({ register, id, label: props.label, tone, readOnly });
    entryMetaRef.current = { register, id, label: props.label, tone, readOnly };

    const commitPct = useCallback((next: number, animate = false) => {
      const m = entryMetaRef.current;
      if (m.readOnly) return;
      setManualPct(true);
      m.register?.({ id: m.id, label: m.label, pct: next, tone: m.tone }, animate);
      setValueRef.current(next);
    }, []);
    const handleRangeChange = useCallback((next: number) => commitPct(next, false), [commitPct]);
    const handleHoverEnter = useCallback((sliceId: string) => { control?.setHovered(sliceId); }, [control]);
    const handleHoverLeave = useCallback((sliceId: string) => { if (control?.getHovered() === sliceId) control.setHovered(null); }, [control]);

    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => { register?.({ id, label: props.label, pct: effectivePct, tone }, false); }, [register, id, props.label, effectivePct, tone]);
    useLayoutEffect(() => {
      const syncValue = (next: number) => {
        setManualPct(true);
        setValueRef.current(next);
      };
      control?.registerSetter(id, syncValue);
      return () => control?.removeSetter(id);
    }, [control, id]);

    const target = typeof props.targetPct === "number" && Number.isFinite(props.targetPct) ? props.targetPct : null;
    const bindAttrs = useMemo(() => (bindSource ? bindSource() : undefined), [bindSource]);

    return (
      <BudgetSliceRow
        id={id}
        domId={ctx?.domIdFor(id) ?? `budget-slice-${id}`}
        label={props.label}
        pct={effectivePct}
        displayAmount={displayAmount}
        showDecimals={showDecimals}
        target={target}
        unit={ctx?.unit ?? ""}
        symbol={ctx?.symbol ?? ""}
        readOnly={readOnly}
        lang={lang}
        sliceColor={sliceColor}
        hoverState={hoverState}
        origin={originRef.current ?? undefined}
        bindAttrs={bindAttrs}
        onRangeChange={handleRangeChange}
        onCommitPct={commitPct}
        onHoverEnter={handleHoverEnter}
        onHoverLeave={handleHoverLeave}
      />
    );
  },
});
