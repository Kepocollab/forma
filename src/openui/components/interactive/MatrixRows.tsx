import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { action, defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { X } from "lucide-react";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { z } from "zod";
import { clamp } from "../../format";
import type { ActionValue } from "../../types";
import {
  useWeightedMatrix,
  weightedScore,
  type WeightedCandidate,
  type WeightedCriterion,
} from "./weightedContext";
import { FormaRange } from "./FormaRange";
import { CheckGlyph } from "./CheckGlyph";

const rankLabel = (rank: number): string => `#${rank > 0 ? rank : 1}`;
const isGenericMeta = (m: string): boolean => /^option\s+\d+$/i.test(m.trim());
const LEADER_TAG_TOKENS = new Set(["leader", "front runner", "#1"]);
function isLeaderTag(tag: string | undefined): boolean {
  const normalized = tag?.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim() ?? "";
  return LEADER_TAG_TOKENS.has(normalized);
}

function CandidateRowBody({
  name, rank, score, meta, leader, badge, selected,
}: { name: string; rank: number; score: number; meta: string; leader: boolean; badge: string | null; selected: boolean }) {
  return (
    <>
      {selected ? <span aria-hidden="true" className="absolute inset-y-3 left-1.5 w-[2.5px] rounded-full bg-[var(--signal)]" /> : null}
      <span className="mt-px flex h-5 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--surface-hover)] text-[12px] font-semibold leading-none tabular-nums text-[var(--fg-muted)]">
        {rankLabel(rank)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="truncate text-[14px] font-medium leading-6 text-[var(--fg)]">{name}</span>
            {!leader && badge ? (
              <span className="hidden shrink-0 rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)] sm:inline">
                {badge}
              </span>
            ) : null}
            {leader ? (
              <span className="shrink-0 rounded-full bg-[var(--signal-soft)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--signal-ink)]">
                Leader
              </span>
            ) : null}
          </span>
          <span className="shrink-0 text-[14px] font-semibold leading-5 tabular-nums text-[var(--fg)]">{meta || null}</span>
        </span>
        <span className="mt-2 flex items-center gap-2">
          <span aria-hidden="true" className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--surface-hover)]">
            <span
              className="block h-full w-full origin-left rounded-full bg-[var(--signal)] transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
              style={{ transform: `scaleX(${score / 100})` }}
            />
          </span>
          <span className="shrink-0 text-[12px] font-medium leading-4 tabular-nums text-[var(--fg-muted)]">{score}/100</span>
        </span>
      </span>
      <CheckGlyph checked={selected} shape="circle" className="mt-0.5" />
    </>
  );
}

