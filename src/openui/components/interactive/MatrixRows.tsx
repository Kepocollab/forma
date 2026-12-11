import { useCallback, useLayoutEffect, useRef } from "react";
import { action, defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { Check, X } from "lucide-react";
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

function rankLabel(rank: number): string {
  return `#${rank > 0 ? rank : 1}`;
}

const isGenericMeta = (m: string): boolean => /^option\s+\d+$/i.test(m.trim());

const LEADER_TAG_TOKENS = new Set(["leader", "front runner", "#1"]);
function isLeaderTag(tag: string | undefined): boolean {
  const normalized = tag?.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim() ?? "";
  return LEADER_TAG_TOKENS.has(normalized);
}

export const MatrixCriterion = defineComponent({
  name: "MatrixCriterion",
  description:
    'One decision criterion inside WeightedMatrix: a label and a 0–100 weight slider. Its normalized share recalculates live as the slider moves. Do not use outside WeightedMatrix.',
  props: z.object({
    id: z.string(),
    label: z.string(),
    weight: reactive(z.number()),
  }),
  component: ({ props, bindSource }) => {
    const field = useStateField(props.id, props.weight);
    const ctx = useWeightedMatrix();
    const weight = clamp(Number.isFinite(field.value) ? field.value : 0, 0, 100);
    const fieldRef = useRef(field);
    fieldRef.current = field;
    const setWeight = useCallback((next: number) => {
      fieldRef.current.setValue(clamp(next, 0, 100));
    }, []);
    const handleRangeChange = useCallback(
      (next: number) => fieldRef.current.setValue(next),
      [],
    );
    const latest = useRef<WeightedCriterion>({ id: props.id, label: props.label, weight, setWeight });
    latest.current = { id: props.id, label: props.label, weight, setWeight };
    const register = ctx?.registerCriterion;
    const remove = ctx?.removeCriterion;
    const id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => {
      register?.(latest.current);
    }, [register, id, props.label, weight]);
    const index = ctx?.criteria.findIndex((entry) => entry.id === id) ?? -1;
    const share = index >= 0 ? Math.round((ctx?.normalizedWeights[index] ?? 0) * 100) : 0;

    return (
      <div
        {...(bindSource ? bindSource() : {})}
        className="flex flex-col gap-1 rounded-[12px] bg-[var(--surface-alt)] px-2.5 py-2"
      >
        <div className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-[13px] font-medium leading-4 text-[var(--fg-muted)]">
            {props.label}
          </span>
          <span className="shrink-0 text-[12px] font-semibold leading-4 tabular-nums text-[var(--fg)]">
            {share}%
          </span>
        </div>
        <FormaRange
          min={0}
          max={100}
          step={5}
          value={weight}
          ariaLabel={`${props.label} weight`}
          onChange={handleRangeChange}
        />
      </div>
    );
  },
});

