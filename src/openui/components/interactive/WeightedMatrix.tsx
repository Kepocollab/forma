import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  defineComponent,
  reactive,
  useFormName,
  useGetFieldValue,
  useSetFieldValue,
  useStateField,
  useTriggerAction,
} from "@openuidev/react-lang";
import { z } from "zod";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import type { ActionValue } from "../../types";
import { CustomCandidateRow, MatrixCandidate, MatrixCriterion } from "./MatrixRows";
import { WeightedAddForm } from "./WeightedAddForm";
import { WeightedSpotlight } from "./WeightedSpotlight";
import {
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
    const field = useStateField("selected", props.selected);
    const triggerAction = useTriggerAction();
    const formName = useFormName();
    const getField = useGetFieldValue();
    const setFieldValue = useSetFieldValue();
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const [criteria, setCriteria] = useState<WeightedCriterion[]>([]);
    const [registered, setRegistered] = useState<WeightedCandidate[]>([]);
    const [customCandidates, setCustomCandidates] = useState<WeightedCandidate[]>([]);
    const [hoveredCriterionIndex, setHoveredCriterionIndex] = useState<number | null>(null);
    const [previewRawWeights, setPreviewRawWeights] = useState<readonly number[] | null>(null);
    const [ready, setReady] = useState(false);
    const dirty = useRef(false);

    // Custom options live in OpenUI form state, so they survive workspace switches.
    // Read during render: <Renderer> hydrates initialState in its own parent
    // effect (child effects run first), and getField's identity never changes,
    // so a [getField] effect would miss the populated store on single-mount.
    const storedRaw = getField(undefined, STORAGE_KEY);
    useEffect(() => {
      if (dirty.current) return;
      setCustomCandidates(parseStoredCandidates(storedRaw));
      setReady(true);
    }, [storedRaw]);
    useEffect(() => {
      if (!ready || !dirty.current) return;
      setFieldValue(undefined, "WeightedMatrix", STORAGE_KEY, customCandidates, true);
    }, [customCandidates, ready, setFieldValue]);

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
      dirty.current = true;
      setCustomCandidates((prev) =>
        prev.some((entry) => entry.id === candidate.id) ? prev : [...prev, candidate],
      );
    }, []);

    const candidates = useMemo(
      () => [...registered, ...customCandidates],
      [registered, customCandidates],
    );
    useEffect(() => {
      if (candidates.length === 0 || typeof window === "undefined") return;
      window.dispatchEvent(new CustomEvent("forma:matrix-count", { detail: { count: candidates.length } }));
    }, [candidates.length]);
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
      () => criteria.map((_, index) => computeCriterionTippingPoints(index, criteria, candidates, leader?.id ?? null)),
      [criteria, candidates, leader?.id],
    );
    const applyPreset = useCallback(
      (weights: number[]) => {
        criteria.forEach((criterion, index) => {
          const next = weights[index];
          if (typeof next === "number" && Number.isFinite(next)) criterion.setWeight?.(next);
        });
      },
      [criteria],
    );

    const selected = typeof field.value === "string" ? field.value : "";
    const activeTargetId = candidates.some((c) => c.id === selected) ? selected : (leader?.id ?? "");
    const selectedDominated = useMemo(
      () => (activeTargetId ? solveWinningWeights(activeTargetId, criteria, candidates).status === "dominated" : false),
      [activeTargetId, criteria, candidates],
    );
    const previewWeights = useMemo(() => {
      if (!previewRawWeights || previewRawWeights.length === 0) return null;
      const sum = previewRawWeights.reduce((acc, w) => acc + Math.max(0, w), 0);
      return sum <= 0 ? previewRawWeights.map(() => 1 / previewRawWeights.length) : previewRawWeights.map((w) => Math.max(0, w) / sum);
    }, [previewRawWeights]);
    const setField = useRef(field.setValue);
    useLayoutEffect(() => { setField.current = field.setValue; }, [field.setValue]);
    const removeCustomCandidate = useCallback((id: string) => {
      if (id === selected) setField.current(ranked.find((candidate) => candidate.id !== id)?.id ?? "");
      dirty.current = true;
      setCustomCandidates((prev) => prev.filter((entry) => entry.id !== id));
    }, [ranked, selected]);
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
        removeCustomCandidate,
        applyPreset,
        registerCriterion,
        removeCriterion,
        registerCandidate,
        removeCandidate,
      }),
      [
        criteria, candidates, ranked, rankedIds, customCandidates, normalizedWeights, leader, selected,
        tippingByCriterion, selectedDominated, hoveredCriterionIndex, previewWeights, previewRawWeights,
        select, addCandidate, removeCustomCandidate, applyPreset,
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
        className={`forma-reveal @container flex flex-col gap-2.5 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-0.5">
          <h3 className="text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[var(--fg)]">
            {props.title}
          </h3>
        </div>
        <WeightedMatrixContext.Provider value={value}>
          <div className="grid grid-cols-1 gap-3.5 @min-[560px]:grid-cols-[minmax(0,1.2fr)_minmax(250px,0.88fr)] @min-[560px]:items-stretch">
            <div className="flex min-w-0 flex-col gap-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {renderNode(props.criteria ?? [])}
              </div>
              <div
                ref={listRef}
                role="radiogroup"
                aria-label={props.title}
                className="relative flex flex-col gap-px overflow-hidden rounded-[20px] border border-[color:var(--line)] bg-[var(--line)]"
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
