import "@/styles/matrix.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, isReactiveAssign, reactive, useFormName, useGetFieldValue, useStateField, useTriggerAction } from "@openuidev/react-lang";
import { z } from "zod";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import type { ActionValue } from "../../types";
import { useFormaHost } from "../../hostContext";
import { CustomCandidateRow } from "./MatrixCustomRow";
import { MatrixCandidate, MatrixCriterion } from "./MatrixRows";
import { WeightedAddForm } from "./WeightedAddForm";
import { WeightedSpotlight } from "./WeightedSpotlight";
import { useImmediateInstrumentField } from "./useImmediateInstrumentField";
import { MatrixContributionLegend, useRankFlip } from "./ContributionBars";
import {
  hasScores, normalizeWeights, parseStoredCandidates, rankCandidates, sameScores, upsertEntry,
  WeightedMatrixContext, weightedScore, type WeightedCandidate, type WeightedCriterion, type WeightedMatrixState,
} from "./weightedContext";
import { solveWinningWeights, type TippingPoint } from "./weightedSensitivity";
import { matrixLabels, type HeadlinePart } from "./matrixLabels";
import { buildTipping, computeGridTippingPoints, headlineKind, MatrixTippingContext, rankingRobustness } from "./matrixTipping";

export { MatrixCandidate, MatrixCriterion, parseStoredCandidates };
const STORAGE_KEY = "weightedMatrix.customCandidates";

