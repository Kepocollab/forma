import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { action, defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { Pencil, X } from "lucide-react";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { z } from "zod";
import { clamp } from "../../format";
import type { ActionValue } from "../../types";
import { hasScores, useWeightedMatrix, weightedScore, type WeightedCandidate, type WeightedCriterion } from "./weightedContext";
import { FormaRange } from "./FormaRange";
import { matrixLabels, type MatrixLanguage } from "./matrixLabels";
import { useMatrixTipping } from "./matrixTipping";
import { CheckGlyph } from "./CheckGlyph";
import { validateOptionInput } from "./WeightedAddForm";

const rankLabel = (rank: number): string => rank > 0 ? `#${rank}` : "—";
const isGenericMeta = (m: string): boolean => /^option\s+\d+$/i.test(m.trim());
const LEADER_TAG_TOKENS = new Set(["leader", "front runner", "#1", "en tête", "en tete"]);
function isLeaderTag(tag: string | undefined): boolean {
  const normalized = tag?.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim() ?? "";
  return LEADER_TAG_TOKENS.has(normalized);
}

function computeLeadDelta(ctx: ReturnType<typeof useWeightedMatrix>, id: string, score: number | null, rank: number): number | null {
  if (!ctx || rank !== 1 || score === null) return null;
  const weights = ctx.previewWeights ?? ctx.normalizedWeights;
  let bestOther = -Infinity;
  for (const entry of ctx.ranked) {
    if (entry.id === id || !hasScores(entry.scores, ctx.criteria.length)) continue;
    bestOther = Math.max(bestOther, weightedScore(entry.scores, weights));
  }
  return bestOther > -Infinity ? score - bestOther : null;
}

function leadBadgeText(leadDelta: number | null, lang: MatrixLanguage): string {
  if (leadDelta !== null && leadDelta > 0) return `#1 · +${leadDelta} ${leadDelta === 1 ? "pt" : "pts"}`;
  if (leadDelta === 0) return `#1 · ${lang === "fr" ? "Égalité" : "Tied"}`;
  return "#1";
}

function CandidateRowBody({
  name, rank, score, leadDelta, meta, badge, selected, lang,
}: { name: string; rank: number; score: number | null; leadDelta: number | null; meta: string; badge: string | null; selected: boolean; lang: MatrixLanguage }) {
  const labels = matrixLabels[lang];
  const isLeader = rank === 1 && score !== null;
  const showBadge = Boolean(badge && !meta.toLowerCase().startsWith(badge.toLowerCase()));
  return (
    <>
      {selected ? <span aria-hidden="true" className="absolute inset-y-3 left-1.5 w-[3px] rounded-full bg-[var(--signal)] shadow-[0_0_10px_var(--signal)]" /> : null}
      <span aria-hidden="true" className="w-6 shrink-0 pt-0.5 text-center text-sm font-medium leading-5 tabular-nums text-[var(--fg-muted)] @max-[17rem]:col-start-1 @max-[17rem]:row-start-1">
        {rankLabel(rank)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 @max-[17rem]:col-span-2 @max-[17rem]:row-start-2">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="min-w-0 [overflow-wrap:anywhere] text-base font-medium leading-snug text-[var(--fg)]">{name}</span>
          {isLeader ? (
            <span className="inline-flex shrink-0 items-center rounded-full border border-[color:color-mix(in_srgb,var(--positive)_35%,transparent)] bg-[var(--positive-soft)] px-2 py-0.5 text-[12px] font-semibold leading-4 tabular-nums text-[var(--positive)]">
              {leadBadgeText(leadDelta, lang)}
            </span>
          ) : null}
          {showBadge && <span className="min-w-0 [overflow-wrap:anywhere] text-sm leading-snug text-[var(--fg-muted)]">{badge}</span>}
          {meta && <span className="min-w-0 [overflow-wrap:anywhere] text-sm font-medium leading-snug tabular-nums text-[var(--fg-muted)]">{meta}</span>}
        </span>
        {score === null ? <span className="text-sm text-[var(--fg-muted)]">{labels.unranked}</span> : <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span aria-hidden="true" className="h-2 min-w-5 flex-1 overflow-hidden rounded-full bg-[var(--surface-hover)]">
            <span className={`block h-full w-full origin-left rounded-full transition-transform duration-[220ms] ease-[var(--ease-morph)] motion-reduce:transition-none ${isLeader ? "bg-[var(--ink-data,var(--signal))]" : "bg-[var(--control-edge)] opacity-55"}`} style={{ transform: `scaleX(${score / 100})` }} />
          </span>
          <span className="shrink-0 text-sm font-semibold leading-snug tabular-nums text-[var(--fg)]">{score}/100</span>
        </span>}
      </span>
      <CheckGlyph checked={selected} shape="circle" className="mt-0.5 @max-[17rem]:col-start-2 @max-[17rem]:row-start-1" />
    </>
  );
}

export const MatrixCriterion = defineComponent({
  name: "MatrixCriterion",
  description:
    "One decision criterion inside WeightedMatrix: a label and a 0–100 weight slider. Its normalized share recalculates live as the slider moves. Do not use outside WeightedMatrix.",
  props: z.object({ id: z.string(), label: z.string(), weight: reactive(z.number()) }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.id, props.weight);
    const ctx = useWeightedMatrix();
    const tipping = useMatrixTipping();
    const labels = matrixLabels[ctx?.lang ?? "en"];
    const weight = clamp(Number.isFinite(field.value) ? field.value : 0, 0, 100);
    const originRef = useRef<number | null>(null);
    if (originRef.current === null && Number.isFinite(field.value)) originRef.current = weight;
    const fieldRef = useRef(field);
    fieldRef.current = field;
    const setWeight = useCallback((next: number) => { fieldRef.current.setValue(clamp(next, 0, 100)); }, []);
    const handleRangeChange = useCallback((next: number) => fieldRef.current.setValue(next), []);
    const latest = useRef<WeightedCriterion>({ id: props.id, label: props.label, weight, setWeight });
    latest.current = { id: props.id, label: props.label, weight, setWeight };
    const register = ctx?.registerCriterion, remove = ctx?.removeCriterion, id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => { register?.(latest.current); }, [register, id, props.label, weight]);

    const index = ctx?.criteria.findIndex((entry) => entry.id === id) ?? -1;
    const share = index >= 0 ? Math.round((ctx?.normalizedWeights[index] ?? 0) * 100) : 0;
    const previewShare = index >= 0 && ctx?.previewWeights && ctx.previewWeights[index] !== undefined ? Math.round(ctx.previewWeights[index]! * 100) : null;
    const tips = index >= 0 ? tipping.byCriterion[index] ?? [] : [];
    const nearestTip = index >= 0 ? tipping.nearest[index] ?? null : null;
    const ink = nearestTip !== null && tipping.nearestCriterionIndex === index;
    const tipLabel = nearestTip ? labels.tip(nearestTip.challengerName, nearestTip.direction, nearestTip.share) : undefined;
    const isLinked = index >= 0 && ctx?.hoveredCriterionIndex === index;
    const tipTx = nearestTip && nearestTip.rawWeight > 62 ? "calc(-100% + 8px)" : nearestTip && nearestTip.rawWeight < 20 ? "-8px" : "-50%";

    if (ctx?.criterionCount === 1) return (
      <div {...(bindSource ? bindSource() : {})} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3.5 py-3">
        <span className="min-w-0 [overflow-wrap:anywhere] text-base font-medium leading-snug text-[var(--fg)]">{props.label}</span>
        <span className="text-sm leading-snug text-[var(--fg-muted)]">{labels.sole}</span>
      </div>
    );

    return (
      <div {...(bindSource ? bindSource() : {})} title={tipLabel} data-matrix-criterion=""
        data-linked={isLinked ? "true" : "false"}
        onPointerEnter={() => { if (index >= 0) ctx?.setHoveredCriterionIndex(index); }}
        onPointerLeave={() => { if (ctx?.hoveredCriterionIndex === index) ctx?.setHoveredCriterionIndex(null); }}
        onFocus={() => { if (index >= 0) ctx?.setHoveredCriterionIndex(index); }}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget) && ctx?.hoveredCriterionIndex === index) ctx?.setHoveredCriterionIndex(null); }}
        className="matrix-criterion">
        <div className="matrix-criterion-head">
          <span className="matrix-criterion-label">{props.label}</span>
          <span className="matrix-criterion-share" data-preview={previewShare !== null && previewShare !== share ? "true" : "false"}>
            {previewShare !== null ? labels.share(previewShare) : labels.share(share)}
          </span>
        </div>
        <div className="matrix-track">
          <FormaRange min={0} max={100} step={5} value={weight} defaultValue={originRef.current ?? undefined}
            previewValue={index >= 0 ? (ctx?.previewRawWeights?.[index] ?? null) : null} marksDimmed={ctx?.selectedDominated ?? false}
            ariaLabel={labels.weight(props.label)} ariaValuetext={tipLabel ? `${labels.share(share)}, ${tipLabel}` : labels.share(share)}
            onChange={handleRangeChange} />
          {tips.length > 0 ? (
            <span aria-hidden="true" className="matrix-tip-rail">
              {tips.map((tip) => (
                <span key={tip.direction} className="matrix-tip-tick"
                  data-tone={tip === nearestTip && ink ? "ink" : "muted"}
                  style={{ left: `${tip.rawWeight}%`, "--tip-index": index } as CSSProperties} />
              ))}
            </span>
          ) : null}
        </div>
        <div className="matrix-tip-row">
          {nearestTip && tipLabel ? (
            <span className="matrix-tip-label" data-tone={ink ? "ink" : "muted"} title={tipLabel}
              style={{ "--tip-ratio": nearestTip.rawWeight / 100, "--tip-tx": tipTx, "--tip-index": index } as CSSProperties}>
              {tipLabel}
            </span>
          ) : null}
        </div>
      </div>
    );
  },
});

