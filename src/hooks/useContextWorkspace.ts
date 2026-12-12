import { deleteInstrumentImage } from "@/openui/components/instruments/imageVault";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeSourcesForWorkspace, checkExportSafety } from "@/context/impact";
import {
  SAMPLE_LAUNCH_BRIEF, SAMPLE_LAUNCH_MESSAGE, createPastedImageSource, createPastedTextSource,
  createWorkspaceMentionSource, deleteWorkspaceContext, forgetSourceInRecord, hasWorkspaceRevisionChanged,
  importLocalFile, loadWorkspaceContext, saveWorkspaceContext,
} from "@/context/sources";
import type { ContextLang, LocalSource, NormalizedRect, ProvenanceEntry, RetentionMode, SourceExcerpt, WorkspaceContextRecord } from "@/context/types";
import type { HostImpactBridge } from "@/openui/hostContext";
import type { useFormaSession } from "@/hooks/useFormaSession";
import {
  applyCsvColsChange, applyPdfPagesChange, cloneRecord, detectContextLang, editExcerptTextInList,
  emptyContextRecord, forkRecord, extractMentionFields, mergeSourcesIntoRecord, setRetentionInSources,
  toMentionItems, toggleExcerptInList, updateImageRegionInLists,
} from "./contextWorkspaceHelpers";
import { ledgerRowLabel } from "@/ledger/columns";
import { editOffer } from "@/context/impact/appendOffer";
import { rankingEntries } from "@/context/impact/quoteProvenance";
import { readQuotes } from "@/context/impact/quoteModel";
import { useSourceCommands } from "./useSourceCommands";
import { useContextImpact } from "./useContextImpact";

type Session = ReturnType<typeof useFormaSession>;

