import { deleteInstrumentImage } from "@/openui/components/instruments/imageVault";
import { deleteWorkspaceMedia } from "@/openui/components/instruments/mediaVault";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeSourcesForWorkspace, checkExportSafety } from "@/context/impact";
import {
  SAMPLE_LAUNCH_BRIEF, SAMPLE_LAUNCH_MESSAGE, createPastedImageSource, createPastedTextSource,
  deleteWorkspaceContext, forgetSourceInRecord, hasWorkspaceRevisionChanged,
  loadWorkspaceContext, saveWorkspaceContext, type ImportedSourceResult,
} from "@/context/sources";
import type { ContextLang, LocalSource, NormalizedRect, ProvenanceEntry, RetentionMode, SourceExcerpt, WorkspaceContextRecord } from "@/context/types";
import type { HostImpactBridge } from "@/openui/hostContext";
import type { useFormaSession } from "@/hooks/useFormaSession";
import {
  applyCsvColsChange, applyPdfPagesChange, cloneRecord, detectContextLang, editExcerptTextInList,
  forkRecord, mergeSourcesIntoRecord, setRetentionInSources,
  toMentionItems, toggleExcerptInList, updateImageRegionInLists,
} from "./contextWorkspaceHelpers";
import { ledgerRowLabel } from "@/ledger/columns";
import { editOffer } from "@/context/impact/appendOffer";
import { quoteViewProvenance } from "@/context/impact/quoteViewProvenance";
import { readQuotes } from "@/context/impact/quoteModel";
import { changesFromWorkspace, reviewDraftValues, workspaceChoices, type DraftReview } from "./workspaceChoices";
import { useSourceCommands } from "./useSourceCommands";
import { useContextImpact } from "./useContextImpact";
import { useOwnerAttachments } from "./useOwnerAttachments";
import { useComposerScope, useScopedPane } from "./useComposerScope";
import { composerDrafts } from "@/engine/composerDrafts";
type Session = ReturnType<typeof useFormaSession>;