export const MatrixCandidate = defineComponent({
  name: "MatrixCandidate",
  description:
    "One candidate inside WeightedMatrix: name, right-aligned meta, scores 0–100 in criterion order, one highlight and one tradeoff for the spotlight, optional tag and onSelect. Row shows only rank, name, tag, meta and score; highlight/tradeoff appear only in the spotlight for the selected option. Its weighted score recalculates live. Do not use outside WeightedMatrix.",
  props: z.object({ id: z.string(), name: z.string(), meta: z.string(), scores: z.array(z.number()), highlight: z.string(), tradeoff: z.string(), tag: z.string().optional(), onSelect: action().optional() }),
  component: ({ props, bindSource }) => {
    const ctx = useWeightedMatrix();
    const wave = useOpticalWave("signal");
    const scores = Array.isArray(props.scores) ? props.scores : [], scoresKey = scores.join(",");
    const selected = ctx ? ctx.selected === props.id : false, leader = ctx?.leader?.id === props.id;
    const rank = ctx ? ctx.rankedIds.indexOf(props.id) + 1 : 0;
    const score = ctx && hasScores(scores, ctx.criteria.length) ? weightedScore(scores, ctx.previewWeights ?? ctx.normalizedWeights) : null;
    const leadDelta = computeLeadDelta(ctx, props.id, score, rank);
    const latest = useRef<WeightedCandidate>({ id: props.id, name: props.name, meta: props.meta, scores, highlight: props.highlight, tradeoff: props.tradeoff, tag: props.tag });
    latest.current = { id: props.id, name: props.name, meta: props.meta, scores, highlight: props.highlight, tradeoff: props.tradeoff, tag: props.tag };
    const register = ctx?.registerCandidate, remove = ctx?.removeCandidate, id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => { register?.(latest.current); }, [register, id, props.name, props.meta, props.highlight, props.tradeoff, props.tag, scoresKey]);
    const press = (actionValue?: ActionValue) => ctx?.select(props.id, actionValue);
    const lang = ctx?.lang ?? "en", labels = matrixLabels[lang];
    const metaText = isGenericMeta(props.meta) ? "" : props.meta.trim(), tagText = props.tag?.trim() ?? "";
    const badge = !leader && tagText.length > 0 && !isLeaderTag(tagText) ? tagText : null;
    const ariaLabel = [props.name, metaText, leader ? labels.leader : rank > 0 ? rankLabel(rank) : "", badge ?? "", score === null ? labels.unranked : labels.score(score)].filter(Boolean).join(", ");
    return (
      <button {...(bindSource ? bindSource() : {})} type="button" role="radio" aria-label={ariaLabel} aria-checked={selected} data-candidate-id={props.id}
        style={{ order: rank > 0 ? rank - 1 : (ctx?.candidates.length ?? 0) }} onPointerDown={wave.onPointerDown}
        onClick={(event) => { if (!selected) wave.trigger(event); press(props.onSelect); }}
        className={`forma-wave-row forma-row-hover forma-focus-glow relative flex min-h-11 w-full cursor-pointer items-start gap-2 px-3 py-3 text-left @max-[17rem]:grid @max-[17rem]:grid-cols-[minmax(0,1fr)_auto] transition-colors duration-[180ms] active:bg-[var(--surface-hover)] ${selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"}`}>
        <CandidateRowBody name={props.name} rank={rank} score={score} leadDelta={leadDelta} meta={metaText} badge={badge} selected={selected} lang={lang} />
      </button>
    );
  },
});