export const MatrixCriterion = defineComponent({
  name: "MatrixCriterion",
  description:
    "One decision criterion inside WeightedMatrix: a label and a 0–100 weight slider. Its normalized share recalculates live as the slider moves. Do not use outside WeightedMatrix.",
  props: z.object({
    id: z.string(),
    label: z.string(),
    weight: reactive(z.number()),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.id, props.weight);
    const ctx = useWeightedMatrix();
    const weight = clamp(Number.isFinite(field.value) ? field.value : 0, 0, 100);
    const originRef = useRef<number | null>(null);
    if (originRef.current === null && Number.isFinite(field.value)) originRef.current = weight;
    const fieldRef = useRef(field);
    fieldRef.current = field;
    const setWeight = useCallback((next: number) => { fieldRef.current.setValue(clamp(next, 0, 100)); }, []);
    const handleRangeChange = useCallback((next: number) => fieldRef.current.setValue(next), []);
    const latest = useRef<WeightedCriterion>({ id: props.id, label: props.label, weight, setWeight });
    latest.current = { id: props.id, label: props.label, weight, setWeight };
    const register = ctx?.registerCriterion;
    const remove = ctx?.removeCriterion;
    const id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => { register?.(latest.current); }, [register, id, props.label, weight]);

    const index = ctx?.criteria.findIndex((entry) => entry.id === id) ?? -1;
    const share = index >= 0 ? Math.round((ctx?.normalizedWeights[index] ?? 0) * 100) : 0;
    const previewShare =
      index >= 0 && ctx?.previewWeights && ctx.previewWeights[index] !== undefined
        ? Math.round(ctx.previewWeights[index]! * 100)
        : null;
    const tips = index >= 0 ? ctx?.tippingByCriterion[index] : undefined;
    const tipMarks = useMemo(
      () =>
        tips && tips.length > 0
          ? tips.map((tip) => ({
              value: tip.weight,
              kind: "tipping" as const,
              label: `${tip.challengerName} leads ${tip.direction === "up" ? "above" : "below"} ${tip.weight}`,
            }))
          : undefined,
      [tips],
    );
    const tipTitle = tipMarks?.[0]?.label;
    const isLinked = index >= 0 && ctx?.hoveredCriterionIndex === index;

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        title={tipTitle}
        onPointerEnter={() => { if (index >= 0) ctx?.setHoveredCriterionIndex(index); }}
        onPointerLeave={() => { if (ctx?.hoveredCriterionIndex === index) ctx?.setHoveredCriterionIndex(null); }}
        className={`flex flex-col gap-1.5 rounded-[16px] bg-[var(--surface-alt)] px-3 py-2.5 transition-shadow duration-[180ms] ${
          isLinked ? "ring-1 ring-[var(--line-strong)]" : ""
        }`}
      >
        <div className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-[13px] font-medium leading-4 text-[var(--fg-muted)]">{props.label}</span>
          <span
            className={`shrink-0 text-[12px] font-semibold leading-4 tabular-nums transition-colors duration-[160ms] ${
              previewShare !== null && previewShare !== share ? "text-[var(--signal-ink)]" : "text-[var(--fg)]"
            }`}
          >
            {previewShare !== null ? `${previewShare}%` : `${share}%`}
          </span>
        </div>
        <FormaRange
          min={0} max={100} step={5} value={weight} defaultValue={originRef.current ?? undefined} marks={tipMarks}
          previewValue={index >= 0 ? (ctx?.previewRawWeights?.[index] ?? null) : null}
          marksDimmed={ctx?.selectedDominated ?? false}
          ariaLabel={`${props.label} weight`}
          ariaValuetext={tipTitle ? `${share}%, ${tipTitle}` : `${share}%`}
          onChange={handleRangeChange}
        />
      </div>
    );
  },
});

