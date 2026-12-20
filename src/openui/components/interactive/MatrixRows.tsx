import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { action, defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { usePanelPresence } from "@/components/studio/Popup";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { Pencil } from "lucide-react";
import { z } from "zod";
import { clamp } from "../../format";
import type { ActionValue } from "../../types";
import { LiquidTime } from "../outils/temps/LiquidTime";
import { hasScores, useWeightedMatrix, weightedScore, type WeightedCandidate, type WeightedCriterion } from "./weightedContext";
import { countText, matrixLabels, type MatrixLanguage } from "./matrixLabels";
import { contributionParts, tiedIds } from "./matrixTipping";
import { CandidateScoreEditor } from "./CandidateScoreEditor";
import { CheckGlyph } from "./CheckGlyph";
import { MatrixContributionBar } from "./ContributionBars";
import { LiquidValue } from "./interactiveMotion";
import { CriterionSliderRow } from "./WeightedCriterionControls";
import "./matrixExplainer.css";

export const rankLabel = (rank: number): string => rank > 0 ? `#${rank}` : "—";
export const isGenericMeta = (m: string): boolean => /^option\s+\d+$/i.test(m.trim());
const LEADER_TAG_TOKENS = new Set(["leader", "front runner", "#1", "en tête", "en tete"]);
export function isLeaderTag(tag: string | undefined): boolean {
  const normalized = tag?.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim() ?? "";
  return LEADER_TAG_TOKENS.has(normalized);
}

export function computeLeadDelta(
  ctx: ReturnType<typeof useWeightedMatrix>, id: string, score: number | null, rank: number,
): number | null {
  if (!ctx || rank !== 1 || score === null) return null;
  const weights = ctx.previewWeights ?? ctx.normalizedWeights;
  let bestOther = -Infinity;
  for (const entry of ctx.ranked) {
    if (entry.id === id || !hasScores(entry.scores, ctx.criteria.length)) continue;
    bestOther = Math.max(bestOther, weightedScore(entry.scores, weights));
  }
  return bestOther > -Infinity ? score - bestOther : null;
}

export function leadBadgeText(leadDelta: number | null, lang: MatrixLanguage): string {
  const labels = matrixLabels[lang];
  if (leadDelta === 0) return labels.tiedRow;
  if (leadDelta !== null && leadDelta > 0) return `${labels.recommended} · +${leadDelta} ${leadDelta === 1 ? "pt" : "pts"}`;
  return labels.recommended;
}

export interface MatrixPickedSummary {
  id: string;
  name: string;
  rank: number;
  score: number | null;
}

/** One big answer above the gesture: recommendation badge, leader name, weighted score, plus quiet user pick if different. */
export interface MatrixVerdictProps {
  name: string;
  score: number;
  lang: MatrixLanguage;
  tied?: boolean;
  picked?: MatrixPickedSummary | null;
  leaderId?: string;
}

export function MatrixVerdict({ name, score, lang, tied = false, picked = null, leaderId }: MatrixVerdictProps) {
  const labels = matrixLabels[lang];
  const rollKey = leaderId ?? name;
  const initialRollKeyRef = useRef(rollKey);
  const hasChangedRef = useRef(false);
  if (rollKey !== initialRollKeyRef.current) hasChangedRef.current = true;
  const animateName = hasChangedRef.current;
  const pickOpen = Boolean(picked);
  const pickPresent = usePanelPresence(pickOpen, 180);
  const lastPickedRef = useRef<MatrixPickedSummary | null>(picked);
  if (picked) lastPickedRef.current = picked;
  const shownPick = picked ?? lastPickedRef.current;
  const pickMeta = shownPick
    ? [shownPick.rank > 0 ? rankLabel(shownPick.rank) : "", shownPick.score !== null ? `${countText(shownPick.score, lang)}/100` : ""].filter(Boolean).join(" · ")
    : "";
  return (
    <>
      <div className="matrix-verdict">
        <span className="matrix-verdict-rank" data-tied={tied ? "true" : undefined}>
          {tied ? labels.tiedRow : `#1 · ${labels.recommended}`}
        </span>
        <span className="matrix-verdict-name">
          <span key={rollKey} className={animateName ? "matrix-verdict-name-roll" : undefined}>{name}</span>
        </span>
        <span className="matrix-verdict-score">
          <LiquidTime text={countText(score, lang)} running={false} done={false} />
          <span className="matrix-verdict-unit">/100</span>
        </span>
      </div>
      {pickPresent && shownPick ? (
        <p
          className="matrix-verdict-pick"
          data-testid="matrix-verdict-pick"
          data-closing={!pickOpen ? "true" : undefined}
          aria-hidden={!pickOpen || undefined}
        >
          <span>{labels.pickLabel}</span> <strong className="matrix-verdict-pick-name">{shownPick.name}</strong>
          {pickMeta ? <span className="matrix-verdict-pick-meta">{` (${pickMeta})`}</span> : null}
        </p>
      ) : null}
    </>
  );
}

export interface CandidateRowBodyProps {
  name: string;
  rank: number;
  score: number | null;
  leadDelta: number | null;
  parts: readonly number[];
  meta: string;
  badge: string | null;
  tied: boolean;
  selected: boolean;
  activeCriterion: number | null;
  lang: MatrixLanguage;
}

/** Shared anatomy: rank, name + meta, one stacked contribution bar, score, radio. */
export function CandidateRowBody({
  name, rank, score, leadDelta, parts, meta, badge, tied, selected, activeCriterion, lang,
}: CandidateRowBodyProps) {
  const labels = matrixLabels[lang];
  const isLeader = rank === 1 && score !== null;
  const leaderPill = isLeader ? leadBadgeText(leadDelta, lang) : "";
  const showBadge = Boolean(badge && !(selected && !isLeader) && !meta.toLowerCase().startsWith(badge.toLowerCase()));
  const words = [meta, tied && !(isLeader && leadDelta === 0) ? labels.tiedRow : ""].filter(Boolean);
  const barPresent = usePanelPresence(selected, 180);
  const leaderOpen = Boolean(leaderPill);
  const leaderPresent = usePanelPresence(leaderOpen, 180);
  const lastLeaderRef = useRef(leaderPill);
  const lastLeadDeltaRef = useRef(leadDelta);
  if (leaderOpen) { lastLeaderRef.current = leaderPill; lastLeadDeltaRef.current = leadDelta; }
  const shownLeader = leaderOpen ? leaderPill : lastLeaderRef.current;
  const shownLeadDelta = leaderOpen ? leadDelta : lastLeadDeltaRef.current;
  const pickPresent = usePanelPresence(selected, 180);
  return (
    <>
      {barPresent ? <span aria-hidden="true" data-closing={!selected ? "true" : undefined} className="matrix-select-bar absolute inset-y-3 left-1.5 w-[3px] rounded-full bg-[var(--fg)]" /> : null}
      <span aria-hidden="true" className="w-6 shrink-0 self-center text-center text-sm font-medium leading-5 tabular-nums text-[var(--fg-muted)] @max-[17rem]:col-start-1 @max-[17rem]:row-start-1">
        {rankLabel(rank)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 @max-[17rem]:col-span-2 @max-[17rem]:row-start-2">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="min-w-0 [overflow-wrap:anywhere] text-base font-medium leading-snug text-[var(--fg)]">{name}</span>
          {leaderPresent && shownLeader ? <span className="matrix-pill-rec" data-tied={shownLeadDelta === 0 ? "true" : undefined} data-closing={!leaderOpen ? "true" : undefined} data-testid="matrix-rec-badge">{shownLeader}</span> : null}
          {pickPresent ? <span className="matrix-pill-pick" data-closing={!selected ? "true" : undefined} data-testid="matrix-pick-badge">{labels.myPick}</span> : null}
          {showBadge && <span className="min-w-0 [overflow-wrap:anywhere] text-sm leading-snug text-[var(--fg-muted)]">{badge}</span>}
          {words.length > 0 && (
            <span className="min-w-0 [overflow-wrap:anywhere] text-sm font-medium leading-snug tabular-nums text-[var(--fg-muted)]">
              {words.join(" · ")}
            </span>
          )}
        </span>
        {score === null ? <span className="text-sm text-[var(--fg-muted)]">{labels.unranked}</span> : (
          <span className="flex min-w-0 items-center gap-2.5">
            <MatrixContributionBar parts={parts} activeCriterion={activeCriterion} />
            <span className="matrix-row-score">
              <LiquidValue text={countText(score, lang)} />
              <span className="matrix-row-score-unit">/100</span>
            </span>
          </span>
        )}
      </span>
      <CheckGlyph checked={selected} shape="circle" className="self-center @max-[17rem]:col-start-2 @max-[17rem]:row-start-1" />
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
    const label = ctx?.criterionLabels?.[props.id] ?? props.label;
    const weight = clamp(Number.isFinite(field.value) ? field.value : 0, 0, 100);
    const originRef = useRef<number | null>(null);
    if (originRef.current === null && Number.isFinite(field.value)) originRef.current = weight;
    const fieldRef = useRef(field);
    fieldRef.current = field;
    const setWeight = useCallback((next: number) => { fieldRef.current.setValue(clamp(next, 0, 100)); }, []);
    const handleRangeChange = useCallback((next: number) => fieldRef.current.setValue(next), []);
    const latest = useRef<WeightedCriterion>({ id: props.id, label, weight, setWeight });
    latest.current = { id: props.id, label, weight, setWeight };
    const register = ctx?.registerCriterion, remove = ctx?.removeCriterion, id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => { register?.(latest.current); }, [register, id, label, weight]);
    return (
      <CriterionSliderRow id={props.id} label={label} weight={weight} defaultWeight={originRef.current ?? undefined}
        onChange={handleRangeChange} bindProps={bindSource ? bindSource() : undefined} />
    );
  },
});