/** User-added option row: identical layout to MatrixCandidate, with inline edit and remove. */
export function CustomCandidateRow({ candidate }: { candidate: WeightedCandidate }) {
  const ctx = useWeightedMatrix();
  const wave = useOpticalWave("signal");
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(candidate.name);
  const [meta, setMeta] = useState(candidate.meta);
  const [scores, setScores] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  if (!ctx) return null;
  const lang = ctx.lang, fr = lang === "fr", labels = matrixLabels[lang];
  const selected = ctx.selected === candidate.id, leader = ctx.leader?.id === candidate.id;
  const rank = ctx.rankedIds.indexOf(candidate.id) + 1;
  const score = hasScores(candidate.scores, ctx.criteria.length) ? weightedScore(candidate.scores, ctx.previewWeights ?? ctx.normalizedWeights) : null;
  const leadDelta = computeLeadDelta(ctx, candidate.id, score, rank);
  const metaText = isGenericMeta(candidate.meta) ? "" : candidate.meta.trim();
  const tagText = candidate.tag?.trim() ?? "";
  const badge = !leader && tagText.length > 0 && !isLeaderTag(tagText) ? tagText : null;
  const ariaLabel = [candidate.name, metaText, leader ? labels.leader : rank > 0 ? rankLabel(rank) : "", badge ?? labels.personal, score === null ? labels.unranked : labels.score(score)].filter(Boolean).join(", ");
  const order = rank > 0 ? rank - 1 : ctx.candidates.length;
  const startEdit = () => {
    setName(candidate.name);
    setMeta(candidate.meta);
    setScores(ctx.criteria.map((_, i) => (candidate.scores[i] !== undefined ? String(candidate.scores[i]) : "")));
    setError(null);
    setEditing(true);
  };
  const saveEdit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const res = validateOptionInput(name, ctx.criteria.map((_, i) => (scores[i] ?? "").trim()), lang);
    if (!res.ok) { setError(res.error); return; }
    ctx.updateCustomCandidate({ ...candidate, name: res.name, meta: meta.trim(), scores: res.scores, isCustom: true });
    setEditing(false);
  };
  if (editing) {
    const fieldCls = "forma-focus-glow min-h-11 min-w-0 rounded-lg border border-[color:var(--control-edge)] bg-[var(--surface)] px-2.5 py-1.5 text-sm text-[var(--fg)] outline-none";
    return (
      <form data-candidate-id={candidate.id} style={{ order }} noValidate onSubmit={saveEdit}
        onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setEditing(false); } }}
        className="flex flex-col gap-2 bg-[var(--surface-alt)] p-3">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
          <input value={name} autoFocus aria-label={labels.name} placeholder={fr ? "Nom" : "Name"} className={fieldCls}
            onChange={e => { setName(e.currentTarget.value); if (error) setError(null); }} />
          <input value={meta} aria-label={labels.context} placeholder={fr ? "Détail (facultatif)" : "Price or context (optional)"} className={fieldCls}
            onChange={e => setMeta(e.currentTarget.value)} />
        </div>
        {ctx.criteria.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {ctx.criteria.map((c, idx) => (
              <label key={c.id} className="flex items-center gap-1.5">
                <span className="text-[12px] text-[var(--fg-muted)]">{c.label}</span>
                <input type="number" min={0} max={100} step={1} value={scores[idx] ?? ""} placeholder="—" aria-label={labels.note(c.label)}
                  onChange={e => { const v = e.currentTarget.value; setScores(prev => ctx.criteria.map((_, j) => (j === idx ? v : prev[j] ?? ""))); if (error) setError(null); }}
                  className={`${fieldCls} w-[4.2rem] text-right tabular-nums`} />
              </label>
            ))}
          </div>
        )}
        {error ? <p role="alert" className="text-[12px] font-medium text-[var(--prism-warm)]">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setEditing(false)} className="forma-focus-glow min-h-11 rounded-lg px-3 text-sm font-medium text-[var(--fg-muted)] hover:text-[var(--fg)]">{fr ? "Annuler" : "Cancel"}</button>
          <button type="submit" className="forma-press forma-focus-glow min-h-11 rounded-xl bg-[var(--accent)] px-3.5 text-sm font-medium text-[var(--accent-fg)]">{fr ? "Enregistrer" : "Save"}</button>
        </div>
      </form>
    );
  }
  return (
    <div data-candidate-id={candidate.id} style={{ order }}
      className={`forma-row-hover relative flex w-full min-w-0 items-center transition-colors duration-[180ms] ${selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"}`}>
      <button type="button" role="radio" aria-label={ariaLabel} aria-checked={selected}
        onPointerDown={wave.onPointerDown}
        onClick={event => { if (!selected) wave.trigger(event); ctx.select(candidate.id); }}
        className="forma-wave-row forma-focus-glow relative flex min-h-11 min-w-0 flex-1 cursor-pointer items-start gap-2 py-3 pl-3 text-left @max-[17rem]:grid @max-[17rem]:grid-cols-[minmax(0,1fr)_auto] transition-colors duration-[180ms] active:bg-[var(--surface-hover)]">
        <CandidateRowBody name={candidate.name} rank={rank} score={score} leadDelta={leadDelta} meta={metaText} badge={badge} selected={selected} lang={lang} />
      </button>
      <button type="button" aria-label={fr ? `Modifier ${candidate.name}` : `Edit ${candidate.name}`} onClick={e => { e.stopPropagation(); startEdit(); }}
        className="forma-press forma-focus-glow flex size-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]">
        <Pencil aria-hidden className="size-3.5" strokeWidth={2} />
      </button>
      <button type="button" aria-label={labels.remove(candidate.name)} onClick={e => { e.stopPropagation(); ctx.removeCustomCandidate(candidate.id); }}
        className="forma-press forma-focus-glow flex size-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]">
        <X aria-hidden className="size-4" strokeWidth={2} />
      </button>
    </div>
  );
}