export const MatrixCandidate = defineComponent({
  name: "MatrixCandidate",
  description:
    "One candidate inside WeightedMatrix: name, right-aligned meta, scores 0–100 in criterion order, one highlight and one tradeoff for the spotlight, optional tag and onSelect. Row shows only rank, name, tag, meta and score; highlight/tradeoff appear only in the spotlight for the selected option. Its weighted score recalculates live. Do not use outside WeightedMatrix.",
  props: z.object({
    id: z.string(),
    name: z.string(),
    meta: z.string(),
    scores: z.array(z.number()),
    highlight: z.string(),
    tradeoff: z.string(),
    tag: z.string().optional(),
    onSelect: action().optional(),
  }),
  component: ({ props, bindSource }) => {
    const ctx = useWeightedMatrix();
    const wave = useOpticalWave("signal");
    const scores = Array.isArray(props.scores) ? props.scores : [];
    const scoresKey = scores.join(",");
    const selected = ctx ? ctx.selected === props.id : false;
    const leader = ctx?.leader?.id === props.id;
    const rank = ctx ? ctx.rankedIds.indexOf(props.id) + 1 : 0;
    const score = ctx ? weightedScore(scores, ctx.previewWeights ?? ctx.normalizedWeights) : 0;
    const latest = useRef<WeightedCandidate>({
      id: props.id, name: props.name, meta: props.meta, scores, highlight: props.highlight, tradeoff: props.tradeoff, tag: props.tag,
    });
    latest.current = {
      id: props.id, name: props.name, meta: props.meta, scores, highlight: props.highlight, tradeoff: props.tradeoff, tag: props.tag,
    };
    const register = ctx?.registerCandidate;
    const remove = ctx?.removeCandidate;
    const id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => {
      register?.(latest.current);
    }, [register, id, props.name, props.meta, props.highlight, props.tradeoff, props.tag, scoresKey]);
    const press = (actionValue?: ActionValue) => ctx?.select(props.id, actionValue);
    const metaText = isGenericMeta(props.meta) ? "" : props.meta.trim();
    const tagText = props.tag?.trim() ?? "";
    const badge = !leader && tagText.length > 0 && !isLeaderTag(tagText) ? tagText : null;
    const ariaLabel = [props.name, metaText, leader ? "Leader" : badge ?? "", `${score} out of 100`].filter(Boolean).join(", ");

    return (
      <button
        {...(bindSource ? bindSource() : {})}
        type="button" role="radio" aria-label={ariaLabel} aria-checked={selected} data-candidate-id={props.id}
        style={{ order: Math.max(0, rank - 1) }}
        onPointerDown={wave.onPointerDown}
        onClick={(event) => { if (!selected) wave.trigger(event); press(props.onSelect); }}
        className={`forma-wave-row forma-row-hover relative flex w-full cursor-pointer items-start gap-2.5 px-3.5 py-3 text-left transition-colors duration-[180ms] active:bg-[var(--surface-hover)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)] ${
          selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"
        }`}
      >
        <CandidateRowBody name={props.name} rank={rank} score={score} meta={metaText} leader={leader} badge={badge} selected={selected} />
      </button>
    );
  },
});

/** User-added option row: identical layout to MatrixCandidate, with a quiet remove. */
export function CustomCandidateRow({ candidate }: { candidate: WeightedCandidate }) {
  const ctx = useWeightedMatrix();
  const wave = useOpticalWave("signal");
  if (!ctx) return null;
  const selected = ctx.selected === candidate.id;
  const leader = ctx.leader?.id === candidate.id;
  const rank = ctx.rankedIds.indexOf(candidate.id) + 1;
  const score = weightedScore(candidate.scores, ctx.previewWeights ?? ctx.normalizedWeights);
  const metaText = isGenericMeta(candidate.meta) ? "" : candidate.meta.trim();
  const tagText = candidate.tag?.trim() ?? "";
  const badge = !leader ? (tagText.length > 0 && !isLeaderTag(tagText) ? tagText : "Custom") : null;
  const ariaLabel = [candidate.name, metaText, leader ? "Leader" : badge ?? "Custom", `${score} out of 100`].filter(Boolean).join(", ");

  return (
    <div
      data-candidate-id={candidate.id}
      style={{ order: Math.max(0, rank - 1) }}
      className={`forma-row-hover group relative flex w-full items-start transition-colors duration-[180ms] ${
        selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"
      }`}
    >
      <button
        type="button" role="radio" aria-label={ariaLabel} aria-checked={selected}
        onPointerDown={wave.onPointerDown}
        onClick={(event) => { if (!selected) wave.trigger(event); ctx.select(candidate.id); }}
        className="forma-wave-row relative flex w-full min-w-0 cursor-pointer items-start gap-2.5 py-3 pl-3.5 pr-10 text-left transition-colors duration-[180ms] active:bg-[var(--surface-hover)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)]"
      >
        <CandidateRowBody name={candidate.name} rank={rank} score={score} meta={metaText} leader={leader} badge={badge} selected={selected} />
      </button>
      <button
        type="button" aria-label={`Remove ${candidate.name}`}
        onClick={(event) => { event.stopPropagation(); ctx.removeCustomCandidate(candidate.id); }}
        className="absolute bottom-1.5 right-2 z-10 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--fg-muted)] opacity-0 transition-opacity duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:opacity-100 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)] group-hover:opacity-100"
      >
        <X className="h-3 w-3" strokeWidth={2} />
      </button>
    </div>
  );
}
