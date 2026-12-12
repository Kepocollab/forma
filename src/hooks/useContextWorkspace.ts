import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeSourcesForWorkspace, buildApprovedRemotePayload, buildRemoteConsentRequest, checkExportSafety } from "@/context/impact";
import {
  SAMPLE_LAUNCH_BRIEF, SAMPLE_LAUNCH_MESSAGE, createPastedImageSource, createPastedTextSource,
  createWorkspaceMentionSource, deleteWorkspaceContext, forgetSourceInRecord, hasWorkspaceRevisionChanged,
  importLocalFile, loadWorkspaceContext, saveWorkspaceContext,
} from "@/context/sources";
import type { ContextLang, LocalSource, NormalizedRect, ProvenanceEntry, RemoteConsentRequest, RetentionMode, SourceExcerpt, WorkspaceContextRecord } from "@/context/types";
import type { HostImpactBridge } from "@/openui/hostContext";
import type { useFormaSession } from "@/hooks/useFormaSession";
import {
  applyCsvColsChange, applyPdfPagesChange, cloneRecord, detectContextLang, editExcerptTextInList,
  emptyContextRecord, extractMentionFields, mergeSourcesIntoRecord, setRetentionInSources,
  toMentionItems, toggleExcerptInList, updateImageRegionInLists,
} from "./contextWorkspaceHelpers";
import { useContextImpact } from "./useContextImpact";

type Session = ReturnType<typeof useFormaSession>;