export function inferWorkspaceLang(input: {
  override: ContextLang | null; showHome: boolean; code: string; title: string;
  activePrompt?: string; briefQuote?: string; draftText: string; navLang?: string;
}): ContextLang {
  if (input.override) return input.override;
  const draftLang: ContextLang = !input.draftText && input.navLang?.toLowerCase().startsWith("fr") ? "fr" : detectContextLang(input.draftText);
  if (input.showHome || !input.code) return draftLang;
  const m = input.code.match(/(?:PlaceBoard\(\[.*\], "(fr|en)", \$[\w]+\)|DayMeasure\(.*?, "(fr|en)"\)|MediaBoard\(.*?, \$[\w]+, "(fr|en)"\)|MonthlyLedger\("(fr|en)"|EvidenceGrid\(.*?, "(fr|en)", \$evidence\)|\$dayLang = "(fr|en)"|ProjectPlan\([^\n]+?, "(fr|en)", \d+, \$order)/);
  const tag = m?.[1] ?? m?.[2] ?? m?.[3] ?? m?.[4] ?? m?.[5] ?? m?.[6] ?? m?.[7] ?? readQuotes(input.code)?.book.lang;
  if (tag === "fr" || tag === "en") return tag;
  return !input.briefQuote && (!input.title || input.title === "Forma") ? draftLang
    : detectContextLang(`${input.briefQuote ?? input.activePrompt ?? ""} ${input.title}`);
}

export function useContextWorkspace(session: Session) {
  const [language, setLanguage] = useState<ContextLang | null>(() => {
    try { const v = localStorage.getItem("forma-language"); return v === "fr" || v === "en" ? v : null; } catch { return null; }
  });
  const activeWsId = session.showHome ? "" : session.activeWorkspaceId;
  const owner = session.showHome ? "home" : activeWsId;
  const composer = useComposerScope(owner);
  const [draftSources, setDraftSources] = useState<LocalSource[]>([]);
  const [draftExcerpts, setDraftExcerpts] = useState<SourceExcerpt[]>([]);
  const [records, setRecords] = useState<Record<string, WorkspaceContextRecord>>({});
  const [drawerState, setDrawerState] = useScopedPane<{ sourceId: string; excerptId?: string; mode: "draft" | "workspace"; triggerEl?: HTMLElement | null } | null>(owner, null);
  const [hoverState, setHoverState] = useScopedPane<{ sourceId: string; rect: DOMRect; mode: "draft" | "workspace" } | null>(owner, null);
  const [provenanceView, setProvenanceView] = useScopedPane<{ entry: ProvenanceEntry; rect: DOMRect | null } | null>(owner, null);
  const ledgerInput = useRef<HTMLInputElement>(null);
  const { isCurrent, setPasteModalOpen, setMentionOpen, pastedOffer } = composer;
  const recordsRef = useRef(records);
  const revSnapshotsRef = useRef<Map<string, Map<number, WorkspaceContextRecord>>>(new Map());
  const activeRecord = activeWsId ? records[activeWsId] : undefined;
  const draftContent = draftExcerpts.map((e) => e.text).join(" ");
  const navLang = typeof navigator !== "undefined" ? navigator.language : "";
  const lang = useMemo(() => inferWorkspaceLang({
    override: language, showHome: session.showHome, code: session.code, title: session.title,
    activePrompt: session.activePrompt, briefQuote: activeRecord?.briefQuote, draftText: draftContent, navLang,
  }), [language, session.showHome, session.code, session.title, session.activePrompt, activeRecord?.briefQuote, draftContent, navLang]);
  const langRef = useRef(lang);
  langRef.current = lang;
  const rememberRecord = useCallback((record: WorkspaceContextRecord) => {
    const snapshot = cloneRecord(record);
    recordsRef.current = { ...recordsRef.current, [record.workspaceId]: record };
    setRecords((prev) => ({ ...prev, [record.workspaceId]: record }));
    let map = revSnapshotsRef.current.get(record.workspaceId);
    if (!map) { map = new Map(); revSnapshotsRef.current.set(record.workspaceId, map); }
    if (map.has(record.revision)) map.delete(record.revision);
    map.set(record.revision, snapshot);
    while (map.size > 10) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  }, []);
  const saveRecord = useCallback((record: WorkspaceContextRecord) => {
    rememberRecord(record);
    void saveWorkspaceContext(record).catch(() => session.notify(langRef.current === "fr" ? "Stockage local plein — conservation en mémoire uniquement." : "Local storage full — keeping in memory only."));
  }, [rememberRecord, session]);
  const impact = useContextImpact({ session, activeWsId, activeRecord, recordsRef, saveRecord });
  function appendHome({ source, excerpts }: ImportedSourceResult) {
    commands.clearIssue();
    setDraftSources((prev) => [...prev, source]);
    setDraftExcerpts((prev) => [...prev, ...excerpts]);
  }
  const attachments = useOwnerAttachments({
    session, activeId: activeWsId, records: recordsRef, remember: rememberRecord, save: saveRecord, appendHome,
    evaluateWorkspace: (id, { source, excerpts }) => impact.evaluateIncomingForWorkspace(id, source, excerpts),
  });
  useEffect(() => {
    session.change?.bindContext(id=>attachments.reading() ? undefined : recordsRef.current[id]);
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
            rememberRecord(restored);
            void saveWorkspaceContext(restored).catch(() => undefined);
          }
        }
        impact.restoreOnUndo(wsId, targetRev);
      },
      guardExport: (wsId, _kind, content) => {
        const rec = recordsRef.current[wsId];
        if (!rec) return { allowed: false, notice: langRef.current === "fr" ? "Sources en cours de lecture. Réessaie." : "Sources are loading. Try again." };
        const check = checkExportSafety({ content, record: rec, includeDerivedNotice: rec.hasPrivateSources });
        return { allowed: check.allowed, notice: check.allowed ? check.derivedValuesNotice : check.blockedReason };
      },
      onRemove: (wsId) => {
        attachments.retire(wsId); composerDrafts.forget(wsId); revSnapshotsRef.current.delete(wsId);
        const next = { ...recordsRef.current }; delete next[wsId]; recordsRef.current = next;
        setRecords(next); impact.clearForWorkspace(wsId);
        void deleteWorkspaceContext(wsId).catch(() => undefined); void deleteInstrumentImage(wsId).catch(() => undefined); void deleteWorkspaceMedia(wsId).catch(() => undefined);
      },
    });
  }, [impact, session]);
  const commands = useSourceCommands({ session, impact, activeWsId, activeRecord, draftExcerpts, draftSources, saveRecord,
    clearDraft: () => { setDraftSources([]); setDraftExcerpts([]); composerDrafts.setOffer("home", null); },
  });
  const addImported = useCallback((source: LocalSource, excerpts: SourceExcerpt[]) => {
    if (!isCurrent()) return false;
    commands.clearIssue();
    if (!session.showHome) return impact.evaluateIncomingForActive(source, excerpts);
    if (source.ownerWorkspaceId !== "draft") return false;
    setDraftSources((prev) => [...prev, source]); setDraftExcerpts((prev) => [...prev, ...excerpts]);
    return true;
  }, [commands, impact, session.showHome, isCurrent]);
  const onPasteTextAsSource = useCallback((text: string, meta?: { title?: string; author?: string }) => {
    if (!isCurrent()) return false;
    const res = createPastedTextSource({ ownerWorkspaceId: activeWsId || "draft", title: meta?.title, rawText: meta?.author ? `${meta.author}\n${text}` : text });
    return addImported(res.source, res.excerpts);
  }, [activeWsId, addImported, isCurrent]);
  const onPasteImageBytes = useCallback((bytes: Uint8Array, mimeType?: string, title?: string) => {
    attachments.addPrepared(createPastedImageSource({ ownerWorkspaceId: activeWsId || "draft", bytes, mimeType, title }));
  }, [activeWsId, attachments]);
  const onTrySampleBrief = useCallback(() => {
    const res = createPastedTextSource({ ownerWorkspaceId: "draft", title: lang === "fr" ? "Brief lancement (exemple)" : "Launch brief (sample)", rawText: SAMPLE_LAUNCH_BRIEF });
    setDraftSources([res.source]); setDraftExcerpts(res.excerpts);
  }, [lang]);
  const onAttachSampleFollowUp = useCallback(() => {
    const res = createPastedTextSource({ ownerWorkspaceId: activeWsId || "draft", title: lang === "fr" ? "Message QA (exemple)" : "QA message (sample)", rawText: SAMPLE_LAUNCH_MESSAGE });
    addImported(res.source, res.excerpts);
  }, [activeWsId, addImported, lang]);
  function correctQuote(values: Record<string, number>, name?: string) {
    const base = recordsRef.current[activeWsId];
    if (!base) return false;
    const result = editOffer(session.code, session.liveState, values, base.provenance, name);
    if (!result) return false;
    const label = name ? (lang === "fr" ? "Offre ajoutée" : "Offer added") : (lang === "fr" ? "Offre corrigée" : "Offer edited");
    if (!session.commitLocalPatch({ code: result.code, stateChanges: result.stateChanges, prevContextRevision: base.revision, label })) return false;
    saveRecord(mergeSourcesIntoRecord(base, [], [], {
      bumpRevision: true, provenance: Object.fromEntries(result.entries.map((p) => [p.refId, p])),
    }));
    return true;
  }
  const getProvenance = (refId: string): ProvenanceEntry | undefined => {
    const preview = impact.activeProposal?.status === "preview" ? impact.activeProposal : null;
    const stored = preview?.addedProvenance.find((p) => p.refId === refId) ?? activeRecord?.provenance[refId];
    const model = refId.startsWith("quotes:") ? readQuotes(preview?.nextCode ?? session.code, { ...session.liveState, ...preview?.stateChanges }) : null;
    const entry = model ? quoteViewProvenance(refId, model, stored) : stored;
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
    proposal: impact.activeProposal, briefQuote: activeRecord?.briefQuote, briefSourceId: activeRecord?.briefSourceId,
    targetDate: activeRecord?.targetDate, sourcesCount: activeRecord?.sources.length ?? 0,
    previewImpact: impact.previewImpact, toggleParallel: impact.toggleParallel, setParallelOverlap: impact.setParallelOverlap,
    applyImpact: impact.applyImpact, revertImpact: impact.revertImpact, keepAsPlanB: impact.keepAsPlanB,
    undoAppliedImpact: impact.undoAppliedImpact, recalculateImpact: impact.recalculateImpact, resolveAmbiguity: impact.resolveAmbiguity,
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
  const mention=workspaceChoices({session,activeWsId,lang,isCurrent,revision:id=>recordsRef.current[id]?.revision,
    close:()=>setMentionOpen(false),attach:addImported});
  const toggleLanguage = () => {
    const next = lang === "fr" ? "en" : "fr";
    setLanguage(next);
    try { localStorage.setItem("forma-language", next); } catch { /* Session only */ }
  };
  const factReviews=useMemo(()=>reviewDraftValues(draftSources,draftExcerpts,session.workspaces),[draftSources,draftExcerpts,session.workspaces]);
  const mentionWorkspaces=useMemo(()=>toMentionItems(session.workspaces,activeWsId),[session.workspaces,activeWsId]);
  const drawerSources = drawerState?.mode === "draft" ? draftSources : (activeRecord?.sources ?? []);
  const drawerExcerpts = (drawerState?.mode === "draft" || (session.showHome && !drawerState)) ? draftExcerpts : (activeRecord?.excerpts ?? []);
  const drawerSource = drawerState ? (drawerSources.find((s) => s.id === drawerState.sourceId) ?? null) : null;
  const draftFacts=drawerState?.mode==="draft" ? factReviews.get(drawerState.sourceId) : undefined;
  const drawerWorkspaceHasUpdates = useMemo(() => {
    if (!drawerSource || drawerSource.kind !== "workspace" || !drawerSource.referencedWorkspaceId) return false;
    if (draftFacts) return draftFacts.some(item=>item.state!=="same");
    const changed=changesFromWorkspace(session,drawerSource,drawerExcerpts,lang);
    if (changed) return changed.length>0;
    const target = session.workspaces.find((w) => w.id === drawerSource.referencedWorkspaceId);
    const targetRec = records[drawerSource.referencedWorkspaceId];
    return hasWorkspaceRevisionChanged(drawerSource, target, targetRec?.revision);
  }, [drawerSource,drawerExcerpts,draftFacts,lang,records,session]);
  const mutateDrawer = useCallback((fn: (s: LocalSource[], e: SourceExcerpt[]) => { sources: LocalSource[]; excerpts: SourceExcerpt[] }) => {
    if (!drawerState || !isCurrent()) return;
    if (drawerState.mode === "draft") {
      commands.clearIssue();
      const next = fn(draftSources, draftExcerpts);
      setDraftSources(next.sources); setDraftExcerpts(next.excerpts);
    } else {
      const current = recordsRef.current[activeWsId];
      if (!current?.sources.some(source => source.id === drawerState.sourceId)) return;
      const next = fn(current.sources, current.excerpts);
      saveRecord({ ...current, ...next, updatedAt: Date.now() });
    }
  }, [activeWsId, draftExcerpts, draftSources, drawerState, isCurrent, saveRecord]);
  const draftReview:DraftReview|undefined = draftFacts && drawerSource ? {facts:draftFacts,
    apply:(selection,undo)=>mutateDrawer((s,e)=>mention.replaceDraftFact(drawerSource,selection,s,e,undo))} : undefined;
  const hoverSources = hoverState?.mode === "draft" ? draftSources : (activeRecord?.sources ?? []);
  const hoverExcerpts = hoverState?.mode === "draft" ? draftExcerpts : (activeRecord?.excerpts ?? []);
  const hoverSource = hoverState ? (hoverSources.find((s) => s.id === hoverState.sourceId) ?? null) : null;

  return {
    lang, toggleLanguage, draftSources, draftExcerpts, activeRecord, activeProposal: impact.activeProposal, hostContext,
    suggestedAction, mentionWorkspaces, factReviews, draftReview, ...composer,
    convertPastedOffer: () => Boolean(pastedOffer && composerDrafts.offer(owner) === pastedOffer &&
      onPasteTextAsSource(pastedOffer.text) && composerDrafts.takeOffer(owner, pastedOffer)),
    hoverState, setHoverState, hoverSource, hoverExcerpts, drawerState, setDrawerState,
    drawerSource, drawerExcerpts, drawerWorkspaceHasUpdates, provenanceView, setProvenanceView,
    ...commands, getProvenance, ledgerInput, onAddFiles: attachments.addFiles, onPasteTextAsSource, onPasteImageBytes, onTrySampleBrief,
    openWorkingCopy: (preserveDraft: boolean) => {
      if (!isCurrent() || !session.showHome) return;
      if (attachments.reading()) session.notify(lang === "fr" ? "Lecture du fichier en cours." : "Reading your file.");
      else commands.openWorkingCopy(preserveDraft);
    },
    submitPromptWithSources: (prompt: string, refine: boolean) => {
      if (attachments.reading()) { session.notify(lang === "fr" ? "Le fichier est en cours de lecture. Réessaie dans un instant." : "Reading your file. Try again in a moment."); return "preserve" as const; }
      if (!session.showHome && !recordsRef.current[activeWsId]) { session.notify(lang === "fr" ? "Sources en cours de lecture. Réessaie." : "Sources are loading. Try again."); return "preserve" as const; }
      return commands.submitPromptWithSources(prompt, refine);
    },
    onAttachSampleFollowUp, ...mention,
    removeDraftSource: (id: string) => {
      commands.clearIssue(); setDraftSources((prev) => prev.filter((s) => s.id !== id)); setDraftExcerpts((prev) => prev.filter((e) => e.sourceId !== id));
      if (drawerState?.sourceId === id) setDrawerState(null);
    },
    forgetWorkspaceSource: (id: string) => {
      const current = recordsRef.current[activeWsId];
      if (!isCurrent() || !current?.sources.some(source => source.id === id)) return;
      revSnapshotsRef.current.delete(activeWsId); impact.clearForWorkspace(activeWsId); saveRecord(forgetSourceInRecord(current, id)); setDrawerState(null);
      session.notify(lang === "fr" ? "Source oubliée — valeurs validées conservées." : "Source forgotten — validated values kept.");
    },
    reattachSourceFile: attachments.reattach,
    onToggleExcerpt: (id: string, selected: boolean) => mutateDrawer((s, e) => ({ sources: s, excerpts: toggleExcerptInList(e, id, selected) })),
    onEditExcerptText: (id: string, text: string) => mutateDrawer((s, e) => ({ sources: s, excerpts: editExcerptTextInList(e, id, text) })),
    onChangeIncludedPages: (sourceId: string, pages: number[]) => mutateDrawer((s, e) => ({ sources: s, excerpts: applyPdfPagesChange(e, sourceId, pages) })),
    onChangeIncludedColumns: (sourceId: string, cols: number[]) => mutateDrawer((s, e) => ({ sources: s, excerpts: applyCsvColsChange(s, e, sourceId, cols) })),
    onUpdateImageRegion: (sourceId: string, rect: NormalizedRect, text: string) => mutateDrawer((s, e) => updateImageRegionInLists(s, e, sourceId, rect, text)),
    onToggleRetention: (sourceId: string, retention: RetentionMode) => mutateDrawer((s, e) => ({ sources: setRetentionInSources(s, sourceId, retention), excerpts: e })),
  };
}
