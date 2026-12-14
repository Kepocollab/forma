import { memo, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { defineComponent, reactive, useStateField, type SourceBinding } from "@openuidev/react-lang";
import { z } from "zod";
import { formatCentsValue } from "../../contextFunctions";
import { clamp } from "../../format";
import { useFormaHost } from "../../hostContext";
import { BudgetControlContext, formatShare, sliceColorForIndex, useBudget, type BudgetTone } from "./budgetContext";
import { FormaRange } from "./FormaRange";

interface BudgetSliceRowProps {
  id: string;
  domId: string;
  label: string;
  pct: number;
  target: number | null;
  total: number;
  unit: string;
  symbol: string;
  readOnly: boolean;
  fr: boolean;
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
  id, domId, label, pct, target, total, unit, symbol, readOnly, fr,
  sliceColor, hoverState, origin, bindAttrs, onRangeChange, onCommitPct, onHoverEnter, onHoverLeave,
}: BudgetSliceRowProps) {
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
    setDraft(String(Math.round(pct)));
    setEditing(true);
  };
  const commitEdit = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    setEditing(false);
    if (cancelRef.current) { cancelRef.current = false; return; }
    const parsed = Number.parseFloat(draft);
    if (draft.trim().length > 0 && Number.isFinite(parsed)) onCommitPct(clamp(parsed, 0, 100), true);
  };

  const amount = (total * pct) / 100;
  const unitTrimmed = unit.trim();
  const share = symbol && (unitTrimmed === "/ mo" || unitTrimmed === "/ mois") && !Number.isInteger(amount)
    ? formatCentsValue(Math.round(Math.round(total * 100) * pct / 100), symbol)
    : formatShare(amount, symbol, unit);
  const targetMarks = useMemo(() => (target !== null ? [{ value: target, kind: "target" as const }] : undefined), [target]);
  const isHighlighted = hoverState === 1;
  const isDimmed = hoverState === 2;
  const editLabel = fr ? `Modifier le pourcentage de ${label}` : `Edit ${label} percentage`;
  const pctText = fr ? `${Math.round(pct)}\u202f%` : `${Math.round(pct)}%`;

  return (
    <div
      id={domId}
      {...(bindAttrs ?? {})}
      style={{ "--ink-data": sliceColor, contain: "layout style" } as CSSProperties}
      onPointerEnter={() => onHoverEnter(id)}
      onPointerLeave={() => onHoverLeave(id)}
      className={`flex flex-col gap-1 px-4 py-2 ${isHighlighted ? "bg-[var(--surface-hover)]" : ""} ${isDimmed ? "opacity-70" : ""}`}
    >
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="h-3.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: sliceColor, boxShadow: isHighlighted ? `0 0 10px ${sliceColor}` : undefined, transform: isHighlighted ? "scaleY(1.18)" : undefined }} />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-5 text-[var(--fg)]">{label}</span>
        {target !== null && Math.round(pct) !== Math.round(target) ? (
          <span className="shrink-0 text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]">{fr ? `cible ${Math.round(target)}\u202f%` : `target ${Math.round(target)}%`}</span>
        ) : null}
        <span className="inline-flex shrink-0 items-center gap-1 text-[13px] leading-5 tabular-nums">
          <span className="font-medium text-[var(--fg-muted)]">{share}</span>
          {editing ? (
            <input type="number" inputMode="decimal" min={0} max={100} step={1} value={draft} autoFocus aria-label={editLabel}
              onFocus={(event) => event.currentTarget.select()} onChange={(event) => setDraft(event.currentTarget.value)} onBlur={commitEdit}
              onKeyDown={(event) => {
                if (event.key === "Enter") { event.preventDefault(); restoreFocusRef.current = true; commitEdit(); }
                else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancelRef.current = true; restoreFocusRef.current = true; setEditing(false); }
              }}
              className="forma-focus-glow min-h-[44px] w-[4rem] shrink-0 rounded-[8px] border border-[color:var(--signal)] bg-[var(--surface)] px-1.5 py-0.5 text-right text-[13px] max-sm:text-[16px] font-semibold leading-5 tabular-nums text-[var(--fg)] outline-none" />
          ) : (
            <button ref={triggerRef} type="button" disabled={readOnly} onClick={beginEdit}
              title={readOnly ? undefined : (fr ? "Cliquer pour saisir un pourcentage exact" : "Click to type exact percentage")}
              aria-label={editLabel}
              className="group forma-focus-glow inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-text items-center justify-end rounded-[10px] py-1.5 pl-1 outline-none disabled:cursor-default">
              <span className="inline-flex items-center justify-end rounded-[8px] border border-[color:var(--line)] bg-[var(--surface-alt)] px-2 py-0.5 text-right text-[13px] font-semibold leading-4 tabular-nums text-[var(--fg)] transition-colors duration-150 group-hover:border-[color:var(--line-strong)] group-hover:bg-[var(--surface-hover)] group-disabled:group-hover:border-[color:var(--line)] group-disabled:group-hover:bg-[var(--surface-alt)]">
                {pctText}
              </span>
            </button>
          )}
        </span>
      </div>
      <FormaRange min={0} max={100} step={1} value={pct} defaultValue={origin} disabled={readOnly} marks={targetMarks} ariaLabel={label} onChange={onRangeChange} />
    </div>
  );
});