export function useContextWorkspace(session: Session) {
  const [draftSources, setDraftSources] = useState<LocalSource[]>([]);
  const [draftExcerpts, setDraftExcerpts] = useState<SourceExcerpt[]>([]);
  const [records, setRecords] = useState<Record<string, WorkspaceContextRecord>>({});
  const [drawerState, setDrawerState] = useState<{ sourceId: string; excerptId?: string; mode: "draft" | "workspace"; triggerEl?: HTMLElement | null } | null>(null);
  const [hoverState, setHoverState] = useState<{ sourceId: string; rect: DOMRect; mode: "draft" | "workspace" } | null>(null);
  const [provenanceView, setProvenanceView] = useState<{ entry: ProvenanceEntry; rect: DOMRect | null } | null>(null);
  const [consentReq, setConsentReq] = useState<{ request: RemoteConsentRequest; prompt: string; refine: boolean } | null>(null);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [pastedPlainText, setPastedPlainText] = useState<string | null>(null);

  const recordsRef = useRef(records);
  recordsRef.current = records;
  const revSnapshotsRef = useRef<Map<string, Map<number, WorkspaceContextRecord>>>(new Map());
  const activeWsId = session.showHome ? "" : session.activeWorkspaceId;
  const activeRecord = activeWsId ? records[activeWsId] : undefined;

  useEffect(() => {
    if (!activeWsId || recordsRef.current[activeWsId]) return;
    let cancelled = false;
    void loadWorkspaceContext(activeWsId).then((loaded) => {
      if (!cancelled && loaded) setRecords((prev) => (prev[activeWsId] ? prev : { ...prev, [activeWsId]: loaded }));
    });
    return () => { cancelled = true; };
  }, [activeWsId]);

  const saveRecord = useCallback((record: WorkspaceContextRecord) => {
    setRecords((prev) => ({ ...prev, [record.workspaceId]: record }));
    let map = revSnapshotsRef.current.get(record.workspaceId);
    if (!map) { map = new Map(); revSnapshotsRef.current.set(record.workspaceId, map); }
    map.set(record.revision, cloneRecord(record));
    void saveWorkspaceContext(record).catch(() => session.notify("Stockage local plein — conservation en mémoire uniquement."));
  }, [session]);

  const impact = useContextImpact({ session, activeWsId, activeRecord, recordsRef, saveRecord });

  useEffect(() => {
    session.registerContextHooks({
      onHistory: (wsId, targetRev) => {
        if (targetRev !== undefined) {
          const snap = revSnapshotsRef.current.get(wsId)?.get(targetRev);
          if (snap) {
            const restored = cloneRecord(snap);
            setRecords((prev) => ({ ...prev, [wsId]: restored }));
            void saveWorkspaceContext(restored).catch(() => undefined);
          }
        }
        impact.restoreOnUndo(wsId);
      },
      guardExport: (wsId, _kind, content) => {
        const rec = recordsRef.current[wsId];
        if (!rec) return { allowed: true };
        const check = checkExportSafety({ content, record: rec, includeDerivedNotice: rec.hasPrivateSources });
        return { allowed: check.allowed, notice: check.allowed ? check.derivedValuesNotice : check.blockedReason };
      },
      onRemove: (wsId) => {
        revSnapshotsRef.current.delete(wsId);
        setRecords((prev) => { const next = { ...prev }; delete next[wsId]; return next; });
        impact.clearForWorkspace(wsId);
        void deleteWorkspaceContext(wsId).catch(() => undefined);
      },
    });
  }, [impact, session]);

  const addImported = useCallback((source: LocalSource, excerpts: SourceExcerpt[]) => {
    if (!session.showHome && activeWsId && session.code.length > 0) {
      impact.evaluateIncomingForActive(source, excerpts);
      return;
    }
    setDraftSources((prev) => [...prev, source]);
    setDraftExcerpts((prev) => [...prev, ...excerpts]);
  }, [activeWsId, impact, session.code.length, session.showHome]);

  const onAddFiles = useCallback((files: FileList) => {
    const owner = activeWsId || "draft";
    void (async () => { for (const file of Array.from(files)) { const res = await importLocalFile(file, owner); addImported(res.source, res.excerpts); } })();
  }, [activeWsId, addImported]);
  const onPasteTextAsSource = useCallback((text: string, meta?: { title?: string; author?: string }) => {
    const res = createPastedTextSource({ ownerWorkspaceId: activeWsId || "draft", title: meta?.title, rawText: meta?.author ? `${meta.author}\n${text}` : text });
    addImported(res.source, res.excerpts); setPastedPlainText(null);
  }, [activeWsId, addImported]);
  const onPasteImageBytes = useCallback((bytes: Uint8Array, mimeType?: string, title?: string) => {
    const res = createPastedImageSource({ ownerWorkspaceId: activeWsId || "draft", bytes, mimeType, title }); addImported(res.source, res.excerpts);
  }, [activeWsId, addImported]);
  const onTrySampleBrief = useCallback(() => {
    const res = createPastedTextSource({ ownerWorkspaceId: "draft", title: "Brief lancement (exemple)", rawText: SAMPLE_LAUNCH_BRIEF });
    setDraftSources([res.source]); setDraftExcerpts(res.excerpts);
  }, []);
  const onAttachSampleFollowUp = useCallback(() => {
    const res = createPastedTextSource({ ownerWorkspaceId: activeWsId || "draft", title: "Message QA (exemple)", rawText: SAMPLE_LAUNCH_MESSAGE });
    addImported(res.source, res.excerpts);
  }, [activeWsId, addImported]);

  const onSelectMention = useCallback((wsId: string) => {
    setMentionOpen(false);
    const target = session.workspaces.find((w) => w.id === wsId);
    if (!target) return;
    const res = createWorkspaceMentionSource({
      ownerWorkspaceId: activeWsId || "draft",
      targetWorkspace: target,
      targetRevision: recordsRef.current[wsId]?.revision ?? target.patchCount,
      selectedFields: extractMentionFields(target),
    });
    addImported(res.source, res.excerpts);
  }, [activeWsId, addImported, session.workspaces]);

  const executeLocalCreation = useCallback((promptText: string, sources: LocalSource[], excerpts: SourceExcerpt[]) => {
    const dispatch = analyzeSourcesForWorkspace({ workspaceId: "draft", requestId: `req-${Date.now().toString(36)}`, prompt: promptText, sources, excerpts });
    if (dispatch.mode !== "create") return false;
    const wsId = session.openLocalSurface({
      scenarioId: dispatch.domain === "brief" ? "project-plan" : dispatch.domain,
      title: dispatch.surface.title,
      code: dispatch.surface.code,
      state: "initialState" in dispatch.surface ? dispatch.surface.initialState : {},
      localOnly: true,
    });
    const provMap = Object.fromEntries(dispatch.surface.provenance.map((p) => [p.refId, p]));
    const rec = mergeSourcesIntoRecord(emptyContextRecord(wsId), sources, excerpts, {
      facts: dispatch.surface.facts,
      provenance: provMap,
      briefQuote: dispatch.domain === "brief" ? dispatch.surface.briefQuote : undefined,
      briefSourceId: sources[0]?.id,
      targetDate: dispatch.domain === "brief" ? dispatch.surface.targetDate : undefined,
    });
    saveRecord(rec);
    setDraftSources([]); setDraftExcerpts([]); setPastedPlainText(null);
    return true;
  }, [saveRecord, session]);

  const submitPromptWithSources = useCallback((prompt: string, isRefine: boolean) => {
    const clean = prompt.trim();
    if (!isRefine && draftSources.length > 0) {
      if (executeLocalCreation(clean, draftSources, draftExcerpts)) return;
      if (session.mode === "live") {
        const req = buildRemoteConsentRequest({ workspaceId: "draft", destination: session.liveStatus.provider === "openai-compatible" ? "Fournisseur configuré" : "OpenUI Gateway", actionLabel: "Créer l’interface", prompt: clean, sources: draftSources, excerpts: draftExcerpts });
        setConsentReq({ request: req, prompt: clean, refine: false });
        return;
      }
      setDraftSources([]); setDraftExcerpts([]);
      void session.runSurface({ prompt: clean || draftSources[0]?.title || "Plan de projet", pushHistory: false });
      return;
    }
    if (isRefine && session.code.length > 0) {
      if (session.mode === "live" && activeRecord?.hasPrivateSources) {
        const req = buildRemoteConsentRequest({ workspaceId: activeWsId, destination: session.liveStatus.provider === "openai-compatible" ? "Fournisseur configuré" : "OpenUI Gateway", actionLabel: "Modifier cet espace", prompt: clean, sources: activeRecord.sources, excerpts: activeRecord.excerpts, stateSummary: session.liveState });
        setConsentReq({ request: req, prompt: clean, refine: true });
        return;
      }
      void session.refineSurface(clean);
      return;
    }
    if (clean) void session.runSurface({ prompt: clean, pushHistory: false });
  }, [activeRecord, activeWsId, draftExcerpts, draftSources, executeLocalCreation, session]);

  const hostContext = useMemo<HostImpactBridge>(() => ({
    proposal: impact.activeProposal,
    briefQuote: activeRecord?.briefQuote,
    briefSourceId: activeRecord?.briefSourceId,
    targetDate: activeRecord?.targetDate,
    sourcesCount: activeRecord?.sources.length ?? 0,
    previewImpact: impact.previewImpact,
    toggleParallel: impact.toggleParallel,
    applyImpact: impact.applyImpact,
    revertImpact: impact.revertImpact,
    keepAsPlanB: impact.keepAsPlanB,
    undoAppliedImpact: impact.undoAppliedImpact,
    recalculateImpact: impact.recalculateImpact,
    resolveAmbiguity: impact.resolveAmbiguity,
    canUndoApplied: Boolean(activeWsId && impact.appliedProposals[activeWsId]),
    lastAppliedProposal: activeWsId ? (impact.appliedProposals[activeWsId] ?? null) : null,
    openSource: (sourceId, excerptId) => {
      const targetId = sourceId ?? activeRecord?.sources[0]?.id;
      if (targetId) setDrawerState({ sourceId: targetId, excerptId, mode: "workspace" });
    },
    inspectProvenance: (refId, anchorEl) => {
      const entry = activeRecord?.provenance[refId];
      if (entry) setProvenanceView({ entry, rect: anchorEl?.getBoundingClientRect() ?? null });
    },
    provenanceByRef: activeRecord?.provenance ?? {},
  }), [activeRecord, activeWsId, impact]);

  const suggestedAction = useMemo(() => {
    if (draftSources.length === 0) return null;
    const d = analyzeSourcesForWorkspace({ workspaceId: "draft", requestId: "preview", sources: draftSources, excerpts: draftExcerpts });
    return d.mode === "create" ? d.actionLabel : null;
  }, [draftExcerpts, draftSources]);

  const lang: ContextLang = detectContextLang(`${draftExcerpts.map((e) => e.text).join(" ")} ${activeRecord?.briefQuote ?? ""} ${session.title}`);
  const drawerSources = drawerState?.mode === "draft" ? draftSources : (activeRecord?.sources ?? []);
  const drawerExcerpts = drawerState?.mode === "draft" ? draftExcerpts : (activeRecord?.excerpts ?? []);
  const drawerSource = drawerState ? (drawerSources.find((s) => s.id === drawerState.sourceId) ?? null) : null;
  const drawerWorkspaceHasUpdates = useMemo(() => {
    if (!drawerSource || drawerSource.kind !== "workspace" || !drawerSource.referencedWorkspaceId) return false;
    const target = session.workspaces.find((w) => w.id === drawerSource.referencedWorkspaceId);
    const targetRec = records[drawerSource.referencedWorkspaceId];
    return hasWorkspaceRevisionChanged(drawerSource, target, targetRec?.revision);
  }, [drawerSource, records, session.workspaces]);

  const mutateDrawer = useCallback((fn: (s: LocalSource[], e: SourceExcerpt[]) => { sources: LocalSource[]; excerpts: SourceExcerpt[] }) => {
    if (!drawerState) return;
    if (drawerState.mode === "draft") {
      const next = fn(draftSources, draftExcerpts);
      setDraftSources(next.sources); setDraftExcerpts(next.excerpts);
    } else if (activeRecord) {
      const next = fn(activeRecord.sources, activeRecord.excerpts);
      saveRecord({ ...activeRecord, sources: next.sources, excerpts: next.excerpts, updatedAt: Date.now() });
    }
  }, [activeRecord, draftExcerpts, draftSources, drawerState, saveRecord]);

  const hoverSources = hoverState?.mode === "draft" ? draftSources : (activeRecord?.sources ?? []);
  const hoverExcerpts = hoverState?.mode === "draft" ? draftExcerpts : (activeRecord?.excerpts ?? []);
  const hoverSource = hoverState ? (hoverSources.find((s) => s.id === hoverState.sourceId) ?? null) : null;

  return {
    lang, draftSources, draftExcerpts, activeRecord, activeProposal: impact.activeProposal, hostContext,
    suggestedAction, mentionWorkspaces: toMentionItems(session.workspaces, activeWsId),
    pasteModalOpen, setPasteModalOpen, mentionOpen, setMentionOpen, pastedPlainText, setPastedPlainText,
    hoverState, setHoverState, hoverSource, hoverExcerpts, drawerState, setDrawerState,
    drawerSource, drawerExcerpts, drawerWorkspaceHasUpdates, provenanceView, setProvenanceView,
    consentReq, setConsentReq, onAddFiles, onPasteTextAsSource, onPasteImageBytes, onTrySampleBrief,
    onAttachSampleFollowUp, onSelectMention, submitPromptWithSources, executeLocalCreation,
    removeDraftSource: (id: string) => {
      setDraftSources((prev) => prev.filter((s) => s.id !== id));
      setDraftExcerpts((prev) => prev.filter((e) => e.sourceId !== id));
      if (drawerState?.sourceId === id) setDrawerState(null);
    },
    forgetWorkspaceSource: (id: string) => {
      if (!activeRecord) return;
      saveRecord(forgetSourceInRecord(activeRecord, id));
      setDrawerState(null);
      session.notify("Source oubliée — valeurs validées conservées.");
    },
    reattachSourceFile: (sourceId: string, file?: File) => {
      if (!activeRecord || !file) return;
      void importLocalFile(file, activeRecord.workspaceId).then((res) => {
        const replaced = activeRecord.sources.map((s) => s.id === sourceId ? { ...res.source, id: sourceId, version: s.version + 1 } : s);
        const kept = activeRecord.excerpts.filter((e) => e.sourceId !== sourceId);
        saveRecord({ ...activeRecord, sources: replaced, excerpts: [...kept, ...res.excerpts.map((e) => ({ ...e, sourceId }))], updatedAt: Date.now() });
        session.notify("Source rattachée.");
      });
    },
    onToggleExcerpt: (id: string, selected: boolean) => mutateDrawer((s, e) => ({ sources: s, excerpts: toggleExcerptInList(e, id, selected) })),
    onEditExcerptText: (id: string, text: string) => mutateDrawer((s, e) => ({ sources: s, excerpts: editExcerptTextInList(e, id, text) })),
    onChangeIncludedPages: (sourceId: string, pages: number[]) => mutateDrawer((s, e) => ({ sources: s, excerpts: applyPdfPagesChange(e, sourceId, pages) })),
    onChangeIncludedColumns: (sourceId: string, cols: number[]) => mutateDrawer((s, e) => ({ sources: s, excerpts: applyCsvColsChange(s, e, sourceId, cols) })),
    onUpdateImageRegion: (sourceId: string, rect: NormalizedRect, text: string) => mutateDrawer((s, e) => updateImageRegionInLists(s, e, sourceId, rect, text)),
    onToggleRetention: (sourceId: string, retention: RetentionMode) => mutateDrawer((s, e) => ({ sources: setRetentionInSources(s, sourceId, retention), excerpts: e })),
    approveRemoteConsent: (selectedIds: string[]) => {
      if (!consentReq) return;
      const set = new Set(selectedIds);
      const filtered: RemoteConsentRequest = { ...consentReq.request, items: consentReq.request.items.map((i) => ({ ...i, included: set.has(i.id) })) };
      const payload = buildApprovedRemotePayload(filtered, consentReq.prompt);
      const isRefine = consentReq.refine; setConsentReq(null);
      if (isRefine) void session.refineSurface(payload);
      else { setDraftSources([]); setDraftExcerpts([]); void session.runSurface({ prompt: payload, pushHistory: false }); }
    },
    refuseRemoteConsent: () => {
      if (!consentReq) return;
      const { prompt, refine } = consentReq; setConsentReq(null); session.setMode("instant");
      if (refine) void session.refineSurface(prompt);
      else { setDraftSources([]); setDraftExcerpts([]); void session.runSurface({ prompt: prompt || "Plan de projet", pushHistory: false }); }
    },
  };
}