export const MatrixCandidate = defineComponent({
  name: "MatrixCandidate",
  description:
    'One candidate inside WeightedMatrix: name, right-aligned meta, scores 0–100 in criterion order, one highlight and one tradeoff for the spotlight, optional tag and onSelect. Row shows only rank, name, tag, meta and score; highlight/tradeoff appear only in the spotlight for the selected option. Its weighted score recalculates live. Do not use outside WeightedMatrix.',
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
    const scores = Array.isArray(props.scores) ? props.scores : [];
    const scoresKey = scores.join(",");
    const selected = ctx ? ctx.selected === props.id : false;
    const leader = ctx?.leader?.id === props.id;
    const rank = ctx ? ctx.rankedIds.indexOf(props.id) + 1 : 0;
    const score = ctx ? weightedScore(scores, ctx.normalizedWeights) : 0;
    const latest = useRef<WeightedCandidate>({
      id: props.id,
      name: props.name,
      meta: props.meta,
      scores,
      highlight: props.highlight,
      tradeoff: props.tradeoff,
      tag: props.tag,
    });
    latest.current = {
      id: props.id,
      name: props.name,
      meta: props.meta,
      scores,
      highlight: props.highlight,
      tradeoff: props.tradeoff,
      tag: props.tag,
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
    const showTag = tagText.length > 0 && !(leader && isLeaderTag(tagText));
    const ariaLabel = [props.name, metaText, leader ? "Leader" : showTag ? tagText : "", `${score} out of 100`].filter(Boolean).join(", ");

    return (
      <button
        {...(bindSource ? bindSource() : {})}
        type="button"
        role="radio"
        aria-label={ariaLabel}
        aria-checked={selected}
        data-candidate-id={props.id}
        style={{ order: Math.max(0, rank - 1) }}
        onClick={() => press(props.onSelect)}
        className={`forma-row-hover relative flex w-full cursor-pointer items-start gap-2.5 px-3.5 py-3 text-left transition-colors duration-[180ms] active:bg-[var(--surface-hover)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)] ${
          selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"
        }`}
      >
        {selected ? (
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[2px] bg-[var(--signal)]" />
        ) : null}
        <span className="mt-px flex h-5 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--surface-hover)] text-[12px] font-semibold leading-none tabular-nums text-[var(--fg-muted)]">
          {rankLabel(rank)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="flex items-baseline justify-between gap-3">
            <span className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate text-[14px] font-medium leading-6 text-[var(--fg)]">{props.name}</span>
              {showTag ? (
                <span className="hidden shrink-0 rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)] sm:inline">
                  {tagText}
                </span>
              ) : null}
              {leader ? (
                <span className="shrink-0 rounded-full bg-[var(--signal-soft)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--signal-ink)]">
                  Leader
                </span>
              ) : null}
            </span>
            <span className="shrink-0 text-[14px] font-semibold leading-5 tabular-nums text-[var(--fg)]">
              {metaText || null}
            </span>
          </span>
          <span className="mt-1.5 flex items-center gap-2">
            <span aria-hidden="true" className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--surface-hover)]">
              <span
                className="block h-full w-full origin-left rounded-full bg-[var(--signal)] transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                style={{ transform: `scaleX(${score / 100})` }}
              />
            </span>
            <span className="shrink-0 text-[12px] font-medium leading-4 tabular-nums text-[var(--fg-muted)]">
              {score}/100
            </span>
          </span>
        </span>
        <span
          aria-hidden="true"
          className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border transition-[background-color,border-color,color] duration-200 ${
            selected ? "border-transparent bg-[var(--accent)] text-[var(--accent-fg)]" : "border-[color:var(--line-strong)] text-transparent"
          }`}
        >
          <Check className="h-3 w-3" strokeWidth={2.5} />
        </span>
      </button>
    );
  },
});

/** User-added option row: identical layout to MatrixCandidate, with a quiet remove. */
export function CustomCandidateRow({ candidate }: { candidate: WeightedCandidate }) {
  const ctx = useWeightedMatrix();
  if (!ctx) return null;
  const selected = ctx.selected === candidate.id;
  const leader = ctx.leader?.id === candidate.id;
  const rank = ctx.rankedIds.indexOf(candidate.id) + 1;
  const score = weightedScore(candidate.scores, ctx.normalizedWeights);
  const metaText = isGenericMeta(candidate.meta) ? "" : candidate.meta.trim();
  const tagText = candidate.tag?.trim() ?? "";
  const showTag = !leader && tagText.length > 0;
  const ariaLabel = [candidate.name, metaText, leader ? "Leader" : showTag ? tagText : "Custom", `${score} out of 100`].filter(Boolean).join(", ");

  return (
    <div
      data-candidate-id={candidate.id}
      style={{ order: Math.max(0, rank - 1) }}
      className={`forma-row-hover group relative flex w-full items-start transition-colors duration-[180ms] ${
        selected
          ? "bg-[var(--surface-alt)]"
          : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"
      }`}
    >
      <button
        type="button"
        role="radio"
        aria-label={ariaLabel}
        aria-checked={selected}
        onClick={() => ctx.select(candidate.id)}
        className="relative flex w-full min-w-0 cursor-pointer items-start gap-2.5 px-3.5 py-3 text-left transition-colors duration-[180ms] active:bg-[var(--surface-hover)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)]"
      >
        {selected ? (
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[2px] bg-[var(--signal)]" />
        ) : null}
        <span className="mt-px flex h-5 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--surface-hover)] text-[12px] font-semibold leading-none tabular-nums text-[var(--fg-muted)]">
          {rankLabel(rank)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="flex items-baseline justify-between gap-3">
            <span className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate text-[14px] font-medium leading-6 text-[var(--fg)]">
                {candidate.name}
              </span>
              {!leader ? (
                <span className="hidden shrink-0 rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--fg-muted)] sm:inline">{showTag ? tagText : "Custom"}</span>
              ) : null}
              {leader ? (
                <span className="shrink-0 rounded-full bg-[var(--signal-soft)] px-2 py-0.5 text-[12px] font-medium leading-4 text-[var(--signal-ink)]">
                  Leader
                </span>
              ) : null}
            </span>
            <span className="shrink-0 text-[14px] font-semibold leading-5 tabular-nums text-[var(--fg)]">
              {metaText || null}
            </span>
          </span>
          <span className="mt-1.5 flex items-center gap-2">
            <span aria-hidden="true" className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--surface-hover)]">
              <span
                className="block h-full w-full origin-left rounded-full bg-[var(--signal)] transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                style={{ transform: `scaleX(${score / 100})` }}
              />
            </span>
            <span className="shrink-0 text-[12px] font-medium leading-4 tabular-nums text-[var(--fg-muted)]">
              {score}/100
            </span>
          </span>
        </span>
        <span
          aria-hidden="true"
          className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border transition-[background-color,border-color,color] duration-200 ${
            selected ? "border-transparent bg-[var(--accent)] text-[var(--accent-fg)]" : "border-[color:var(--line-strong)] text-transparent"
          }`}
        >
          <Check className="h-3 w-3" strokeWidth={2.5} />
        </span>
      </button>
      <button
        type="button"
        aria-label={`Remove ${candidate.name}`}
        onClick={(event) => {
          event.stopPropagation();
          ctx.removeCustomCandidate(candidate.id);
        }}
        className="absolute bottom-1.5 right-2 z-10 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--fg-muted)] opacity-0 transition-opacity duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:opacity-100 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--signal)] group-hover:opacity-100"
      >
        <X className="h-3 w-3" strokeWidth={2} />
      </button>
    </div>
  );
}
