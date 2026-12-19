import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { action, defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { Pencil } from "lucide-react";
import { z } from "zod";
import { clamp } from "../../format";
import type { ActionValue } from "../../types";
import { hasScores, useWeightedMatrix, weightedScore, type WeightedCandidate, type WeightedCriterion } from "./weightedContext";
import { countText, matrixLabels, type MatrixLanguage } from "./matrixLabels";
import { contributionParts, tiedIds } from "./matrixTipping";
import { CheckGlyph } from "./CheckGlyph";
import { MatrixContributionBar } from "./ContributionBars";
import { CriterionSliderRow, focusNextFrame, MATRIX_FIELD_CLS, MatrixErrorAlert } from "./WeightedCriterionControls";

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
  if (leadDelta !== null && leadDelta > 0) return `+${leadDelta} ${leadDelta === 1 ? "pt" : "pts"}`;
  if (leadDelta === 0) return lang === "fr" ? "Égalité" : "Tied";
  return "";
}

/** One big answer above the gesture: rank, leader name, weighted score, tabular. */
export interface MatrixVerdictProps {
  name: string;
  score: number;
  lang: MatrixLanguage;
}

export function MatrixVerdict({ name, score, lang }: MatrixVerdictProps) {
  return (
    <div className="matrix-verdict">
      <span className="matrix-verdict-rank">#1</span>
      <span className="matrix-verdict-name">{name}</span>
      <span className="matrix-verdict-score">
        {countText(score, lang)}
        <span className="matrix-verdict-unit">/100</span>
      </span>
    </div>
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
  const showBadge = Boolean(badge && !meta.toLowerCase().startsWith(badge.toLowerCase()));
  const words = [meta, tied && !(isLeader && leadDelta === 0) ? labels.tiedRow : ""].filter(Boolean);
  return (
    <>
      {selected ? <span aria-hidden="true" className="absolute inset-y-3 left-1.5 w-[3px] rounded-full bg-[var(--ink-data,var(--signal))]" /> : null}
      <span aria-hidden="true" className="w-6 shrink-0 self-center text-center text-sm font-medium leading-5 tabular-nums text-[var(--fg-muted)] @max-[17rem]:col-start-1 @max-[17rem]:row-start-1">
        {rankLabel(rank)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 @max-[17rem]:col-span-2 @max-[17rem]:row-start-2">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="min-w-0 [overflow-wrap:anywhere] text-base font-medium leading-snug text-[var(--fg)]">{name}</span>
          {leaderPill ? (
            <span className="inline-flex shrink-0 items-center rounded-full border border-[color:color-mix(in_srgb,var(--positive)_35%,transparent)] bg-[var(--positive-soft)] px-2 py-0.5 text-[12px] font-semibold leading-4 tabular-nums text-[var(--positive)]">
              {leaderPill}
            </span>
          ) : null}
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
              {countText(score, lang)}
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

/** Smooth `0fr <-> 1fr` inline 0–100 score editor for any MatrixCandidate row. */
function CandidateScoreEditor({ open, candidateName, criteria, scores, lang, onSave, onClose }: {
  open: boolean;
  candidateName: string;
  criteria: readonly WeightedCriterion[];
  scores: readonly number[];
  lang: MatrixLanguage;
  onSave: (next: number[]) => void;
  onClose: () => void;
}) {
  const [drafts, setDrafts] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const firstRef = useRef<HTMLInputElement | null>(null);
  const prevOpenRef = useRef(false);
  const scoresRef = useRef(scores);
  scoresRef.current = scores;
  const fr = lang === "fr", labels = matrixLabels[lang];

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!open) return;
    if (justOpened) {
      setDrafts(criteria.map((_, i) => (scoresRef.current[i] !== undefined ? String(scoresRef.current[i]) : "50")));
      setError(null);
      return focusNextFrame(firstRef.current);
    }
    setDrafts((prev) => criteria.map((_, i) => prev[i] ?? (scoresRef.current[i] !== undefined ? String(scoresRef.current[i]) : "50")));
  }, [open, criteria]);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed: number[] = [];
    for (let i = 0; i < criteria.length; i += 1) {
      const raw = (drafts[i] ?? "").trim(), n = Number(raw);
      if (raw === "" || !Number.isInteger(n) || n < 0 || n > 100) {
        setError(fr ? "Les notes doivent être des entiers entre 0 et 100." : "Scores must be whole numbers from 0 to 100.");
        return;
      }
      parsed.push(n);
    }
    onSave(parsed);
    onClose();
  };
  return (
    <div className="forma-liquid-expand" data-open={open ? "true" : "false"} aria-hidden={!open} inert={!open}>
      <div className="forma-liquid-inner">
        <form noValidate onSubmit={submit} aria-label={fr ? `Notes de ${candidateName}` : `${candidateName} scores`}
          onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } }} className="matrix-score-editor">
          <div className="flex flex-wrap gap-2">
            {criteria.map((c, idx) => (
              <label key={c.id} className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
                <span className="min-w-0 [overflow-wrap:anywhere] text-[12px] text-[var(--fg-muted)]">{c.label}</span>
                <input ref={idx === 0 ? firstRef : undefined} type="number" min={0} max={100} step={1} value={drafts[idx] ?? ""} placeholder="50"
                  aria-label={labels.note(c.label)} onChange={(e) => { const v = e.currentTarget.value; setDrafts((p) => criteria.map((_, j) => (j === idx ? v : p[j] ?? ""))); if (error) setError(null); }}
                  className={`${MATRIX_FIELD_CLS} w-[4.2rem] text-right tabular-nums`} />
              </label>
            ))}
          </div>
          <div className="flex flex-col">
            <MatrixErrorAlert error={error} spacing="pb-2.5" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="forma-focus-glow min-h-11 rounded-lg px-3 text-sm font-medium text-[var(--fg-muted)] hover:text-[var(--fg)]">{fr ? "Annuler" : "Cancel"}</button>
              <button type="submit" className="forma-press forma-focus-glow min-h-11 rounded-xl bg-[var(--accent)] px-3.5 text-sm font-medium text-[var(--accent-fg)]">{fr ? "Enregistrer" : "Save"}</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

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
    const ariaLabel = [props.name, metaText, leader ? labels.leader : rank > 0 ? rankLabel(rank) : "", tied ? labels.tiedRow : "", badge ?? "", score === null ? labels.unranked : labels.score(score)].filter(Boolean).join(", ");
    const canEditScores = Boolean(ctx?.canEdit && ctx.setCandidateScores && ctx.criteria.length > 0);
    const hasCustom = (ctx?.customCandidates.length ?? 0) > 0;
    const order = rank > 0 ? rank - 1 : (ctx?.candidates.length ?? 0);
    return (
      <div {...(bindSource ? bindSource() : {})} data-candidate-id={props.id} style={{ order }}
        className={`forma-row-hover relative flex w-full min-w-0 flex-col transition-colors duration-[180ms] ${selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"}`}>
        <div className="flex w-full min-w-0 items-center">
          <button type="button" role="radio" aria-label={ariaLabel} aria-checked={selected} onPointerDown={wave.onPointerDown}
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