export const WeightedMatrix = defineComponent({
  name: "WeightedMatrix",
  description:
    "A live multi-criteria decision matrix: MatrixCriterion weight sliders renormalize shares and lift the current leader instantly. Bind selected to a $variable; clicking a MatrixCandidate writes it and fires that row's onSelect.",
  props: z.object({ title: z.string(), selected: reactive(z.string()), criteria: z.array(MatrixCriterion.ref), items: z.array(MatrixCandidate.ref) }),
  component: ({ props, renderNode, bindSource }) => {
    const lang = useFormaHost()?.lang ?? (typeof document !== "undefined" && /^fr(?:-|$)/i.test(document.documentElement.lang) ? "fr" : "en");
    const labels = matrixLabels[lang], criterionCount = props.criteria?.length ?? 0;
    const field = useStateField("selected", props.selected);
    const triggerAction = useTriggerAction(), formName = useFormName(), getField = useGetFieldValue();
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const [criteria, setCriteria] = useState<WeightedCriterion[]>([]);
    const [registered, setRegistered] = useState<WeightedCandidate[]>([]);
    const [hoveredCriterionIndex, setHoveredCriterionIndex] = useState<number | null>(null);
    const [announcement, setAnnouncement] = useState("");
    const [previewRawWeights, setPreviewRawWeights] = useState<readonly number[] | null>(null);
    const { value: customCandidates, edit, canEdit } =
      useImmediateInstrumentField("WeightedMatrix", STORAGE_KEY, bind["data-openui-source"], parseStoredCandidates);

    const registerCriterion = useCallback((entry: WeightedCriterion) => {
      setCriteria((prev) => upsertEntry(prev, entry, (a, b) => a.label === b.label && a.weight === b.weight));
    }, []);
    const removeCriterion = useCallback((id: string) => {
      setCriteria((prev) => (prev.some((entry) => entry.id === id) ? prev.filter((entry) => entry.id !== id) : prev));
    }, []);
    const registerCandidate = useCallback((entry: WeightedCandidate) => {
      setRegistered((prev) => upsertEntry(prev, entry, (a, b) =>
        a.name === b.name && a.meta === b.meta && a.highlight === b.highlight &&
        a.tradeoff === b.tradeoff && a.tag === b.tag && sameScores(a.scores, b.scores)));
    }, []);
    const removeCandidate = useCallback((id: string) => {
      setRegistered((prev) => (prev.some((entry) => entry.id === id) ? prev.filter((entry) => entry.id !== id) : prev));
    }, []);
    const addCandidate = useCallback((candidate: WeightedCandidate) => {
      edit(list => (list.some(entry => entry.id === candidate.id) ? list : [...list, candidate]));
    }, [edit]);
    const updateCustomCandidate = useCallback((candidate: WeightedCandidate) => {
      edit(list => (list.some(entry => entry.id === candidate.id) ? list.map(entry => (entry.id === candidate.id ? candidate : entry)) : list));
    }, [edit]);

    const candidates = useMemo(() => [...registered, ...customCandidates], [registered, customCandidates]);
    const normalizedWeights = useMemo(() => normalizeWeights(criteria), [criteria]);
    const ranked = useMemo(() => rankCandidates(candidates, normalizedWeights), [candidates, normalizedWeights]);
    const rankedIds = useMemo(() => ranked.map((entry) => entry.id), [ranked]);
    const leader = useMemo(() => {
      const top = ranked[0];
      return top ? { id: top.id, name: top.name, score: weightedScore(top.scores, normalizedWeights) } : null;
    }, [ranked, normalizedWeights]);
    const candidatesSig = useMemo(() => candidates.map((c) => `${c.id}:${c.scores.join(",")}`).join("|"), [candidates]);
    const tipCacheRef = useRef(new Map<string, TippingPoint[]>());
    const tippingByCriterion = useMemo(() => {
      if (criterionCount <= 1) return [];
      const lid = leader?.id ?? "";
      return criteria.map((criterion, index) => {
        const others = criteria.map((c, j) => (j === index ? "_" : c.weight)).join(",");
        const key = `${index}|${lid}|${others}|${candidatesSig}`;
        const hit = tipCacheRef.current.get(key);
        const cur = Number.isFinite(criterion.weight) ? criterion.weight : 0;
        if (hit && hit.every((t) => (t.direction === "down" ? t.weight < cur : t.weight > cur))) return hit;
        const fresh = computeGridTippingPoints(index, criteria, candidates, lid || null);
        if (tipCacheRef.current.size > 48) tipCacheRef.current.clear();
        tipCacheRef.current.set(key, fresh);
        return fresh;
      });
    }, [criterionCount, criteria, candidates, candidatesSig, leader?.id]);
    const tipping = useMemo(() => buildTipping(criteria, tippingByCriterion), [criteria, tippingByCriterion]);
    const robustness = useMemo(() => rankingRobustness(ranked, normalizedWeights), [ranked, normalizedWeights]);
    const applyPreset = useCallback((weights: number[]) => {
      if (criterionCount <= 1 || !canEdit()) return;
      criteria.forEach((criterion, index) => {
        const next = weights[index];
        if (typeof next === "number" && Number.isFinite(next)) criterion.setWeight?.(next);
      });
    }, [criterionCount, criteria, canEdit]);

    const selected = typeof field.value === "string" ? field.value : "";
    const activeTargetId = candidates.some((c) => c.id === selected) ? selected : (leader?.id ?? "");
    const dominatedIds = useMemo(() => {
      const out = new Set<string>();
      if (criterionCount <= 1 || candidates.length < 2) return out;
      const stub = Array.from({ length: criterionCount }, (_, idx) => ({ id: String(idx), label: String(idx), weight: 50 }));
      for (const candidate of candidates) {
        if (hasScores(candidate.scores, criterionCount) && solveWinningWeights(candidate.id, stub, candidates).status === "dominated") {
          out.add(candidate.id);
        }
      }
      return out;
    }, [criterionCount, candidates]);
    const selectedDominated = dominatedIds.has(activeTargetId);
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

    // One leader announcement per change, debounced so a drag never speaks every frame.
    // The first leader is adopted silently: mounting a workspace must stay quiet.
    const leaderId = leader?.id ?? "";
    const announcedRef = useRef<string | null>(null);
    const leaderRef = useRef(leader);
    leaderRef.current = leader;
    const labelsRef = useRef(labels);
    labelsRef.current = labels;
    useEffect(() => {
      if (!leaderId) return;
      if (announcedRef.current === null || announcedRef.current === leaderId) {
        announcedRef.current = leaderId;
        return;
      }
      const timer = window.setTimeout(() => {
        const current = leaderRef.current;
        if (!current) return;
        announcedRef.current = leaderId;
        setAnnouncement(labelsRef.current.newLeader(current.name, current.score));
      }, 400);
      return () => window.clearTimeout(timer);
    }, [leaderId]);

    const tip = tipping.nearestTip;
    const kind = headlineKind({
      criterionCount,
      rankedCount: ranked.length,
      tied: Boolean(robustness?.tied),
      hasTip: tip !== null,
    });
    const headline: { lead: string | null; detail: HeadlinePart[] } | null = !leader || kind === "none" ? null
      : kind === "sole" ? { lead: null, detail: [{ text: labels.oneCriterion(criteria[0]?.label ?? "") }] }
        : kind === "tied" ? { lead: null, detail: labels.tiedAt(robustness?.leaderScore ?? 0) }
          : !robustness ? null
            : {
              lead: labels.leaderBy(robustness.leaderName, robustness.margin),
              detail: kind === "holds" && tip
                ? labels.holdsWhile(criteria[tip.criterionIndex]?.label ?? "", tip.direction, tip.share, tip.currentShare)
                : [{ text: labels.noSingleFlip }],
            };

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

    const listRef = useRef<HTMLDivElement | null>(null);
    useRankFlip(listRef, rankedIds.join("|"));

    return (
      <section
        {...bind}
        {...patchAttrs(isPatched, pulseKey)}
        aria-label={props.title}
        className={`forma-reveal @container flex min-w-0 flex-col gap-3 px-1 ${patchClass(isPatched, pulseKey)}`}
      >
        <div className="flex flex-col gap-1 px-0.5">
          <h3 className="matrix-title">{props.title}</h3>
          {headline ? (
            <p className="matrix-headline">
              {leader ? <span className="sr-only">{labels.rankSummary(leader.name, leader.score)}</span> : null}
              {headline.lead ? <span className="matrix-headline-lead">{headline.lead}</span> : null}
              {headline.lead ? " " : null}
              {headline.detail.map((part, index) => part.tone === "ink"
                ? <span key={index} className="matrix-headline-ink">{part.text}</span>
                : <span key={index}>{part.text}</span>)}
            </p>
          ) : null}
          <p aria-live="polite" className="sr-only">{announcement}</p>
        </div>
        <MatrixTippingContext.Provider value={tipping}>
          <WeightedMatrixContext.Provider value={value}>
            <div className="matrix-grid grid">
              <div className="matrix-main">
                {criterionCount > 0 ? (
                  <div style={{ contain: "layout style" }} className="matrix-criteria">{renderNode(props.criteria ?? [])}</div>
                ) : null}
                <div className="matrix-ranking-slot">
                  <div
                    ref={listRef}
                    role="radiogroup"
                    aria-label={props.title}
                    style={{ contain: "layout style" }}
                    className="matrix-ranking"
                  >
                    {renderNode(props.items ?? [])}
                    {customCandidates.map((candidate) => (
                      <CustomCandidateRow key={candidate.id} candidate={candidate} />
                    ))}
                  </div>
                  <MatrixContributionLegend criteria={criteria} lang={lang} />
                  <div className="matrix-add-row"><WeightedAddForm /></div>
                </div>
              </div>
              <WeightedSpotlight />
            </div>
          </WeightedMatrixContext.Provider>
        </MatrixTippingContext.Provider>
      </section>
    );
  },
});
