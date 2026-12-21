import "@/styles/matrix-edit.css";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { SourceBinding } from "@openuidev/react-lang";
import { usePanelPresence } from "@/components/studio/Popup";
import { Pencil, X } from "lucide-react";
import { FormaRange } from "./FormaRange";
import { LiquidValue, useDeferredRemove, useRangeDragActive } from "./interactiveMotion";
import { matrixLabels, type MatrixLanguage } from "./matrixLabels";
import { useMatrixTipping, type CriterionTip } from "./matrixTipping";
import { useWeightedMatrix, type WeightedCriterion } from "./weightedContext";

export const MATRIX_FIELD_CLS = "forma-field-flat min-h-11 min-w-0 rounded-lg border border-[color:var(--control-edge)] bg-[var(--surface)] px-2.5 py-1.5 text-sm text-[var(--fg)] outline-none";

export function focusNextFrame(el: HTMLInputElement | null): () => void {
  if (!el) return () => undefined;
  let raf = 0;
  if (typeof requestAnimationFrame === "function") raf = requestAnimationFrame(() => el.focus({ preventScroll: true }));
  else el.focus({ preventScroll: true });
  return () => { if (raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf); };
}

export interface CriterionLabelProps {
  id: string;
  label: string;
  canRename: boolean;
  lang: MatrixLanguage;
  onRename?: (id: string, label: string) => void;
}

/** Inline criterion label: plain text when read-only, click-to-rename flat input when editable. */
export function CriterionLabel({ id, label, canRename, lang, onRename }: CriterionLabelProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(label);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cancelledRef = useRef(false);
  const fr = lang === "fr";
  useEffect(() => { if (editing) { cancelledRef.current = false; inputRef.current?.select(); } }, [editing]);

  if (!canRename || !onRename) return <span className="matrix-criterion-label">{label}</span>;
  const commit = () => {
    if (cancelledRef.current) return;
    const clean = draft.trim();
    if (clean && clean !== label) onRename(id, clean);
    setEditing(false);
  };
  if (editing) {
    return (
      <input ref={inputRef} type="text" maxLength={48} value={draft} autoFocus
        aria-label={fr ? `Renommer ${label}` : `Rename ${label}`}
        onChange={(e) => setDraft(e.currentTarget.value)} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); commit(); }
          else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelledRef.current = true; setDraft(label); setEditing(false); }
        }}
        className="matrix-criterion-input forma-field-flat" />
    );
  }
  return (
    <button type="button" aria-label={fr ? `Renommer ${label}` : `Rename ${label}`}
      onClick={() => { setDraft(label); setEditing(true); }}
      className="matrix-criterion-label matrix-criterion-rename-btn forma-focus-glow">
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
      <Pencil aria-hidden="true" className="matrix-criterion-pencil" strokeWidth={2} />
    </button>
  );
}

export interface CriterionSliderRowProps {
  id: string;
  label: string;
  weight: number;
  defaultWeight?: number;
  onChange: (next: number) => void;
  onRemove?: () => void;
  bindProps?: SourceBinding;
  isCustom?: boolean;
}

