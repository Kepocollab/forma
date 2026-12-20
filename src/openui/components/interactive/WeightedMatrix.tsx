import "@/styles/matrix.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { defineComponent, isReactiveAssign, reactive, useFormName, useGetFieldValue, useStateField, useTriggerAction } from "@openuidev/react-lang";
import { z } from "zod";
import { patchAttrs, patchClass, usePatchHighlight } from "../../patchHighlight";
import type { ActionValue } from "../../types";
import { useFormaHost } from "../../hostContext";
import { CustomCandidateRow } from "./MatrixCustomRow";
import { MatrixCandidate, MatrixCriterion, MatrixVerdict } from "./MatrixRows";
import { WeightedAddForm } from "./WeightedAddForm";
import { CustomCriterionRow, WeightedAddCriterionForm } from "./WeightedCriterionControls";
import { WeightedSpotlight } from "./WeightedSpotlight";
import { useImmediateInstrumentField } from "./useImmediateInstrumentField";
import { MatrixContributionLegend, useRankFlip } from "./ContributionBars";
import { useListFlip } from "./interactiveMotion";
import {
  hasScores, normalizeWeights, parseCriterionLabels, parseCustomCriteria, parseScoreOverrides,
  parseStoredCandidates, rankCandidates, resolveCandidateScores, sameScores, spliceScoreOverrides, upsertEntry,
  WeightedMatrixContext, weightedScore, type WeightedCandidate, type WeightedCriterion, type WeightedMatrixState,
} from "./weightedContext";
import { solveWinningWeights, type TippingPoint } from "./weightedSensitivity";
import { matrixLabels, type HeadlinePart } from "./matrixLabels";
import { buildTipping, computeGridTippingPoints, headlineKind, MatrixTippingContext, rankingRobustness } from "./matrixTipping";

export { MatrixCandidate, MatrixCriterion, parseStoredCandidates };
const STORAGE_KEY = "weightedMatrix.customCandidates", SCORES_KEY = "weightedMatrix.scoreOverrides";
const CRITERIA_KEY = "weightedMatrix.customCriteria", LABELS_KEY = "weightedMatrix.criterionLabels";