export const BudgetSlice = defineComponent({
  name: "BudgetSlice",
  description: 'One allocation inside BudgetSplit: a label, a 0–100 percentage $variable slider, an optional targetPct and a tone for its dot and bar segment. Its amount recalculates from the split total as the slider moves. Do not use outside BudgetSplit.',
  props: z.object({ id: z.string(), label: z.string(), pct: reactive(z.number()), targetPct: z.number().optional(), tone: z.enum(["neutral", "positive", "signal", "warning"]).optional() }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const fr = (host?.lang ?? "en") === "fr", id = props.id;
    const field = useStateField(id, props.pct), ctx = useBudget(), control = useContext(BudgetControlContext);
    const readOnly = Boolean(ctx?.readOnly ?? host?.readOnly);
    const hoverState = useSyncExternalStore(control ? control.subscribeHover : () => () => undefined, control ? () => control.getHoverState(id) : () => 0 as const, () => 0 as const);
    const sliceColor = useSyncExternalStore(control ? control.subscribeOrder : () => () => undefined, control ? () => control.colorForId(id) : () => sliceColorForIndex(0), () => sliceColorForIndex(0));
    const pct = clamp(Number.isFinite(field.value) ? field.value : 0, 0, 100);
    const originRef = useRef<number | null>(null);
    if (originRef.current === null && Number.isFinite(field.value)) originRef.current = pct;
    const tone: BudgetTone = props.tone ?? "neutral";
    const register = ctx?.registerSlice, remove = ctx?.removeSlice;
    const setValueRef = useRef(field.setValue); setValueRef.current = field.setValue;
    const entryMetaRef = useRef({ register, id, label: props.label, tone, readOnly });
    entryMetaRef.current = { register, id, label: props.label, tone, readOnly };

    const commitPct = useCallback((next: number, animate = false) => {
      const m = entryMetaRef.current;
      if (m.readOnly) return;
      m.register?.({ id: m.id, label: m.label, pct: next, tone: m.tone }, animate);
      setValueRef.current(next);
    }, []);
    const handleRangeChange = useCallback((next: number) => commitPct(next, false), [commitPct]);
    const handleHoverEnter = useCallback((sliceId: string) => { control?.setHovered(sliceId); }, [control]);
    const handleHoverLeave = useCallback((sliceId: string) => { if (control?.getHovered() === sliceId) control.setHovered(null); }, [control]);

    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => { register?.({ id, label: props.label, pct, tone }, false); }, [register, id, props.label, pct, tone]);
    useLayoutEffect(() => {
      const syncValue = (next: number) => setValueRef.current(next);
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
        pct={pct}
        target={target}
        total={ctx?.total ?? 0}
        unit={ctx?.unit ?? ""}
        symbol={ctx?.symbol ?? ""}
        readOnly={readOnly}
        fr={fr}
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