/** Shared criterion track row used by both OpenUI MatrixCriterion and persisted CustomCriterionRow. */
export function CriterionSliderRow({ id, label, weight, defaultWeight, onChange, onRemove, bindProps, isCustom = false }: CriterionSliderRowProps) {
  const ctx = useWeightedMatrix();
  const tipping = useMatrixTipping();
  const rangeDrag = useRangeDragActive();
  const lang = ctx?.lang ?? "en", labels = matrixLabels[lang];
  const canRename = Boolean(ctx?.canEdit && ctx.renameCriterion);
  const index = ctx?.criteria.findIndex((entry) => entry.id === id) ?? -1;
  const share = index >= 0 ? Math.round((ctx?.normalizedWeights[index] ?? 0) * 100) : 0;
  const previewShare = index >= 0 && ctx?.previewWeights?.[index] !== undefined ? Math.round(ctx.previewWeights[index]! * 100) : null;
  const tips = index >= 0 ? tipping.byCriterion[index] ?? [] : [];
  const nearestTip = index >= 0 ? tipping.nearest[index] ?? null : null;
  const ink = nearestTip !== null && tipping.nearestCriterionIndex === index;
  const tipLabel = nearestTip ? labels.tip(nearestTip.challengerName, nearestTip.direction, nearestTip.share) : undefined;
  const isLinked = index >= 0 && ctx?.hoveredCriterionIndex === index;
  const tipRatio = nearestTip ? Math.max(0, Math.min(1, nearestTip.rawWeight / 100)) : 0.5;
  const tipTx = `${(-tipRatio * 100).toFixed(2)}%`;
  const tipsOpen = tips.length > 0;
  const tipsPresent = usePanelPresence(tipsOpen, 200);
  const lastTipsRef = useRef<{ tips: readonly CriterionTip[]; inkDir: string | null }>({ tips, inkDir: null });
  if (tipsOpen) lastTipsRef.current = { tips, inkDir: nearestTip && ink ? nearestTip.direction : null };
  const shownTips = tipsOpen ? tips : lastTipsRef.current.tips;
  const shownInkDir = tipsOpen ? (nearestTip && ink ? nearestTip.direction : null) : lastTipsRef.current.inkDir;
  const tipLabelOpen = Boolean(nearestTip && tipLabel);
  const tipLabelPresent = usePanelPresence(tipLabelOpen, 200);
  const lastTipMetaRef = useRef<{ label: string; ink: boolean; ratio: number; tx: string } | null>(null);
  if (tipLabelOpen && tipLabel) lastTipMetaRef.current = { label: tipLabel, ink, ratio: tipRatio, tx: tipTx };
  const shownTipMeta = tipLabelOpen && tipLabel ? { label: tipLabel, ink, ratio: tipRatio, tx: tipTx } : lastTipMetaRef.current;
  const removeBtn = onRemove && ctx?.canEdit ? (
    <button type="button" aria-label={labels.remove(label)} onClick={onRemove} className="matrix-criterion-remove forma-press forma-focus-glow">
      <X aria-hidden="true" className="size-3.5" strokeWidth={2} />
    </button>
  ) : null;

  if (ctx?.criterionCount === 1) {
    return (
      <div {...bindProps} data-criterion-id={isCustom ? undefined : id} className="flex min-w-0 items-center justify-between gap-2 px-3.5 py-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          {canRename ? <CriterionLabel id={id} label={label} canRename lang={lang} onRename={ctx.renameCriterion} />
            : <span className="min-w-0 [overflow-wrap:anywhere] text-base font-medium leading-snug text-[var(--fg)]">{label}</span>}
          <span className="text-sm leading-snug text-[var(--fg-muted)]">{labels.sole}</span>
        </div>
        {removeBtn}
      </div>
    );
  }
  const shareText = previewShare !== null ? labels.share(previewShare) : labels.share(share);
  const shareEl = (
    <span className="matrix-criterion-share" data-preview={previewShare !== null && previewShare !== share ? "true" : "false"}>
      <LiquidValue text={shareText} active={!rangeDrag.dragging} />
    </span>
  );
  return (
    <div {...bindProps} title={tipLabel} data-criterion-id={isCustom ? undefined : id} data-matrix-criterion="" data-linked={isLinked ? "true" : "false"}
      onPointerEnter={() => { if (index >= 0) ctx?.setHoveredCriterionIndex(index); }}
      onPointerLeave={() => { if (ctx?.hoveredCriterionIndex === index) ctx?.setHoveredCriterionIndex(null); }}
      onFocus={() => { if (index >= 0) ctx?.setHoveredCriterionIndex(index); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget) && ctx?.hoveredCriterionIndex === index) ctx?.setHoveredCriterionIndex(null); }}
      className="matrix-criterion">
      <div className="matrix-criterion-head">
        <CriterionLabel id={id} label={label} canRename={canRename} lang={lang} onRename={ctx?.renameCriterion} />
        {removeBtn ? <span className="matrix-criterion-head-end">{shareEl}{removeBtn}</span> : shareEl}
      </div>
      <div className="matrix-track" onPointerDownCapture={rangeDrag.onPointerDownCapture}>
        <FormaRange min={0} max={100} step={5} value={weight} defaultValue={defaultWeight} showOriginMark={tips.length === 0}
          previewValue={index >= 0 ? (ctx?.previewRawWeights?.[index] ?? null) : null} marksDimmed={ctx?.selectedDominated ?? false}
          ariaLabel={labels.weight(label)} ariaValuetext={tipLabel ? `${labels.share(share)}, ${tipLabel}` : labels.share(share)} onChange={onChange} />
        {tipsPresent && shownTips.length > 0 ? (
          <span aria-hidden="true" className="matrix-tip-rail">
            {shownTips.map((tip) => (
              <span key={tip.direction} className="matrix-tip-tick" data-tone={tip.direction === shownInkDir ? "ink" : "muted"}
                data-closing={!tipsOpen ? "true" : undefined} style={{ left: `${tip.rawWeight}%`, "--tip-index": index } as CSSProperties} />
            ))}
          </span>
        ) : null}
      </div>
      <div className="matrix-tip-row">
        {tipLabelPresent && shownTipMeta ? (
          <span className="matrix-tip-label" data-tone={shownTipMeta.ink ? "ink" : "muted"} title={shownTipMeta.label}
            data-closing={!tipLabelOpen ? "true" : undefined}
            style={{ "--tip-ratio": shownTipMeta.ratio, "--tip-tx": shownTipMeta.tx, "--tip-index": index } as CSSProperties}>
            {shownTipMeta.label}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** User-added criterion row with FormaRange weight slider, live share, rename & remove. */
export function CustomCriterionRow({ criterion }: { criterion: WeightedCriterion }) {
  const ctx = useWeightedMatrix();
  const originRef = useRef(criterion.weight);
  const removeAnim = useDeferredRemove(() => ctx?.removeCustomCriterion?.(criterion.id), 220);
  return (
    <div data-criterion-id={criterion.id} data-open={!removeAnim.closing ? "true" : "false"} data-closing={removeAnim.closing ? "true" : undefined}
      aria-hidden={removeAnim.closing || undefined} inert={removeAnim.closing || undefined} className="forma-liquid-expand matrix-custom-enter">
      <div className="forma-liquid-inner">
        <CriterionSliderRow id={criterion.id} label={criterion.label} weight={criterion.weight} defaultWeight={originRef.current} isCustom
          onChange={(next) => criterion.setWeight?.(next)} onRemove={removeAnim.trigger} />
      </div>
    </div>
  );
}

/** Smooth `0fr <-> 1fr` error alert that retains its last message during the 200ms collapse. */
export function MatrixErrorAlert({ error, spacing = "pb-2" }: { error: string | null; spacing?: "pb-2" | "pb-2.5" }) {
  const [rendered, setRendered] = useState<string | null>(error);
  const open = Boolean(error);
  useEffect(() => {
    if (error) { setRendered(error); return; }
    const timer = setTimeout(() => setRendered(null), 200);
    return () => clearTimeout(timer);
  }, [error]);
  const text = error ?? rendered;
  return (
    <div className="forma-liquid-expand" data-open={open ? "true" : "false"} aria-hidden={!open} inert={!open}>
      <div className="forma-liquid-inner">
        {text ? (
          <p role={open ? "alert" : undefined} className={`${spacing} text-[12px] font-medium leading-4 text-[var(--prism-warm)]`}>
            {text}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Quiet `+ Add criterion` row inside `.matrix-criteria` with smooth `0fr <-> 1fr` liquid expand. */
export function WeightedAddCriterionForm() {
  const ctx = useWeightedMatrix();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [weight, setWeight] = useState("50");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const restoreRef = useRef(false);
  useEffect(() => (open ? focusNextFrame(inputRef.current) : undefined), [open]);
  useLayoutEffect(() => { if (!open && restoreRef.current) { restoreRef.current = false; openerRef.current?.focus({ preventScroll: true }); } }, [open]);

  if (!ctx?.canEdit || !ctx.addCustomCriterion) return null;
  const fr = ctx.lang === "fr";
  const close = () => { restoreRef.current = true; setOpen(false); setLabel(""); setWeight("50"); setError(null); };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const clean = label.trim();
    if (!clean) { setError(fr ? "Entre un nom de critère." : "Enter a criterion name."); inputRef.current?.focus({ preventScroll: true }); return; }
    const n = Number(weight.trim() === "" ? "50" : weight);
    if (!Number.isFinite(n) || n < 0 || n > 100) { setError(fr ? "Le poids doit être entre 0 et 100." : "Weight must be from 0 to 100."); return; }
    ctx.addCustomCriterion?.(clean, n);
    close();
  };
  return (
    <div className="flex flex-col">
      <div className="forma-liquid-expand" data-open={!open ? "true" : "false"} aria-hidden={open} inert={open}>
        <div className="forma-liquid-inner">
          <button ref={openerRef} type="button" onClick={() => setOpen(true)} className="matrix-add-crit-btn forma-press forma-focus-glow">{fr ? "+ Ajouter un critère" : "+ Add criterion"}</button>
        </div>
      </div>
      <div className="forma-liquid-expand" data-open={open ? "true" : "false"} aria-hidden={!open} inert={!open}>
        <div className="forma-liquid-inner">
          <form noValidate onSubmit={submit} aria-label={fr ? "Ajouter un critère" : "Add a criterion"}
            onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } }} className="matrix-add-crit-form">
            <div className="flex flex-wrap items-center gap-2">
              <input ref={inputRef} type="text" maxLength={48} value={label} placeholder={fr ? "Nom du critère" : "Criterion name"}
                aria-label={fr ? "Nom du critère" : "Criterion name"} onChange={(e) => { setLabel(e.currentTarget.value); if (error) setError(null); }}
                className={`${MATRIX_FIELD_CLS} flex-1`} />
              <label className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
                <span className="text-[12px] text-[var(--fg-muted)]">{fr ? "Poids" : "Weight"}</span>
                <input type="number" min={0} max={100} step={5} value={weight} aria-label={fr ? "Poids initial" : "Initial weight"}
                  onChange={(e) => { setWeight(e.currentTarget.value); if (error) setError(null); }} className={`${MATRIX_FIELD_CLS} w-[4.2rem] text-right tabular-nums`} />
              </label>
            </div>
            <div className="flex flex-col">
              <MatrixErrorAlert error={error} spacing="pb-2.5" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} className="forma-press forma-focus-glow min-h-11 rounded-lg px-3 text-sm font-medium text-[var(--fg-muted)] [@media(hover:hover)]:hover:text-[var(--fg)]">{fr ? "Annuler" : "Cancel"}</button>
                <button type="submit" className="forma-press forma-focus-glow min-h-11 rounded-xl bg-[var(--accent)] px-3.5 text-sm font-medium text-[var(--accent-fg)]">{fr ? "Ajouter" : "Add"}</button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
