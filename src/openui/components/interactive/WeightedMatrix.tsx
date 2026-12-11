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
  rankCandidates,
  sameScores,
  upsertEntry,
  WeightedMatrixContext,
  weightedScore,
  type WeightedCandidate,
  type WeightedCriterion,
  type WeightedMatrixState,
} from "./weightedContext";

export { MatrixCandidate, MatrixCriterion };

const STORAGE_KEY = "weightedMatrix.customCandidates";

function parseStoredCandidates(value: unknown): WeightedCandidate[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Partial<WeightedCandidate>;
    if (typeof record.id !== "string" || typeof record.name !== "string") return [];
    return [
      {
        id: record.id,
        name: record.name,
        meta: typeof record.meta === "string" ? record.meta : "",
        scores: Array.isArray(record.scores)
          ? record.scores.map((score) => (Number.isFinite(score) ? score : 0))
          : [],
        highlight: typeof record.highlight === "string" ? record.highlight : "",
        tradeoff: typeof record.tradeoff === "string" ? record.tradeoff : "",
        tag: typeof record.tag === "string" ? record.tag : undefined,
        isCustom: true,
      },
    ];
  });
}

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
    const [ready, setReady] = useState(false);
    const dirty = useRef(false);

    // Custom options live in OpenUI form state, so they survive workspace switches.
    useEffect(() => {
      setCustomCandidates(parseStoredCandidates(getField(undefined, STORAGE_KEY)));
      setReady(true);
    }, [getField]);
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
    const removeCustomCandidate = useCallback((id: string) => {
      dirty.current = true;
      setCustomCandidates((prev) => prev.filter((entry) => entry.id !== id));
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
    const setField = useRef(field.setValue);
    useLayoutEffect(() => { setField.current = field.setValue; }, [field.setValue]);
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
        rankedIds,
        customCandidates,
        normalizedWeights,
        leader,
        selected,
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
        criteria, candidates, rankedIds, customCandidates, normalizedWeights, leader, selected,
        select, addCandidate, removeCustomCandidate, applyPreset,
        registerCriterion, removeCriterion, registerCandidate, removeCandidate,
      ],
    );

    // Real FLIP: measure layout tops, replay the delta, settle to zero.
    const listRef = useRef<HTMLDivElement | null>(null);
    const prevTops = useRef(new Map<string, number>());
    const orderKey = rankedIds.join("|");
    useLayoutEffect(() => {
      const list = listRef.current;
      if (!list) return;
      const reduce =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const rows = list.querySelectorAll<HTMLElement>("[data-candidate-id]");
      for (const row of rows) {
        const id = row.dataset.candidateId;
        if (!id) continue;
        const top = row.offsetTop;
        const previous = prevTops.current.get(id);
        prevTops.current.set(id, top);
        if (previous === undefined || reduce) continue;
        const dy = previous - top;
        if (Math.abs(dy) < 2) continue;
        row.style.transition = "none";
        row.style.transform = `translate3d(0, ${dy}px, 0)`;
        void row.offsetHeight;
        row.style.transition = "transform 280ms cubic-bezier(0.22, 0.61, 0.36, 1)";
        row.style.transform = "translate3d(0, 0, 0)";
        row.addEventListener(
          "transitionend",
          () => {
            row.style.transition = "";
            row.style.transform = "";
          },
          { once: true },
        );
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
          <div className="grid grid-cols-1 gap-3.5 @min-[560px]:grid-cols-[minmax(0,1.2fr)_minmax(250px,0.88fr)] @min-[560px]:items-start">
            <div className="flex min-w-0 flex-col gap-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {renderNode(props.criteria ?? [])}
              </div>
              <div
                ref={listRef}
                role="radiogroup"
                aria-label={props.title}
                className="relative flex flex-col gap-px overflow-hidden rounded-[16px] border border-[color:var(--line)] bg-[var(--line)]"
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