export function useContextWorkspace(session: Session) {
  const [language, setLanguage] = useState<ContextLang | null>(() => {
    try {
      const value = localStorage.getItem("forma-language");
      return value === "fr" || value === "en" ? value : null;
    } catch { return null; }
  });
  const [draftSources, setDraftSources] = useState<LocalSource[]>([]);
  const [draftExcerpts, setDraftExcerpts] = useState<SourceExcerpt[]>([]);
  const [records, setRecords] = useState<Record<string, WorkspaceContextRecord>>({});
  const [drawerState, setDrawerState] = useState<{ sourceId: string; excerptId?: string; mode: "draft" | "workspace"; triggerEl?: HTMLElement | null } | null>(null);
  const [hoverState, setHoverState] = useState<{ sourceId: string; rect: DOMRect; mode: "draft" | "workspace" } | null>(null);
  const [provenanceView, setProvenanceView] = useState<{ entry: ProvenanceEntry; rect: DOMRect | null } | null>(null);
  const ledgerInput = useRef<HTMLInputElement>(null);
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
      if (cancelled || !loaded || recordsRef.current[activeWsId]) return;
      revSnapshotsRef.current.set(activeWsId, new Map([[loaded.revision, cloneRecord(loaded)]]));
      setRecords((prev) => (prev[activeWsId] ? prev : { ...prev, [activeWsId]: loaded }));
    });
    return () => { cancelled = true; };
  }, [activeWsId]);

  const saveRecord = useCallback((record: WorkspaceContextRecord) => {
    recordsRef.current = { ...recordsRef.current, [record.workspaceId]: record };
    setRecords((prev) => ({ ...prev, [record.workspaceId]: record }));
    let map = revSnapshotsRef.current.get(record.workspaceId);
    if (!map) { map = new Map(); revSnapshotsRef.current.set(record.workspaceId, map); }
    map.set(record.revision, cloneRecord(record));
    void saveWorkspaceContext(record).catch(() => session.notify("Stockage local plein — conservation en mémoire uniquement."));
  }, [session]);

  const impact = useContextImpact({ session, activeWsId, activeRecord, recordsRef, saveRecord });

  useEffect(() => {
    session.registerContextHooks({
      reapprove: commands.reapprove,
      getRevision: (id) => recordsRef.current[id]?.revision,
      onFork: (id, dest) => {
        const base = recordsRef.current[id];
        if (base) saveRecord(forkRecord(base, dest));
        else void loadWorkspaceContext(id).then(record => {
          if (record && !recordsRef.current[dest] && recordsRef.current[id] === base) saveRecord(forkRecord(record, dest));
        });
      },
      onHistory: (wsId, targetRev) => {
        if (targetRev !== undefined) {
          const snap = revSnapshotsRef.current.get(wsId)?.get(targetRev);
          if (snap) {
            const restored = cloneRecord(snap);
            recordsRef.current = { ...recordsRef.current, [wsId]: restored };
            setRecords((prev) => ({ ...prev, [wsId]: restored }));
            void saveWorkspaceContext(restored).catch(() => undefined);
          }
        }
        impact.restoreOnUndo(wsId, targetRev);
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
        void deleteWorkspaceContext(wsId).catch(() => undefined); void deleteInstrumentImage(wsId).catch(() => undefined);
      },
    });
  }, [impact, session]);

  const commands = useSourceCommands({ session, impact, activeWsId, activeRecord, draftExcerpts, draftSources, saveRecord,
    clearDraft: () => { setDraftSources([]); setDraftExcerpts([]); setPastedPlainText(null); },
  });
  const addImported = useCallback((source: LocalSource, excerpts: SourceExcerpt[]) => {
    commands.clearIssue();
    if (!session.showHome && activeWsId && session.code.length > 0) {
      impact.evaluateIncomingForActive(source, excerpts);
      return;
    }
    setDraftSources((prev) => [...prev, source]);
    setDraftExcerpts((prev) => [...prev, ...excerpts]);
  }, [activeWsId, commands, impact, session.code, session.showHome]);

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

  function correctQuote(values: Record<string, number>, name?: string) {
    const base = recordsRef.current[activeWsId] ?? emptyContextRecord(activeWsId);
    const result = editOffer(session.code, session.liveState, values, base.provenance, name);
    if (!result) return false;
    const label = name ? result.fr ? "Offre ajoutée" : "Offer added" : result.fr ? "Offre corrigée" : "Offer edited";
    if (!session.commitLocalPatch({ code: result.code, stateChanges: result.stateChanges, prevContextRevision: base.revision, label })) return false;
    saveRecord(mergeSourcesIntoRecord(base, [], [], {
      bumpRevision: true, provenance: Object.fromEntries(result.entries.map((p) => [p.refId, p])),
    }));
    return true;
  }
  const getProvenance = (refId: string): ProvenanceEntry | undefined => {
    const preview = impact.activeProposal?.status === "preview" ? impact.activeProposal : null;
    const model = /^quotes:(?:winner|best|gap)$/.test(refId) ? readQuotes(preview?.nextCode ?? session.code, { ...session.liveState, ...preview?.stateChanges }) : null;
    const entry = (model && rankingEntries(model).find((p) => p.refId === refId)) ??
      preview?.addedProvenance.find((p) => p.refId === refId) ?? activeRecord?.provenance[refId];
    if (!entry?.sourceId) return entry;
    const source = activeRecord?.sources.find((s) => s.id === entry.sourceId);
    return { ...entry, sourceTitle: source?.title, unavailable: source?.availability !== "ready" };
  };
  const hostContext = useMemo<HostImpactBridge>(() => ({
    correctQuote, onAddUpdate: () => setPasteModalOpen(true),
    onAddLedger: () => ledgerInput.current?.click(),
    ledgerLabel: (id, row) => {
      const src = activeRecord?.sources.find((s) => s.id === id);
      return src && activeRecord ? ledgerRowLabel(src, activeRecord.excerpts, row) : undefined;
    },
    proposal: impact.activeProposal,
    briefQuote: activeRecord?.briefQuote,
    briefSourceId: activeRecord?.briefSourceId,
    targetDate: activeRecord?.targetDate,
    sourcesCount: activeRecord?.sources.length ?? 0,
    previewImpact: impact.previewImpact,
    toggleParallel: impact.toggleParallel,
    setParallelOverlap: impact.setParallelOverlap,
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
      const entry = getProvenance(refId);
      if (entry) setProvenanceView({ entry, rect: anchorEl?.getBoundingClientRect() ?? null });
    },
    provenanceByRef: { ...activeRecord?.provenance, ...Object.fromEntries((impact.activeProposal?.status === "preview" ? impact.activeProposal.addedProvenance : []).map((p) => [p.refId, p])) },
  }), [activeRecord, activeWsId, impact]);

  const suggestedAction = useMemo(() => {
    if (draftSources.length === 0) return null;
    const d = analyzeSourcesForWorkspace({ workspaceId: "draft", requestId: "preview", sources: draftSources, excerpts: draftExcerpts });
    return d.mode === "create" ? d.actionLabel : null;
  }, [draftExcerpts, draftSources]);

  const content = draftExcerpts.map((e) => e.text).join(" ");
  const draftLang = !content && typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("fr")
    ? "fr" : detectContextLang(content);
  const known = useMemo(() => {
    const places = session.code.match(/(?:PlaceBoard\(\[.*\], "(fr|en)", \$[\w]+\)|DayMeasure\(.*?, "(fr|en)"\))/);
    if (places?.[1] || places?.[2]) return places[1] ?? places[2];
    const tag = session.code.match(/MonthlyLedger\("(fr|en)"|EvidenceGrid\(.*?, "(fr|en)", \$evidence\)|\$dayLang = "(fr|en)"/);
    return tag?.[1] ?? tag?.[2] ?? tag?.[3] ?? session.code.match(/ProjectPlan\([^\n]+?, "(fr|en)", \d+, \$order/)?.[1] ?? readQuotes(session.code)?.book.lang;
  }, [session.code]);
  const inferred: ContextLang = session.showHome ? draftLang : known === "fr" || known === "en" ? known
    : !activeRecord?.briefQuote && (!session.title || session.title === "Forma") ? draftLang
    : detectContextLang(`${activeRecord?.briefQuote ?? session.activePrompt ?? ""} ${session.title}`);
  const lang = language ?? inferred;
  const toggleLanguage = () => {
    const next = lang === "fr" ? "en" : "fr";
    setLanguage(next);
    try { localStorage.setItem("forma-language", next); } catch { /* Session only */ }
  };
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
      commands.clearIssue();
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
    lang, toggleLanguage, draftSources, draftExcerpts, activeRecord, activeProposal: impact.activeProposal, hostContext,
    suggestedAction, mentionWorkspaces: toMentionItems(session.workspaces, activeWsId),
    pasteModalOpen, setPasteModalOpen, mentionOpen, setMentionOpen, pastedPlainText, setPastedPlainText,
    hoverState, setHoverState, hoverSource, hoverExcerpts, drawerState, setDrawerState,
    drawerSource, drawerExcerpts, drawerWorkspaceHasUpdates, provenanceView, setProvenanceView,
    ...commands, getProvenance, ledgerInput, onAddFiles, onPasteTextAsSource, onPasteImageBytes, onTrySampleBrief,
    onAttachSampleFollowUp, onSelectMention,
    removeDraftSource: (id: string) => {
      commands.clearIssue();
      setDraftSources((prev) => prev.filter((s) => s.id !== id));
      setDraftExcerpts((prev) => prev.filter((e) => e.sourceId !== id));
      if (drawerState?.sourceId === id) setDrawerState(null);
    },
    forgetWorkspaceSource: (id: string) => {
      if (!activeRecord) return;
      revSnapshotsRef.current.delete(activeRecord.workspaceId);
      impact.clearForWorkspace(activeRecord.workspaceId);
      saveRecord(forgetSourceInRecord(activeRecord, id));
      setDrawerState(null);
      session.notify("Source oubliée — valeurs validées conservées.");
    },
    reattachSourceFile: (sourceId: string, file?: File) => {
      if (!activeRecord || !file) return;
      void importLocalFile(file, activeRecord.workspaceId).then((res) => {
        const owner = session.currentWorkspace(activeRecord.workspaceId);
        if (!owner || owner.status === "locked" || recordsRef.current[owner.id] !== activeRecord) return;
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
  };
}