/** Smooth `0fr <-> 1fr` inline score editor is split into CandidateScoreEditor.tsx. */

export const MatrixCandidate = defineComponent({
  name: "MatrixCandidate",
  description:
    "One candidate inside WeightedMatrix: name, right-aligned meta, scores 0–100 in criterion order, one highlight and one tradeoff for the spotlight, optional tag and onSelect. Row shows only rank, name, tag, meta and score; highlight/tradeoff appear only in the spotlight for the selected option. Its weighted score recalculates live. Do not use outside WeightedMatrix.",
  props: z.object({ id: z.string(), name: z.string(), meta: z.string(), scores: z.array(z.number()), highlight: z.string(), tradeoff: z.string(), tag: z.string().optional(), onSelect: action().optional() }),
  component: ({ props, bindSource }) => {
    const ctx = useWeightedMatrix();
    const wave = useOpticalWave("signal");
    const [editing, setEditing] = useState(false);
    const editBtnRef = useRef<HTMLButtonElement | null>(null);
    const restoreEditFocus = useRef(false);
    const closeEdit = useCallback(() => { restoreEditFocus.current = true; setEditing(false); }, []);
    useLayoutEffect(() => {
      if (!editing && restoreEditFocus.current) { restoreEditFocus.current = false; editBtnRef.current?.focus({ preventScroll: true }); }
    }, [editing]);
    const rawScores = Array.isArray(props.scores) ? props.scores : [], rawKey = rawScores.join(",");
    const scores = ctx?.resolveCandidateScores ? ctx.resolveCandidateScores(props.id, rawScores) : rawScores;
    const selected = ctx ? ctx.selected === props.id : false, leader = ctx?.leader?.id === props.id;
    const rank = ctx ? ctx.rankedIds.indexOf(props.id) + 1 : 0;
    const ready = Boolean(ctx && ctx.criteria.length > 0 && hasScores(scores, ctx.criteria.length));
    const preMount = Boolean(!ready && ctx && ctx.criteria.length === 0 && ctx.criterionCount > 0 && hasScores(scores, ctx.criterionCount));
    const weights = ready ? (ctx!.previewWeights ?? ctx!.normalizedWeights) : preMount ? Array.from({ length: ctx!.criterionCount }, () => 1 / ctx!.criterionCount) : [];
    const score = ready || preMount ? weightedScore(scores, weights) : null;
    const parts = ready || preMount ? contributionParts(scores, weights) : [];
    const tied = ctx ? tiedIds(ctx.ranked, weights).has(props.id) : false;
    const leadDelta = computeLeadDelta(ctx, props.id, score, rank);
    const latest = useRef<WeightedCandidate>({ id: props.id, name: props.name, meta: props.meta, scores: rawScores, highlight: props.highlight, tradeoff: props.tradeoff, tag: props.tag });
    latest.current = { id: props.id, name: props.name, meta: props.meta, scores: rawScores, highlight: props.highlight, tradeoff: props.tradeoff, tag: props.tag };
    const register = ctx?.registerCandidate, remove = ctx?.removeCandidate, id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => { register?.(latest.current); }, [register, id, props.name, props.meta, props.highlight, props.tradeoff, props.tag, rawKey]);
    const press = (actionValue?: ActionValue) => ctx?.select(props.id, actionValue);
    const lang = ctx?.lang ?? "en", fr = lang === "fr", labels = matrixLabels[lang];
    const metaText = isGenericMeta(props.meta) ? "" : props.meta.trim(), tagText = props.tag?.trim() ?? "";
    const badge = !leader && tagText.length > 0 && !isLeaderTag(tagText) ? tagText : null;
    const ariaLabel = [props.name, metaText, leader && leadDelta !== 0 ? labels.recommended : rank > 0 ? rankLabel(rank) : "", selected ? labels.myPick : "", tied ? labels.tiedRow : "", badge ?? "", score === null ? labels.unranked : labels.score(score)].filter(Boolean).join(", ");
    const canEditScores = Boolean(ctx?.canEdit && ctx.setCandidateScores && ctx.criteria.length > 0);
    const hasCustom = (ctx?.customCandidates.length ?? 0) > 0;
    const order = rank > 0 ? rank - 1 : (ctx?.candidates.length ?? 0);
    return (
      <div {...(bindSource ? bindSource() : {})} data-candidate-id={props.id} style={{ order }}
        className={`forma-row-hover relative flex w-full min-w-0 flex-col transition-colors duration-[180ms] ${selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"}`}>
        <div className="flex w-full min-w-0 items-center">
          <button type="button" aria-label={ariaLabel} aria-pressed={selected} onPointerDown={wave.onPointerDown}
            onClick={(event) => { if (!selected) wave.trigger(event); press(props.onSelect); }}
            className={`forma-wave-row forma-focus-glow relative flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 py-2.5 pl-3 ${canEditScores ? "pr-1" : "pr-3"} text-left @max-[17rem]:grid @max-[17rem]:grid-cols-[minmax(0,1fr)_auto] transition-colors duration-[180ms] active:bg-[var(--surface-hover)]`}>
            <CandidateRowBody name={props.name} rank={rank} score={score} leadDelta={leadDelta} parts={parts}
              meta={metaText} badge={badge} tied={tied} selected={selected} activeCriterion={ctx?.hoveredCriterionIndex ?? null} lang={lang} />
          </button>
          {canEditScores ? (
            <div className="flex shrink-0 items-center justify-end pr-0.5">
              <button ref={editBtnRef} type="button" aria-expanded={editing}
                aria-label={fr ? `Modifier les notes de ${props.name}` : `Edit ${props.name} scores`}
                onClick={(e) => { e.stopPropagation(); setEditing((open) => !open); }}
                className="forma-press forma-focus-glow flex size-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]">
                <Pencil aria-hidden="true" className="size-3.5" strokeWidth={2} />
              </button>
              {hasCustom ? <span aria-hidden="true" className="w-[44px] shrink-0" /> : null}
            </div>
          ) : null}
        </div>
        {canEditScores && ctx ? (
          <CandidateScoreEditor open={editing} candidateName={props.name} criteria={ctx.criteria} scores={scores} lang={lang}
            onSave={(next) => ctx.setCandidateScores?.(props.id, next)} onClose={closeEdit} />
        ) : null}
      </div>
    );
  },
});