export const WeightedMatrix = defineComponent({
  name: "WeightedMatrix",
  description:
    'A live multi-criteria decision matrix: MatrixCriterion weight sliders renormalize shares and lift the current #1 recommendation instantly. Bind selected to a $variable initialized to "" (the user\'s own pick, distinct from the live #1 recommendation); clicking a MatrixCandidate toggles it and fires onSelect when selecting.',
  props: z.object({ title: z.string(), selected: reactive(z.string()), criteria: z.array(MatrixCriterion.ref), items: z.array(MatrixCandidate.ref) }),
  component: ({ props, renderNode, bindSource }) => {
    const host = useFormaHost();
    const lang = host?.lang ?? (typeof document !== "undefined" && /^fr(?:-|$)/i.test(document.documentElement.lang) ? "fr" : "en");
    const canEditUi = !Boolean(host?.readOnly), labels = matrixLabels[lang], basePropCount = props.criteria?.length ?? 0;
    const field = useStateField("selected", props.selected);
    const triggerAction = useTriggerAction(), formName = useFormName(), getField = useGetFieldValue();
    const { bind, isPatched, pulseKey } = usePatchHighlight(bindSource);
    const src = bind["data-openui-source"];
    const [registeredCriteria, setRegisteredCriteria] = useState<WeightedCriterion[]>([]);
    const [registered, setRegistered] = useState<WeightedCandidate[]>([]);
    const [hoveredCriterionIndex, setHoveredCriterionIndex] = useState<number | null>(null);
    const [announcement, setAnnouncement] = useState("");
    const [previewRawWeights, setPreviewRawWeights] = useState<readonly number[] | null>(null);
    const { value: storedCustomCandidates, edit, canEdit } = useImmediateInstrumentField("WeightedMatrix", STORAGE_KEY, src, parseStoredCandidates);
    const { value: scoreOverrides, edit: editScores } = useImmediateInstrumentField("WeightedMatrix", SCORES_KEY, src, parseScoreOverrides);
    const { value: storedCustomCriteria, edit: editCriteria } = useImmediateInstrumentField("WeightedMatrix", CRITERIA_KEY, src, parseCustomCriteria);
    const { value: criterionLabels, edit: editLabels } = useImmediateInstrumentField("WeightedMatrix", LABELS_KEY, src, parseCriterionLabels);

    const registerCriterion = useCallback((entry: WeightedCriterion) => setRegisteredCriteria((p) => upsertEntry(p, entry, (a, b) => a.label === b.label && a.weight === b.weight)), []);
    const removeCriterion = useCallback((id: string) => setRegisteredCriteria((p) => (p.some((e) => e.id === id) ? p.filter((e) => e.id !== id) : p)), []);
    const registerCandidate = useCallback((entry: WeightedCandidate) => setRegistered((p) => upsertEntry(p, entry, (a, b) =>
      a.name === b.name && a.meta === b.meta && a.highlight === b.highlight && a.tradeoff === b.tradeoff && a.tag === b.tag && sameScores(a.scores, b.scores))), []);
    const removeCandidate = useCallback((id: string) => setRegistered((p) => (p.some((e) => e.id === id) ? p.filter((e) => e.id !== id) : p)), []);
    const addCandidate = useCallback((c: WeightedCandidate) => { edit((l) => (l.some((e) => e.id === c.id) ? l : [...l, c])); }, [edit]);
    const updateCustomCandidate = useCallback((c: WeightedCandidate) => { edit((l) => (l.some((e) => e.id === c.id) ? l.map((e) => (e.id === c.id ? c : e)) : l)); }, [edit]);
    const setCandidateScores = useCallback((id: string, scores: number[]) => { editScores((p) => ({ ...p, [id]: scores })); }, [editScores]);
    const updateCustomCriterionWeight = useCallback((id: string, weight: number) => {
      const safe = Math.max(0, Math.min(100, Math.round(weight)));
      editCriteria((l) => (l.some((c) => c.id === id && c.weight !== safe) ? l.map((c) => (c.id === id ? { ...c, weight: safe } : c)) : l));
    }, [editCriteria]);
    const addCustomCriterion = useCallback((label: string, weight: number) => {
      const clean = label.trim();
      if (!clean) return;
      editCriteria((l) => [...l, { id: `crit-${Date.now().toString(36)}-${l.length}`, label: clean, weight: Math.max(0, Math.min(100, Math.round(weight))) }]);
    }, [editCriteria]);
    const removeCustomCriterion = useCallback((id: string) => {
      const idx = storedCustomCriteria.findIndex((c) => c.id === id);
      if (idx < 0) return;
      const removeAt = registeredCriteria.length + idx;
      editCriteria((l) => l.filter((c) => c.id !== id));
      editScores((p) => spliceScoreOverrides(p, removeAt));
      edit((l) => (l.some((c) => c.scores.length > removeAt) ? l.map((c) => (c.scores.length > removeAt ? { ...c, scores: c.scores.filter((_, i) => i !== removeAt) } : c)) : l));
    }, [storedCustomCriteria, registeredCriteria.length, editCriteria, editScores, edit]);
    const renameCriterion = useCallback((id: string, label: string) => {
      const clean = label.trim();
      if (!clean) return;
      if (storedCustomCriteria.some((c) => c.id === id)) editCriteria((l) => l.map((c) => (c.id === id ? { ...c, label: clean } : c)));
      else editLabels((p) => (p[id] === clean ? p : { ...p, [id]: clean }));
    }, [storedCustomCriteria, editCriteria, editLabels]);

    const customCriteria = useMemo<WeightedCriterion[]>(
      () => storedCustomCriteria.map((e) => ({ id: e.id, label: e.label, weight: e.weight, isCustom: true, setWeight: (n: number) => updateCustomCriterionWeight(e.id, n) })),
      [storedCustomCriteria, updateCustomCriterionWeight],
    );
    const criteria = useMemo<WeightedCriterion[]>(
      () => [...registeredCriteria.map((c) => (criterionLabels[c.id] && criterionLabels[c.id] !== c.label ? { ...c, label: criterionLabels[c.id]! } : c)), ...customCriteria],
      [registeredCriteria, criterionLabels, customCriteria],
    );
    const criterionCount = Math.max(basePropCount, registeredCriteria.length) + storedCustomCriteria.length;
    const scoreTargetCount = criteria.length > 0 ? criteria.length : criterionCount;
    const resolveScores = useCallback(
      (id: string, baseScores: readonly number[]) => resolveCandidateScores(baseScores, scoreOverrides[id], scoreTargetCount, storedCustomCriteria.length > 0),
      [scoreOverrides, scoreTargetCount, storedCustomCriteria.length],
    );
    const customCandidates = useMemo(
      () => storedCustomCandidates.map((c) => ({ ...c, scores: resolveCandidateScores(c.scores, undefined, scoreTargetCount, storedCustomCriteria.length > 0 && (c.scores.length > 0 || basePropCount === 0)) })),
      [storedCustomCandidates, scoreTargetCount, storedCustomCriteria.length, basePropCount],
    );
    const candidates = useMemo(() => [...registered.map((c) => ({ ...c, scores: resolveScores(c.id, c.scores) })), ...customCandidates], [registered, resolveScores, customCandidates]);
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
      const customPatch = new Map<string, number>();
      criteria.forEach((criterion, index) => {
        const next = weights[index];
        if (typeof next !== "number" || !Number.isFinite(next)) return;
        if (criterion.isCustom) customPatch.set(criterion.id, Math.max(0, Math.min(100, Math.round(next))));
        else criterion.setWeight?.(next);
      });
      if (customPatch.size > 0) editCriteria((l) => l.map((c) => (customPatch.has(c.id) ? { ...c, weight: customPatch.get(c.id)! } : c)));
    }, [criterionCount, criteria, canEdit, editCriteria]);

    const selected = typeof field.value === "string" ? field.value : "";
    const activeTargetId = candidates.some((c) => c.id === selected) ? selected : (leader?.id ?? "");
    const dominatedIds = useMemo(() => {
      const out = new Set<string>();
      if (criterionCount <= 1 || candidates.length < 2) return out;
      const stub = Array.from({ length: criterionCount }, (_, idx) => ({ id: String(idx), label: String(idx), weight: 50 }));
      for (const c of candidates) if (hasScores(c.scores, criterionCount) && solveWinningWeights(c.id, stub, candidates).status === "dominated") out.add(c.id);
      return out;
    }, [criterionCount, candidates]);
    const selectedDominated = dominatedIds.has(activeTargetId);
    const previewWeights = useMemo(() => {
      if (criterionCount <= 1 || !previewRawWeights || previewRawWeights.length === 0) return null;
      const sum = previewRawWeights.reduce((acc, w) => acc + Math.max(0, w), 0);
      return sum <= 0 ? previewRawWeights.map(() => 1 / previewRawWeights.length) : previewRawWeights.map((w) => Math.max(0, w) / sum);
    }, [criterionCount, previewRawWeights]);
    useLayoutEffect(() => { if (criterionCount <= 1) setPreviewRawWeights(null); }, [criterionCount]);
    const target = isReactiveAssign(props.selected) ? props.selected.target : null, setSelected = field.setValue;
    const removeCustomCandidate = useCallback((id: string) => {
      const liveSelected = target ? getField(undefined, target) : getField(formName, field.name) ?? field.value;
      const removed = edit((l) => (l.some((e) => e.id === id) ? l.filter((e) => e.id !== id) : l));
      if (removed && liveSelected === id && canEdit()) setSelected("");
    }, [target, getField, formName, field.name, field.value, edit, canEdit, setSelected]);
    const select = useCallback((id: string, actionValue?: ActionValue) => {
      if (!canEdit()) return;
      const next = selected === id ? "" : id;
      setSelected(next);
      if (next && actionValue) void triggerAction(`Selected ${id}`, formName, actionValue);
    }, [canEdit, selected, setSelected, triggerAction, formName]);

    // One leader announcement per change, debounced so a drag never speaks every frame.
    const leaderId = leader?.id ?? "", announcedRef = useRef<string | null>(null);
    const leaderRef = useRef(leader); leaderRef.current = leader;
    const labelsRef = useRef(labels); labelsRef.current = labels;
    useEffect(() => {
      if (!leaderId) return;
      if (announcedRef.current === null || announcedRef.current === leaderId) { announcedRef.current = leaderId; return; }
      const timer = window.setTimeout(() => {
        const current = leaderRef.current;
        if (!current) return;
        announcedRef.current = leaderId;
        setAnnouncement(labelsRef.current.newLeader(current.name, current.score));
      }, 400);
      return () => window.clearTimeout(timer);
    }, [leaderId]);

    const tip = tipping.nearestTip;
    const kind = headlineKind({ criterionCount, rankedCount: ranked.length, tied: Boolean(robustness?.tied), hasTip: tip !== null });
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
        lang, criterionCount, criteria, candidates, ranked, rankedIds, customCandidates, normalizedWeights,
        leader, selected, tippingByCriterion, selectedDominated, hoveredCriterionIndex, setHoveredCriterionIndex,
        previewWeights, previewRawWeights, setPreviewRawWeights, select, addCandidate, updateCustomCandidate,
        removeCustomCandidate, applyPreset, registerCriterion, removeCriterion, registerCandidate, removeCandidate,
        canEdit: canEditUi, criterionLabels, resolveCandidateScores: resolveScores,
        setCandidateScores, addCustomCriterion, removeCustomCriterion, renameCriterion,
      }),
      [
        lang, criterionCount, criteria, candidates, ranked, rankedIds, customCandidates, normalizedWeights, leader, selected,
        tippingByCriterion, selectedDominated, hoveredCriterionIndex, previewWeights, previewRawWeights,
        select, addCandidate, updateCustomCandidate, removeCustomCandidate, applyPreset,
        registerCriterion, removeCriterion, registerCandidate, removeCandidate,
        canEditUi, criterionLabels, resolveScores, setCandidateScores, addCustomCriterion, removeCustomCriterion, renameCriterion,
      ],
    );

    const picked = useMemo(() => {
      if (!selected || selected === leader?.id) return null;
      const match = candidates.find((c) => c.id === selected);
      if (!match) return null;
      const rank = rankedIds.indexOf(match.id) + 1;
      const score = criteria.length > 0 && hasScores(match.scores, criteria.length) ? weightedScore(match.scores, normalizedWeights) : null;
      return { id: match.id, name: match.name, rank, score };
    }, [selected, leader?.id, candidates, rankedIds, criteria.length, normalizedWeights]);

    const listRef = useRef<HTMLDivElement | null>(null);
    const criteriaRef = useRef<HTMLDivElement | null>(null);
    useRankFlip(listRef, rankedIds.join("|"));
    useListFlip(criteriaRef, criteria.map((criterion) => criterion.id).join("|"), "[data-criterion-id]", "criterionId", 280);

    return (
      <section {...bind} {...patchAttrs(isPatched, pulseKey)} aria-label={props.title}
        className={`forma-reveal @container flex min-w-0 flex-col gap-3 px-1 ${patchClass(isPatched, pulseKey)}`}>
        <div className="matrix-head">
          <h3 className="matrix-title">{props.title}</h3>
          {leader ? <MatrixVerdict name={leader.name} score={leader.score} lang={lang} tied={Boolean(robustness?.tied)} picked={picked} /> : null}
          {headline ? (
            <p className="matrix-headline">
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
            <div className="matrix-grid">
              <div className="matrix-main">
                {criterionCount > 0 || canEditUi ? (
                  <div ref={criteriaRef} style={{ contain: "layout style" }} className="matrix-criteria">
                    {renderNode(props.criteria ?? [])}
                    {customCriteria.map((criterion) => <CustomCriterionRow key={criterion.id} criterion={criterion} />)}
                    {canEditUi ? <WeightedAddCriterionForm /> : null}
                  </div>
                ) : null}
                <div className="matrix-ranking-slot">
                  <div ref={listRef} role="group" aria-label={props.title} style={{ contain: "layout style" }} className="matrix-ranking">
                    {renderNode(props.items ?? [])}
                    {customCandidates.map((candidate) => <CustomCandidateRow key={candidate.id} candidate={candidate} />)}
                  </div>
                  <MatrixContributionLegend criteria={criteria} lang={lang} />
                  <div className="matrix-add-row"><WeightedAddForm /></div>
                </div>
                <WeightedSpotlight />
              </div>
            </div>
          </WeightedMatrixContext.Provider>
        </MatrixTippingContext.Provider>
      </section>
    );
  },
});
