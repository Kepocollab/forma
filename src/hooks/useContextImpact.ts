import { useCallback, useMemo, useRef, useState } from "react";
import {
  analyzeSourcesForWorkspace,
  recomputePlanProposalWithParallel,
} from "@/context/impact";
import type {
  ImpactProposal,
  LocalSource,
  SourceExcerpt,
  WorkspaceContextRecord,
} from "@/context/types";
import type { useFormaSession } from "@/hooks/useFormaSession";
import {
  cloneRecord,
  emptyContextRecord,
  isProposalStale,
  mergeSourcesIntoRecord,
} from "./contextWorkspaceHelpers";

type Session = ReturnType<typeof useFormaSession>;

interface ImpactHookArgs {
  session: Session;
  activeWsId: string;
  activeRecord: WorkspaceContextRecord | undefined;
  recordsRef: React.MutableRefObject<Record<string, WorkspaceContextRecord>>;
  saveRecord: (record: WorkspaceContextRecord) => void;
}

export function useContextImpact({
  session,
  activeWsId,
  activeRecord,
  recordsRef,
  saveRecord,
}: ImpactHookArgs) {
  const [proposals, setProposals] = useState<Record<string, ImpactProposal | null>>({});
  const [appliedProposals, setAppliedProposals] = useState<Record<string, ImpactProposal | null>>({});
  const initialProposalsRef = useRef<Record<string, ImpactProposal>>({});
  const applyingRef = useRef(false);

  const rawProposal = activeWsId ? (proposals[activeWsId] ?? null) : null;
  const activeProposal = useMemo<ImpactProposal | null>(() => {
    if (!rawProposal) return null;
    if (isProposalStale(rawProposal, activeRecord)) return { ...rawProposal, status: "stale" };
    return rawProposal;
  }, [activeRecord, rawProposal]);

  const evaluateIncomingForActive = useCallback((source: LocalSource, excerpts: SourceExcerpt[]) => {
    if (!activeWsId || !session.code) return;
    const baseRec = recordsRef.current[activeWsId] ?? emptyContextRecord(activeWsId);
    const merged = mergeSourcesIntoRecord(baseRec, [source], excerpts);
    saveRecord(merged);
    const dispatch = analyzeSourcesForWorkspace({
      workspaceId: activeWsId,
      requestId: `req-${Date.now().toString(36)}`,
      sources: merged.sources,
      excerpts: merged.excerpts,
      currentCode: session.code,
      currentState: session.liveState,
      contextRecord: merged,
      incomingSourceId: source.id,
    });
    if (dispatch.mode === "impact") {
      const initial: ImpactProposal =
        dispatch.proposal.status === "applied" || dispatch.proposal.kind === "ambiguous" || dispatch.proposal.kind === "contradiction"
          ? dispatch.proposal
          : { ...dispatch.proposal, status: "ready" };
      initialProposalsRef.current[activeWsId] = initial;
      setProposals((prev) => ({ ...prev, [activeWsId]: initial }));
      setAppliedProposals((prev) => ({ ...prev, [activeWsId]: null }));
    }
  }, [activeWsId, recordsRef, saveRecord, session.code, session.liveState]);

  const previewImpact = useCallback(() => {
    if (!activeWsId || !activeProposal) return;
    setProposals((prev) => ({ ...prev, [activeWsId]: { ...activeProposal, status: "preview" } }));
  }, [activeProposal, activeWsId]);

  const toggleParallel = useCallback((enabled: boolean) => {
    if (!activeWsId || !activeProposal || activeProposal.kind !== "plan") return;
    const updated = recomputePlanProposalWithParallel(activeProposal, session.code, session.liveState, enabled);
    setProposals((prev) => ({ ...prev, [activeWsId]: { ...updated, status: "preview" } }));
  }, [activeProposal, activeWsId, session.code, session.liveState]);

  const applyImpact = useCallback(() => {
    if (!activeWsId || !activeProposal || applyingRef.current) return;
    if (activeProposal.status === "stale") { session.notify("Le plan a changé — cliquez sur Recalculer."); return; }
    const ws = session.workspaces.find((w) => w.id === activeWsId);
    if (ws?.status === "locked") {
      session.notify("Espace verrouillé — déverrouillez-le ou choisissez Garder en Plan B.");
      return;
    }
    const baseRec = recordsRef.current[activeWsId] ?? emptyContextRecord(activeWsId);
    if (baseRec.appliedFingerprints.includes(activeProposal.sourceFingerprint)) {
      session.notify("Cette mise à jour est déjà appliquée.");
      return;
    }
    applyingRef.current = true;
    try {
      const committed = session.commitLocalPatch({
        code: activeProposal.nextCode,
        stateChanges: activeProposal.stateChanges,
        prevContextRevision: baseRec.revision,
        label: activeProposal.lang === "fr" ? "Mise à jour appliquée" : "Update applied",
      });
      if (!committed) return;
      const addedProv = Object.fromEntries(activeProposal.addedProvenance.map((p) => [p.refId, p]));
      const nextRec = mergeSourcesIntoRecord(baseRec, [], [], {
        provenance: addedProv,
        bumpRevision: true,
        appliedFingerprint: activeProposal.sourceFingerprint,
      });
      saveRecord(nextRec);
      const appliedProp: ImpactProposal = { ...activeProposal, status: "applied" };
      setProposals((prev) => ({ ...prev, [activeWsId]: appliedProp }));
      setAppliedProposals((prev) => ({ ...prev, [activeWsId]: appliedProp }));
    } finally {
      window.setTimeout(() => { applyingRef.current = false; }, 120);
    }
  }, [activeProposal, activeWsId, recordsRef, saveRecord, session]);

  const revertImpact = useCallback(() => {
    if (!activeWsId || !activeProposal) return;
    setProposals((prev) => ({ ...prev, [activeWsId]: { ...activeProposal, status: "ready" } }));
  }, [activeProposal, activeWsId]);

  const keepAsPlanB = useCallback(() => {
    if (!activeWsId || !activeProposal) return;
    const forkId = session.forkWithChanges({
      code: activeProposal.nextCode,
      stateChanges: activeProposal.stateChanges,
      localOnly: true,
    });
    if (!forkId) return;
    const baseRec = recordsRef.current[activeWsId] ?? emptyContextRecord(activeWsId);
    const addedProv = Object.fromEntries(activeProposal.addedProvenance.map((p) => [p.refId, p]));
    saveRecord({
      ...cloneRecord(baseRec),
      workspaceId: forkId,
      provenance: { ...baseRec.provenance, ...addedProv },
      appliedFingerprints: [...baseRec.appliedFingerprints, activeProposal.sourceFingerprint],
    });
    setProposals((prev) => ({ ...prev, [activeWsId]: { ...activeProposal, status: "ready" } }));
  }, [activeProposal, activeWsId, recordsRef, saveRecord, session]);

  const undoAppliedImpact = useCallback(() => session.undo(), [session]);

  const recalculateImpact = useCallback(() => {
    if (!activeWsId || !activeProposal || !activeRecord) return;
    const src = activeRecord.sources.find((s) => s.id === activeProposal.sourceId);
    const exc = activeRecord.excerpts.find((e) => e.id === activeProposal.excerptId);
    if (src && exc) evaluateIncomingForActive(src, [exc]);
  }, [activeProposal, activeRecord, activeWsId, evaluateIncomingForActive]);

  const resolveAmbiguity = useCallback((patch: { taskId?: string; daysDelta?: number; endDateIso?: string }) => {
    if (!activeWsId || !activeProposal || !activeRecord) return;
    const dispatch = analyzeSourcesForWorkspace({
      workspaceId: activeWsId,
      requestId: `req-${Date.now().toString(36)}`,
      sources: activeRecord.sources,
      excerpts: activeRecord.excerpts,
      currentCode: session.code,
      currentState: session.liveState,
      contextRecord: activeRecord,
      incomingSourceId: activeProposal.sourceId,
      overrideChoice: patch,
    });
    if (dispatch.mode === "impact") {
      setProposals((prev) => ({ ...prev, [activeWsId]: { ...dispatch.proposal, status: "preview" } }));
    }
  }, [activeProposal, activeRecord, activeWsId, session.code, session.liveState]);

  const restoreOnUndo = useCallback((wsId: string) => {
    setAppliedProposals((prev) => {
      const last = prev[wsId];
      if (!last) return prev;
      const original = initialProposalsRef.current[wsId];
      setProposals((p) => ({ ...p, [wsId]: original ? { ...original, status: "ready" } : { ...last, status: "ready" } }));
      return { ...prev, [wsId]: null };
    });
  }, []);

  const clearForWorkspace = useCallback((wsId: string) => {
    setProposals((prev) => { const next = { ...prev }; delete next[wsId]; return next; });
    setAppliedProposals((prev) => { const next = { ...prev }; delete next[wsId]; return next; });
  }, []);

  return {
    activeProposal,
    appliedProposals,
    evaluateIncomingForActive,
    previewImpact,
    toggleParallel,
    applyImpact,
    revertImpact,
    keepAsPlanB,
    undoAppliedImpact,
    recalculateImpact,
    resolveAmbiguity,
    restoreOnUndo,
    clearForWorkspace,
  };
}
