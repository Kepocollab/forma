import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  defineComponent,
  isReactiveAssign,
  reactive,
  useFormName,
  useGetFieldValue,
  useStateField,
  useTriggerAction,
} from "@openuidev/react-lang";
import { z } from "zod";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import type { ActionValue } from "../../types";
import { useFormaHost } from "../../hostContext";
import { CustomCandidateRow, MatrixCandidate, MatrixCriterion } from "./MatrixRows";
import { WeightedAddForm } from "./WeightedAddForm";
import { WeightedSpotlight } from "./WeightedSpotlight";
import { useImmediateInstrumentField } from "./useImmediateInstrumentField";
import {
  hasScores,
  normalizeWeights,
  parseStoredCandidates,
  rankCandidates,
  sameScores,
  upsertEntry,
  WeightedMatrixContext,
  weightedScore,
  type WeightedCandidate,
  type WeightedCriterion,
  type WeightedMatrixState,
} from "./weightedContext";
import { computeCriterionTippingPoints, solveWinningWeights } from "./weightedSensitivity";

export { MatrixCandidate, MatrixCriterion, parseStoredCandidates };

const STORAGE_KEY = "weightedMatrix.customCandidates";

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
    const lang = useFormaHost()?.lang ?? (typeof document !== "undefined" && /^fr(?:-|$)/i.test(document.documentElement.lang) ? "fr" : "en");
    const criterionCount = props.criteria?.length ?? 0;
    const field = useStateField("selected", props.selected);
    const triggerAction = useTriggerAction();
    const formName = useFormName();
    const getField = useGetFieldValue();
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const [criteria, setCriteria] = useState<WeightedCriterion[]>([]);
    const [registered, setRegistered] = useState<WeightedCandidate[]>([]);
    const [hoveredCriterionIndex, setHoveredCriterionIndex] = useState<number | null>(null);
    const [previewRawWeights, setPreviewRawWeights] = useState<readonly number[] | null>(null);
    const { value: customCandidates, edit, canEdit } =
      useImmediateInstrumentField("WeightedMatrix", STORAGE_KEY, bind["data-openui-source"], parseStoredCandidates);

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
      setRegistered((prev) =>
        upsertEntry(
          prev,
          entry,
          (a, b) =>
            a.name === b.name &&
            a.meta === b.meta &&
            a.highlight === b.highlight &&
            a.tradeoff === b.tradeoff &&
            a.tag === b.tag &&
            sameScores(a.scores, b.scores),
        ),
      );
    }, []);
    const removeCandidate = useCallback((id: string) => {
      setRegistered((prev) =>
        prev.some((entry) => entry.id === id) ? prev.filter((entry) => entry.id !== id) : prev,
      );
    }, []);
    const addCandidate = useCallback((candidate: WeightedCandidate) => {
      edit(list => list.some(entry => entry.id === candidate.id) ? list : [...list, candidate]);
    }, [edit]);
    const updateCustomCandidate = useCallback((candidate: WeightedCandidate) => {
      edit(list => list.some(entry => entry.id === candidate.id) ? list.map(entry => entry.id === candidate.id ? candidate : entry) : list);
    }, [edit]);

    const candidates = useMemo(
      () => [...registered, ...customCandidates],
      [registered, customCandidates],
    );
    const normalizedWeights = useMemo(() => normalizeWeights(criteria), [criteria]);
    const ranked = useMemo(
      () => rankCandidates(candidates, normalizedWeights),
      [candidates, normalizedWeights],
    );
    const rankedIds = useMemo(() => ranked.map((entry) => entry.id), [ranked]);
    const leader = useMemo(() => {
      const top = ranked[0];
      return top
        ? { id: top.id, name: top.name, score: weightedScore(top.scores, normalizedWeights) }
        : null;
    }, [ranked, normalizedWeights]);
    const tippingByCriterion = useMemo(
      () => criterionCount > 1 ? criteria.map((_, index) => computeCriterionTippingPoints(index, criteria, candidates, leader?.id ?? null)) : [],
      [criterionCount, criteria, candidates, leader?.id],
    );
    const flipCriterion = useMemo(() => {
      const idx = tippingByCriterion.findIndex((tips) => tips.length > 0);
      return idx >= 0 ? criteria[idx]?.label ?? null : null;
    }, [tippingByCriterion, criteria]);
    const applyPreset = useCallback(
      (weights: number[]) => {
        if (criterionCount <= 1 || !canEdit()) return;
        criteria.forEach((criterion, index) => {
          const next = weights[index];
          if (typeof next === "number" && Number.isFinite(next)) criterion.setWeight?.(next);
        });
      },
      [criterionCount, criteria, canEdit],
    );

    const selected = typeof field.value === "string" ? field.value : "";
    const activeTargetId = candidates.some((c) => c.id === selected) ? selected : (leader?.id ?? "");
    const selectedDominated = useMemo(
      () => (criterionCount > 1 && activeTargetId && candidates.some(c => c.id === activeTargetId && hasScores(c.scores, criteria.length))
        ? solveWinningWeights(activeTargetId, criteria, candidates).status === "dominated" : false),
      [criterionCount, activeTargetId, criteria, candidates],
    );
    const previewWeights = useMemo(() => {
      if (criterionCount <= 1 || !previewRawWeights || previewRawWeights.length === 0) return null;
      const sum = previewRawWeights.reduce((acc, w) => acc + Math.max(0, w), 0);
      return sum <= 0 ? previewRawWeights.map(() => 1 / previewRawWeights.length) : previewRawWeights.map((w) => Math.max(0, w) / sum);
    }, [criterionCount, previewRawWeights]);
    useLayoutEffect(() => { if (criterionCount <= 1) setPreviewRawWeights(null); }, [criterionCount]);
    const target = isReactiveAssign(props.selected) ? props.selected.target : null;
    const setSelected = field.setValue;
    const removeCustomCandidate = useCallback((id: string) => {
      const liveSelected = target ? getField(undefined, target) : getField(formName, field.name) ?? field.value;
      const removed = edit(list => list.some(entry => entry.id === id) ? list.filter(entry => entry.id !== id) : list);
      if (removed && liveSelected === id && canEdit()) setSelected(ranked.find(candidate => candidate.id !== id)?.id ?? "");
    }, [target, getField, formName, field.name, field.value, edit, canEdit, ranked, setSelected]);
    const select = useCallback(
      (id: string, actionValue?: ActionValue) => {
        if (!canEdit()) return;
        setSelected(id);
        if (actionValue) void triggerAction(`Selected ${id}`, formName, actionValue);
      },
      [canEdit, setSelected, triggerAction, formName],
    );

    const value: WeightedMatrixState = useMemo(
      () => ({
        lang, criterionCount, criteria,
        candidates,
        ranked,
        rankedIds,
        customCandidates,
        normalizedWeights,
        leader,
        selected,
        tippingByCriterion,
        selectedDominated,
        hoveredCriterionIndex,
        setHoveredCriterionIndex,
        previewWeights,
        previewRawWeights,
        setPreviewRawWeights,
        select,
        addCandidate,
        updateCustomCandidate,
        removeCustomCandidate,
        applyPreset,
        registerCriterion,
        removeCriterion,
        registerCandidate,
        removeCandidate,
      }),
      [
        lang, criterionCount, criteria, candidates, ranked, rankedIds, customCandidates, normalizedWeights, leader, selected,
        tippingByCriterion, selectedDominated, hoveredCriterionIndex, previewWeights, previewRawWeights,
        select, addCandidate, updateCustomCandidate, removeCustomCandidate, applyPreset,
        registerCriterion, removeCriterion, registerCandidate, removeCandidate,
      ],
    );

    // Real FLIP, two passes: READ all tops first, then WRITE via WAAPI
    // only — zero `offsetHeight` reads inside the loop, zero reflow.
    const listRef = useRef<HTMLDivElement | null>(null);
    const prevTops = useRef(new Map<string, number>());
    const flipAnims = useRef(new Map<string, Animation>());
    useEffect(() => () => {
      flipAnims.current.forEach((anim) => anim.cancel());
      flipAnims.current.clear();
    }, []);
    const orderKey = rankedIds.join("|");
    useLayoutEffect(() => {
      const list = listRef.current;
      if (!list) return;
      const reduce =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const rows = list.querySelectorAll<HTMLElement>("[data-candidate-id]");
      // Pass 1 — READ ONLY: collect tops and deltas before any write.
      const moved: { row: HTMLElement; dy: number; id: string }[] = [];
      const nextTops = new Map<string, number>();
      for (const row of rows) {
        const id = row.dataset.candidateId;
        if (!id) continue;
        const top = row.offsetTop;
        nextTops.set(id, top);
        if (reduce) continue;
        const previous = prevTops.current.get(id);
        if (previous === undefined) continue;
        const dy = previous - top;
        if (Math.abs(dy) >= 2) moved.push({ row, dy, id });
      }
      prevTops.current = nextTops;
      // Pass 2 — WRITE ONLY: WAAPI replay, no forced synchronous reflow.
      if (reduce) return;
      for (const { row, dy, id } of moved) {
        if (typeof row.animate !== "function") continue;
        // Cancel the row's previous FLIP first: rapid re-ranks restart clean
        // from the measured delta instead of stacking WAAPI animations.
        flipAnims.current.get(id)?.cancel();
        const anim = row.animate(
          [
            { transform: `translate3d(0, ${dy}px, 0)` },
            { transform: "translate3d(0, 0, 0)" },
          ],
          { duration: 280, easing: "cubic-bezier(0.45, 0, 0.15, 1)" },
        );
        flipAnims.current.set(id, anim);
      }
    }, [orderKey]);

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        aria-label={props.title}
        className={`forma-reveal @container flex min-w-0 flex-col gap-4 px-1 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-0.5">
          <h3 className="min-w-0 [overflow-wrap:anywhere] font-[family-name:var(--font-display)] text-[15px] font-semibold leading-5 tracking-[-0.015em] text-[var(--fg)]">
            {props.title}
          </h3>
          {leader && ranked.length > 1 ? (
            <span className="flex flex-wrap items-center gap-2 text-[12px] font-medium leading-4 tabular-nums text-[var(--fg-muted)]">
              <span className="text-[var(--fg)]">#1 {leader.name} · {leader.score}/100</span>
              {flipCriterion ? <span>· {lang === "fr" ? `Basculer via ${flipCriterion}` : `Flips via ${flipCriterion}`}</span> : null}
            </span>
          ) : null}
        </div>
        <WeightedMatrixContext.Provider value={value}>
          <div className={`grid grid-cols-1 gap-4 @min-[38em]:grid-cols-[minmax(0,1.2fr)_minmax(250px,0.88fr)] ${criterionCount === 1 ? "items-start" : "@min-[38em]:items-stretch"}`}>
            <div className="flex min-w-0 flex-col gap-3">
              <div className={criterionCount === 3
                ? "grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 min-[360px]:[&>*:last-child]:col-span-2 @min-[52em]:grid-cols-3 @min-[52em]:[&>*:last-child]:col-span-1"
                : criterionCount === 2 || criterionCount === 4
                  ? "grid grid-cols-1 gap-2 sm:grid-cols-2"
                  : "grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-2"}>
                {renderNode(props.criteria ?? [])}
              </div>
              <div
                ref={listRef}
                role="radiogroup"
                aria-label={props.title}
                className="relative flex flex-col gap-px overflow-hidden rounded-xl border border-[color:var(--line)] bg-[var(--line)] shadow-[var(--shadow-card)]"
              >
                {renderNode(props.items ?? [])}
                {customCandidates.map((candidate) => (
                  <CustomCandidateRow key={candidate.id} candidate={candidate} />
                ))}
              </div>
              <WeightedAddForm />
            </div>
            <WeightedSpotlight />
          </div>
        </WeightedMatrixContext.Provider>
      </section>
    );
  },
});
