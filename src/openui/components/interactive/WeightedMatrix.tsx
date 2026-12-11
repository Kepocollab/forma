import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import {
  action,
  defineComponent,
  reactive,
  useFormName,
  useStateField,
  useTriggerAction,
} from "@openuidev/react-lang";
import { Check } from "lucide-react";
import { z } from "zod";
import { clamp } from "../../format";
import type { ActionValue } from "../../types";
import {
  normalizeWeights,
  pickLeader,
  sameScores,
  upsertEntry,
  useWeightedMatrix,
  WeightedMatrixContext,
  weightedScore,
  type WeightedCandidate,
  type WeightedCriterion,
  type WeightedMatrixState,
} from "./weightedContext";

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
    const latest = useRef<WeightedCriterion>({ id: props.id, label: props.label, weight });
    latest.current = { id: props.id, label: props.label, weight };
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
        className="flex flex-col gap-1.5 rounded-[14px] bg-[var(--surface-alt)] p-3"
      >
        <div className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-[12px] font-medium leading-4 text-[var(--fg-muted)]">
            {props.label}
          </span>
          <span className="shrink-0 text-[12.5px] font-semibold leading-4 tabular-nums text-[var(--fg)]">
            {share}%
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={weight}
          style={{ "--fill": `${weight}%` } as CSSProperties}
          aria-label={`${props.label} weight`}
          onChange={(event) => field.setValue(Number(event.currentTarget.value))}
          className="forma-range w-full cursor-pointer"
        />
      </div>
    );
  },
});

