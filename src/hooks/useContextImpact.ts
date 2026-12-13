import { pendingQuote, resumePending } from "@/context/impact/pendingQuote";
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
import { isFrenchLanguageSelected } from "./sessionHelpers";
import {
  forkRecord,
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
  const bases = useRef(new Map<string, Record<string, unknown>>());
  const changed = (id: string) => {
    const snapshot = bases.current.get(id);
    return snapshot && snapshot !== session.liveState && JSON.stringify(snapshot) !== JSON.stringify(session.liveState);
  };

  const resumed = useMemo(() => resumePending(activeRecord, session.code, session.liveState), [activeRecord, session.code, session.liveState]);
  const rawProposal = activeWsId ? (activeWsId in proposals ? proposals[activeWsId] : resumed) : null;
  const activeProposal = useMemo<ImpactProposal | null>(() => {
    if (!rawProposal || rawProposal.status === "applied" && changed(activeWsId)) return null;
    if (isProposalStale(rawProposal, activeRecord) || rawProposal.status !== "applied" && changed(activeWsId)) return { ...rawProposal, status: "stale" };
    return rawProposal;
  }, [activeRecord, activeWsId, rawProposal, session.liveState]);

  const evaluateIncomingForWorkspace = useCallback((workspaceId: string, source: LocalSource, excerpts: SourceExcerpt[], quiet = false) => {
    if (!workspaceId || source.ownerWorkspaceId !== workspaceId) return false;
    const owner = session.currentWorkspace(workspaceId);
    if (!owner?.code || owner.status === "locked" || owner.run || session.registry.get(workspaceId)?.phase === "streaming") return false;
    const frUi = isFrenchLanguageSelected();
    if (source.availability === "error") { session.notify(source.errorMessage || (frUi ? "Fichier illisible" : "Unreadable file")); return false; }
    const baseRec = recordsRef.current[workspaceId];
    if (!baseRec) {
      if (!quiet) session.notify(frUi ? "Sources en cours de lecture. Réessaie dans un instant." : "Sources are loading. Try again in a moment.");
      return false;
    }
    const merged = mergeSourcesIntoRecord(baseRec, [source], excerpts);
    const dispatch = analyzeSourcesForWorkspace({
      workspaceId: workspaceId,
      requestId: `req-${Date.now().toString(36)}`,
      sources: merged.sources,
      excerpts: merged.excerpts,
      currentCode: owner.code,
      currentState: owner.state,
      contextRecord: merged,
      incomingSourceId: source.id,
    });
    if (dispatch.mode === "attention") { session.notify(dispatch.actionLabel); return false; }
    if (dispatch.mode === "impact") {
      if (dispatch.proposal.status === "applied") {
        session.notify(frUi ? "Déjà pris en compte." : "Already included.");
        return true;
      }
      merged.pending = pendingQuote(dispatch.proposal, owner.code, owner.state);
      saveRecord(merged);
      bases.current.set(workspaceId, owner.state);
      const initial: ImpactProposal = ["ambiguous", "contradiction", "ledger", "utility"].includes(dispatch.proposal.kind)
        ? dispatch.proposal : { ...dispatch.proposal, status: "ready" };
      initialProposalsRef.current[workspaceId] = initial;
      setProposals((prev) => ({ ...prev, [workspaceId]: initial }));
      setAppliedProposals((prev) => ({ ...prev, [workspaceId]: null }));
      return true;
    }
    if (!quiet) {
      if (owner.code.includes("QuoteDecision(")) session.notify(frUi ? "Précisez une offre et son nouveau prix ou délai." : "Name one offer and its new price or arrival time.");
      else session.notify(frUi ? "Modification incertaine. Précisez la valeur à changer." : "Which value should change? Include the new value and unit.");
    }
    return false;
  }, [recordsRef, saveRecord, session]);

  const evaluateIncomingForActive = useCallback((source: LocalSource, excerpts: SourceExcerpt[], quiet = false) =>
    evaluateIncomingForWorkspace(activeWsId, source, excerpts, quiet), [activeWsId, evaluateIncomingForWorkspace]);

  const previewImpact = useCallback(() => {
    if (!activeWsId || activeProposal?.status !== "ready") return;
    if (!bases.current.has(activeWsId)) bases.current.set(activeWsId, session.liveState);
    setProposals((prev) => ({ ...prev, [activeWsId]: { ...activeProposal, status: "preview" } }));
  }, [activeProposal, activeWsId, session]);

  const toggleParallel = useCallback((enabled: boolean) => {
    if (!activeWsId || activeProposal?.kind !== "plan" || activeProposal.status !== "preview") return;
    const updated = recomputePlanProposalWithParallel(activeProposal, session.code, session.liveState, enabled);
    setProposals((prev) => ({ ...prev, [activeWsId]: { ...updated, status: "preview" } }));
  }, [activeProposal, activeWsId, session.code, session.liveState]);

  const setParallelOverlap = useCallback((overlapDays: number) => {
    if (!activeWsId || activeProposal?.kind !== "plan" || activeProposal.status !== "preview") return;
    const days = Math.max(0, Math.round(overlapDays));
    const updated = recomputePlanProposalWithParallel(activeProposal, session.code, session.liveState, days > 0, days);
    setProposals((prev) => ({ ...prev, [activeWsId]: { ...updated, status: "preview" } }));
  }, [activeProposal, activeWsId, session.code, session.liveState]);

  const applyImpact = useCallback(() => {
    if (!activeWsId || !activeProposal || applyingRef.current) return;
    const frUi = isFrenchLanguageSelected();
    if (activeProposal.status !== "preview" || changed(activeWsId) || isProposalStale(activeProposal, recordsRef.current[activeWsId])) {
      session.notify(frUi ? "L’espace a changé. Recalculez l’aperçu." : "Workspace changed. Refresh the preview.");
      return;
    }
    const ws = session.workspaces.find((w) => w.id === activeWsId);
    if (ws?.status === "locked") {
      session.notify(frUi ? "Espace verrouillé — déverrouillez-le ou choisissez Garder en Plan B." : "Workspace locked — unlock it or choose Save as Plan B.");
      return;
    }
    const baseRec = recordsRef.current[activeWsId] ?? emptyContextRecord(activeWsId);
    if (activeProposal.kind !== "utility" && baseRec.appliedFingerprints.includes(activeProposal.sourceFingerprint)) {
      session.notify(frUi ? "Cette mise à jour est déjà appliquée." : "This update has already been applied.");
      return;
    }
    applyingRef.current = true;
    try {
      const committed = session.commitLocalPatch({
        code: activeProposal.nextCode,
        stateChanges: activeProposal.stateChanges,
        prevContextRevision: baseRec.revision,
        label: frUi ? "Mise à jour appliquée" : "Update applied",
        suppressToast: true,
      });
      if (!committed) return;
      const addedProv = Object.fromEntries(activeProposal.addedProvenance.map((p) => [p.refId, p]));
      const nextRec = mergeSourcesIntoRecord(baseRec, [], [], {
        provenance: addedProv,
        bumpRevision: true,
        appliedFingerprint: activeProposal.kind === "utility" ? undefined : activeProposal.sourceFingerprint,
      });
      if (activeProposal.quoteSignature && !nextRec.appliedFingerprints.includes(activeProposal.quoteSignature)) {
        nextRec.appliedFingerprints.push(activeProposal.quoteSignature);
      }
      saveRecord(nextRec);
      bases.current.set(activeWsId, session.liveState);
      const appliedProp: ImpactProposal = { ...activeProposal, status: "applied" };
      setProposals((prev) => ({ ...prev, [activeWsId]: appliedProp }));
      setAppliedProposals((prev) => ({ ...prev, [activeWsId]: appliedProp }));
    } finally {
      // The commit is synchronous; its revision already blocks duplicate applications.
      applyingRef.current = false;
    }
  }, [activeProposal, activeWsId, recordsRef, saveRecord, session]);

  const revertImpact = useCallback(() => {
    if (!activeWsId || !activeProposal) return;
    const dismiss = activeProposal.kind === "ledger" || activeProposal.kind === "utility" || activeProposal.status === "ready" || activeProposal.status === "applied";
    if (dismiss && activeRecord?.pending) saveRecord({ ...activeRecord, pending: undefined });
    setProposals((prev) => ({ ...prev, [activeWsId]: dismiss ? null : { ...activeProposal, status: "ready" } }));
  }, [activeProposal, activeWsId, activeRecord, saveRecord]);

  const keepAsPlanB = useCallback(() => {
    if (!activeWsId || activeProposal?.status !== "preview" || changed(activeWsId) || isProposalStale(activeProposal, recordsRef.current[activeWsId])) return;
    const forkId = session.forkWithChanges({
      code: activeProposal.nextCode,
      stateChanges: activeProposal.stateChanges,
      localOnly: true,
    });
    if (!forkId) return;
    const baseRec = recordsRef.current[activeWsId] ?? emptyContextRecord(activeWsId);
    const addedProv = Object.fromEntries(activeProposal.addedProvenance.map((p) => [p.refId, p]));
    saveRecord({
      ...forkRecord(baseRec, forkId),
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
    if (src && exc?.selected) evaluateIncomingForActive(src, [exc]);
    else if (src && exc) {
      session.notify(isFrenchLanguageSelected() ? "Resélectionnez le passage pour recalculer l’aperçu." : "Select the passage again to refresh the preview.");
    }
    else {
      setProposals(prev => ({ ...prev, [activeWsId]: null }));
      saveRecord({ ...activeRecord, pending: undefined });
      session.notify(isFrenchLanguageSelected() ? "Recollez le message pour actualiser ces chiffres." : "Paste the message again to refresh these figures.");
    }
  }, [activeProposal, activeRecord, activeWsId, evaluateIncomingForActive, saveRecord, session]);

  const resolveAmbiguity = useCallback((patch: { taskId?: string; daysDelta?: number; endDateIso?: string }) => {
    if (!activeWsId || !activeProposal || !activeRecord || isProposalStale(activeProposal, recordsRef.current[activeWsId])) return;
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
  }, [activeProposal, activeRecord, activeWsId, recordsRef, session.code, session.liveState]);

  const restoreOnUndo = useCallback((wsId: string, revision?: number) => {
    const last = appliedProposals[wsId];
    if (!last || revision !== last.baseRevision) return;
    bases.current.set(wsId, session.liveState);
    const original = initialProposalsRef.current[wsId] ?? last;
    const ready = last.kind === "utility" || last.kind === "ledger" ? null : { ...original, status: "ready" as const };
    setProposals((prev) => ({ ...prev, [wsId]: ready }));
    setAppliedProposals((prev) => ({ ...prev, [wsId]: null }));
  }, [appliedProposals, session]);

  const clearForWorkspace = useCallback((wsId: string) => {
    bases.current.delete(wsId);
    delete initialProposalsRef.current[wsId];
    setProposals((prev) => { const next = { ...prev }; delete next[wsId]; return next; });
    setAppliedProposals((prev) => { const next = { ...prev }; delete next[wsId]; return next; });
  }, []);

  return {
    activeProposal,
    appliedProposals,
    evaluateIncomingForActive,
    evaluateIncomingForWorkspace,
    previewImpact,
    toggleParallel,
    setParallelOverlap,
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