export const MatrixCandidate = defineComponent({
  name: "MatrixCandidate",
  description:
    'One candidate inside WeightedMatrix: name, right-aligned meta, one highlight, scores 0–100 in criterion order, one tradeoff, optional tag and onSelect. Its weighted score recalculates live. Do not use outside WeightedMatrix.',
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
    const score = ctx ? weightedScore(scores, ctx.normalizedWeights) : 0;
    const latest = useRef<WeightedCandidate>({ id: props.id, name: props.name, scores });
    latest.current = { id: props.id, name: props.name, scores };
    const register = ctx?.registerCandidate;
    const remove = ctx?.removeCandidate;
    const id = props.id;
    useLayoutEffect(() => () => remove?.(id), [id, remove]);
    useLayoutEffect(() => {
      register?.(latest.current);
    }, [register, id, props.name, scoresKey]);
    const press = (actionValue?: ActionValue) => ctx?.select(props.id, actionValue);

    return (
      <button
        {...(bindSource ? bindSource() : {})}
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={() => press(props.onSelect)}
        className={`relative flex w-full cursor-pointer items-start gap-3 px-4 py-3.5 text-left transition-colors duration-[180ms] active:bg-[var(--surface-hover)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--signal)] ${
          selected ? "bg-[var(--surface-alt)]" : "bg-[var(--surface)] hover:bg-[var(--surface-hover)]"
        }`}
      >
        {selected ? (
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[2px] bg-[var(--signal)]" />
        ) : null}
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-[14px] font-medium leading-5 text-[var(--fg)]">{props.name}</span>
              {props.tag ? (
                <span className="shrink-0 rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-[10.5px] font-medium leading-4 text-[var(--fg-muted)]">
                  {props.tag}
                </span>
              ) : null}
              {leader ? (
                <span className="shrink-0 rounded-full bg-[var(--signal-soft)] px-2 py-0.5 text-[10.5px] font-medium leading-4 text-[var(--signal-ink)]">
                  Leader
                </span>
              ) : null}
            </span>
            <span className="shrink-0 text-[13.5px] font-semibold leading-5 tabular-nums text-[var(--fg)]">
              {props.meta}
            </span>
          </span>
          <span className="line-clamp-2 text-[12.5px] leading-5 text-[var(--fg-muted)]">{props.highlight}</span>
          <span className="mt-1 flex items-center gap-2">
            <span aria-hidden="true" className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--surface-hover)]">
              <span
                className="block h-full w-full origin-left rounded-full bg-[var(--signal)] transition-transform duration-[220ms] ease-[cubic-bezier(0.22,0.61,0.36,1)] motion-reduce:transition-none"
                style={{ transform: `scaleX(${score / 100})` }}
              />
            </span>
            <span className="shrink-0 text-[10.5px] font-medium leading-4 tabular-nums text-[var(--fg-muted)]">
              {score}/100
            </span>
          </span>
          <span className="text-[11.5px] leading-4 text-[var(--warning)]">{props.tradeoff}</span>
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

export const WeightedMatrix = defineComponent({
  name: "WeightedMatrix",
  description:
    "A live multi-criteria decision matrix: MatrixCriterion weight sliders renormalize shares and lift the current leader instantly. Bind selected to a $variable; clicking a MatrixCandidate writes it and fires that row's onSelect.",
  props: z.object({
    title: z.string(),
    selected: reactive(z.string()),
    criteria: z.array(MatrixCriterion.ref),
    items: z.array(MatrixCandidate.ref),
  }),
  component: ({ props, renderNode, bindSource }) => {
    const field = useStateField("selected", props.selected);
    const triggerAction = useTriggerAction();
    const formName = useFormName();
    const [criteria, setCriteria] = useState<WeightedCriterion[]>([]);
    const [candidates, setCandidates] = useState<WeightedCandidate[]>([]);

    const registerCriterion = useCallback((entry: WeightedCriterion) => {
      setCriteria((prev) =>
        upsertEntry(prev, entry, (a, b) => a.label === b.label && a.weight === b.weight),
      );
    }, []);
    const removeCriterion = useCallback((id: string) => {
      setCriteria((prev) =>
        prev.some((entry) => entry.id === id) ? prev.filter((entry) => entry.id !== id) : prev,
      );
    }, []);
    const registerCandidate = useCallback((entry: WeightedCandidate) => {
      setCandidates((prev) =>
        upsertEntry(prev, entry, (a, b) => a.name === b.name && sameScores(a.scores, b.scores)),
      );
    }, []);
    const removeCandidate = useCallback((id: string) => {
      setCandidates((prev) =>
        prev.some((entry) => entry.id === id) ? prev.filter((entry) => entry.id !== id) : prev,
      );
    }, []);

    const normalizedWeights = useMemo(() => normalizeWeights(criteria), [criteria]);
    const leader = useMemo(
      () => pickLeader(candidates, normalizedWeights),
      [candidates, normalizedWeights],
    );
    const selected = typeof field.value === "string" ? field.value : "";
    // Keep `select` stable across 120 Hz slider frames even though useStateField
    // returns a fresh setter each render; the ref always calls the newest one.
    const setField = useRef(field.setValue);
    setField.current = field.setValue;
    const select = useCallback(
      (id: string, actionValue?: ActionValue) => {
        setField.current(id);
        if (actionValue) void triggerAction(`Selected ${id}`, formName, actionValue);
      },
      [triggerAction, formName],
    );
    const value: WeightedMatrixState = useMemo(
      () => ({
        criteria,
        candidates,
        normalizedWeights,
        leader,
        selected,
        select,
        registerCriterion,
        removeCriterion,
        registerCandidate,
        removeCandidate,
      }),
      [
        criteria, candidates, normalizedWeights, leader, selected, select,
        registerCriterion, removeCriterion, registerCandidate, removeCandidate,
      ],
    );

    return (
      <section
        {...(bindSource ? bindSource() : {})}
        aria-label={props.title}
        className="forma-reveal flex flex-col gap-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-0.5">
          <h3 className="text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">
            {props.title}
          </h3>
          {leader ? (
            <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-[var(--signal-soft)] px-2.5 py-1 text-[11px] font-medium leading-4 text-[var(--signal-ink)]">
              <span className="min-w-0 truncate">Leader: {leader.name}</span>
              <span className="shrink-0 tabular-nums">· {leader.score}/100</span>
            </span>
          ) : null}
        </div>
        <WeightedMatrixContext.Provider value={value}>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {renderNode(props.criteria ?? [])}
          </div>
          <div className="overflow-hidden rounded-[18px] border border-[color:var(--line)] bg-[var(--surface)]">
            <div role="radiogroup" aria-label={props.title} className="divide-y divide-[color:var(--line)]">
              {renderNode(props.items ?? [])}
            </div>
          </div>
        </WeightedMatrixContext.Provider>
      </section>
    );
  },
});
