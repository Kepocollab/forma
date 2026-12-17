import { intendedDay } from "@/day/dayIntent";
import { buildEmptyDay, dayProgramFor } from "@/day/program";
import { quickStart } from "@/engine/quickStart";
import { useLayoutEffect, useState } from "react";
import { destinationLabel, variantDestination } from "@/engine/liveShared";
import { canShareSelection, type ConsentScope } from "./consentOwnership";
import { instrumentRequest } from "@/composition/instruments";
import { applyHomeRoute, routeHomePrompt } from "@/engine/homeRouter";
import { routeGitOutilPrompt } from "@/engine/gitOutilsIntent";
import { supportsLocalPrompt } from "@/engine/scenarios";
import { assignmentRequest } from "@/composition/program";
import { placeProgramFromPrompt } from "@/geography/program";
import { createCustomWorkspaceId } from "@/engine/workspaceStore";
import { buildWorkingTable } from "@/context/impact/workingTable";
import { requestsPlainTable, singleWorkingSelection } from "@/context/impact/tableRequest";
import { approvedContext } from "./approvedContext";
import { localAnswerAllowed } from "./autoLive";
import { runLocalRefine } from "./sourceCommandLocal";
import { setTabDraft } from "@/engine/tabDraft";
import { analyzeSourcesForWorkspace, buildApprovedRemotePayload, buildRemoteConsentRequest, collectLiveAttachments, hasMediaAttachment, mediaConsentItemId } from "@/context/impact";
import { readCsvSource } from "@/context/sources/csvReader";
import { prepareAiVisionDataUrl } from "@/context/sources/mediaUtils";
import { setNextLiveAttachments } from "@/engine/liveClient";
import type { LiveAttachmentPart } from "@/engine/types";
import type { LocalSource, RemoteConsentRequest, SourceExcerpt, WorkspaceContextRecord } from "@/context/types";
import type { useFormaSession } from "@/hooks/useFormaSession";
import type { useContextImpact } from "./useContextImpact";
import { emptyContextRecord, mergeSourcesIntoRecord } from "./contextWorkspaceHelpers";

interface Args {
  session: ReturnType<typeof useFormaSession>; impact: ReturnType<typeof useContextImpact>;
  activeRecord?: WorkspaceContextRecord; activeWsId: string;
  draftSources: LocalSource[]; draftExcerpts: SourceExcerpt[];
  saveRecord: (record: WorkspaceContextRecord) => void; clearDraft: () => void;
}

/** Prepares compact Vision JPEGs when missing, then collects validated live multimodal attachments. */
async function liveAttachmentsFor(sources: readonly LocalSource[], excerpts: readonly SourceExcerpt[]): Promise<LiveAttachmentPart[]> {
  const prepared: LocalSource[] = await Promise.all(sources.map(async (source) => {
    if (source.availability !== "ready" || source.aiImageDataUrl) return source;
    const kind = source.kind;
    const url = kind === "image" ? source.objectUrl ?? (source.previewDataUrl?.startsWith("data:image/") ? source.previewDataUrl : undefined) : kind === "video" ? source.objectUrl : undefined;
    if ((kind !== "image" && kind !== "video") || !url) return source;
    const vision = await prepareAiVisionDataUrl(url, kind);
    if (!vision.dataUrl) return source;
    return {
      ...source, aiImageDataUrl: vision.dataUrl,
      ...(source.width === undefined && vision.width !== undefined ? { width: vision.width } : {}),
      ...(source.height === undefined && vision.height !== undefined ? { height: vision.height } : {}),
      ...(source.durationSec === undefined && vision.durationSec !== undefined ? { durationSec: vision.durationSec } : {}),
    };
  }));
  return collectLiveAttachments(prepared, excerpts);
}

export function useSourceCommands(args: Args) {
  const { session, activeWsId, activeRecord, impact, draftExcerpts, draftSources, saveRecord, clearDraft } = args;
  const [pending, setConsentReq] = useState<{ request: RemoteConsentRequest; scope:ConsentScope; refine: boolean; retry?: string } | null>(null);
  const scope:ConsentScope = {
    owner:activeWsId,mode:session.mode,status:session.liveStatus,
    sources:activeWsId ? activeRecord?.sources : draftSources,
    excerpts:activeWsId ? activeRecord?.excerpts : draftExcerpts,
  };
  const frUI = () => document.documentElement.lang === "fr";
  const consentReq = pending && canShareSelection(pending.scope, scope) ? pending : null;
  useLayoutEffect(() => {
    if (!pending || consentReq) return;
    setConsentReq(null); session.notify(frUI() ? "Sélection ou destination modifiée. Rien n’a été envoyé." : "Selection or destination changed. Nothing was sent.");
  }, [pending,consentReq,session]);
  const [sourceIssue, setSourceIssue] = useState("");
  const clearIssue = () => setSourceIssue("");
  function openWorkingCopy(preserveDraft: boolean, submittedPrompt?: string) {
    const selection = singleWorkingSelection(draftSources, draftExcerpts);
    if (!selection || !session.showHome || pending) return false;
    const table = buildWorkingTable({ ...selection, lang: frUI() ? "fr" : "en" });
    if (table.kind === "issue") { setSourceIssue(table.message); return false; }
    clearIssue();
    // These are the user's editable values, not evidence attributed to an original.
    // Neither the filename nor the private source nor the refused prompt belongs to this tool.
    const id = session.openLocalSurface({
      scenarioId: "working-table", title: table.title, code: table.code, state: table.initialState, localOnly: true, submittedPrompt,
    });
    const saved = session.currentWorkspace(id);
    if (!saved?.localOnly || saved.code !== table.code) return false;
    if (!preserveDraft) clearDraft();
    return true;
  }

  function executeLocalCreation(promptText: string, sources: LocalSource[], excerpts: SourceExcerpt[], manualQuotes = false) {
    const dispatch = analyzeSourcesForWorkspace({ workspaceId: "draft", requestId: `req-${Date.now().toString(36)}`, prompt: promptText, sources, excerpts });
    if (dispatch.mode === "attention") { setSourceIssue(dispatch.actionLabel); return true; }
    if (dispatch.mode !== "create") return false;
    const wsId = session.openLocalSurface({
      scenarioId: dispatch.domain === "brief" ? "project-plan" : dispatch.domain,
      title: dispatch.surface.title, code: dispatch.surface.code, submittedPrompt: manualQuotes ? undefined : promptText,
      state: "initialState" in dispatch.surface ? dispatch.surface.initialState : {}, localOnly: true,
    });
    const derived = dispatch.domain === "quotes" ? dispatch.derived : undefined;
    const attached = derived ? [derived.source] : sources;
    const rec = mergeSourcesIntoRecord(emptyContextRecord(wsId), attached, derived?.excerpts ?? excerpts, {
      facts: dispatch.surface.facts,
      provenance: Object.fromEntries(dispatch.surface.provenance.map((p) => [p.refId, p])),
      briefQuote: dispatch.domain === "brief" ? dispatch.surface.briefQuote : undefined,
      briefSourceId: attached[0]?.id,
      targetDate: dispatch.domain === "brief" ? dispatch.surface.targetDate : undefined,
    });
    saveRecord(rec);
    if (manualQuotes && dispatch.domain === "quotes") setTabDraft("home", "quotes", null);
    clearDraft();
    return true;
  }

  function runPromptLocalBuild(clean: string): "stream" | "local" | "preserve" | "unresolved" {
    const instruments = instrumentRequest(clean);
    if (instruments) {
      if ("issue" in instruments) { setSourceIssue(instruments.issue); return "preserve"; }
      clearDraft();
      void session.runSurface({ prompt: clean, pushHistory: false, localOnly: true, instantStarter: true });
      return "stream";
    }
    const seating = assignmentRequest(clean);
    if (seating && "issue" in seating) {
      setSourceIssue(seating.issue);
      return "preserve";
    }
    const composed = seating ?? placeProgramFromPrompt(clean);
    if (composed) {
      session.openLocalSurface({ scenarioId: composed.id, title: composed.title, code: composed.code, localOnly: true, submittedPrompt: clean });
      clearDraft();
      return "local";
    }
    const gitFallback = routeGitOutilPrompt(clean, frUI() ? "fr" : "en");
    if (gitFallback) { session.openLocalSurface({ scenarioId: `outil-${gitFallback.toolIds[0]}`, title: gitFallback.title, code: gitFallback.code, localOnly: true, submittedPrompt: clean }); clearDraft(); return "local"; }
    return "unresolved";
  }

  function compareManual(rawText: string, goal: string) {
    const { source, excerpts } = readCsvSource({ ownerWorkspaceId: "draft", title: goal, rawText, sizeBytes: new Blob([rawText]).size });
    if (!executeLocalCreation(goal, [source], excerpts, true)) setSourceIssue(frUI() ? "Vérifiez les deux offres et leurs montants." : "Check both offers and their amounts.");
  }

  function consent(prompt: string, refine: boolean, retry?: string) {
    const route=variantDestination(scope.status);
    if (!route || !canShareSelection(scope, scope)) {
      const unavailable=frUI() ? "Destination IA non vérifiable. Rien n’a été envoyé." : "Cannot verify the AI destination. Nothing was sent.";
      if (refine || retry) session.notify(unavailable);
      else setSourceIssue(unavailable);
      return;
    }
    const request = buildRemoteConsentRequest({
      workspaceId: retry ?? (refine ? activeWsId : "draft"), prompt,
      destination: destinationLabel(route,frUI()),
      actionLabel: refine ? (frUI() ? "Créer une variante" : "Create a variant") : (frUI() ? "Créer l’interface" : "Create interface"),
      sources: retry ? [] : refine ? activeRecord?.sources ?? [] : draftSources,
      excerpts: retry ? [] : refine ? activeRecord?.excerpts ?? [] : draftExcerpts,
    });
    request.intent = retry ? "retry" : refine ? "variant" : "create";
    setConsentReq({ request, scope, refine, retry });
  }

  const reapprove = (id: string, text: string) => consent(text, false, id);

  function submitPromptWithSources(prompt: string, isRefine: boolean): "stream" | "local" | "preserve" {
    const clean = prompt.trim();
    clearIssue();
    const fr = frUI();
    const hasSources = draftSources.length > 0;
    const hasSendable = draftExcerpts.some(e => e.selected) || draftSources.some(hasMediaAttachment);
    const keyReady = scope.status.available && scope.status.provider !== "none";
    const liveReady = session.mode === "live" && keyReady;
    const keyNeeded = fr
      ? "Cette création libre demande une IA. Ta demande reste ici — ajoute une clé dans Réglages."
      : "This open-ended creation needs AI. Your request stays here — add a key in Settings.";
    // A complete day request is answered exactly by the local planner the home preview shows,
    // even when the live provider is unavailable.
    const day = !(isRefine && session.code.length > 0) && !hasSources ? intendedDay(clean) : null;
    const quickDay = !day && !(isRefine && session.code.length > 0) && !hasSources && quickStart(clean) === "day";
    if (day || quickDay) {
      const program = day ? dayProgramFor(day) : buildEmptyDay(fr ? "fr" : "en");
      session.openLocalSurface({ scenarioId: "day", title: program.title, code: program.code, state: program.initialState, localOnly: true, submittedPrompt: clean });
      clearDraft();
      return "local";
    }
    // A clear update to an existing open space belongs there, not in a duplicate surface.
    const routed = session.showHome && !isRefine && !hasSources && clean ? routeHomePrompt({ prompt: clean, workspaces: session.workspaces, lang: fr ? "fr" : "en" }) : null;
    if (routed && applyHomeRoute(session, routed)) { clearDraft(); return "local"; }
    if (routed) { session.notify(fr ? "Modification non enregistrée. Ta demande reste ici." : "Change not saved. Your request is still here."); return "preserve"; }
    if (isRefine && session.code.length > 0) {
      return runLocalRefine({
        instruction: clean, fr, workspaceId: activeWsId, code: session.code, state: session.liveState,
        workspace: session.workspaces.find((w) => w.id === activeWsId),
        hasPrivateSources: Boolean(activeRecord?.hasPrivateSources),
        mode: session.mode, available: keyReady,
        notify: session.notify,
        refine: (instruction) => { void session.refineSurface(instruction); },
        impact: (source, excerpts, planOnly) => impact.evaluateIncomingForActive(source, excerpts, planOnly),
        commit: (stateChanges, label) => session.commitLocalPatch({ stateChanges, label }),
        consent: (instruction) => consent(instruction, true),
        keyNeeded: fr
          ? "Cette modification demande une IA. Ton espace reste intact — ajoute une clé dans Réglages."
          : "This change needs AI. Your workspace is unchanged — add a key in Settings.",
      });
    }
    if (!clean && !hasSources) return "preserve";
    // An explicit table request is private editing, never an AI destination.
    if (singleWorkingSelection(draftSources, draftExcerpts) && requestsPlainTable(clean))
      return openWorkingCopy(false, clean) ? "local" : "preserve";
    // Deterministic local execution always runs first: a recognised ledger, quote
    // table, brief or calendar is built in milliseconds, before consent or a key.
    if (hasSources && executeLocalCreation(clean, draftSources, draftExcerpts)) return "local";
    if (liveReady) {
      if (hasSources) {
        if (hasSendable) consent(clean, false);
        else setSourceIssue(fr
          ? "Sélectionne les passages à envoyer, ou détache le fichier."
          : "Select the passages to send, or detach the file.");
        return "preserve";
      }
      void session.runSurface({ prompt: clean, pushHistory: false });
      return "stream";
    }
    // No verified AI destination: every built-in editor still answers silently.
    if (!hasSources) {
      const local = runPromptLocalBuild(clean);
      if (local !== "unresolved") return local;
      if (executeLocalCreation(clean, draftSources, draftExcerpts)) return "local";
    }
    if (session.mode === "live") {
      if (hasSources) {
        setSourceIssue(!hasSendable
          ? fr ? "Sélectionne le passage ou les colonnes à utiliser." : "Select the passage or columns to use."
          : fr ? "Ce fichier reste joint. Son analyse libre demande une IA — ajoute une clé dans Réglages."
            : "Your file stays attached. Open-ended analysis needs AI — add a key in Settings.");
        return "preserve";
      }
      if (!localAnswerAllowed(keyReady, supportsLocalPrompt(clean))) { setSourceIssue(keyNeeded); return "preserve"; }
      clearDraft();
      void session.runSurface({ prompt: clean, pushHistory: false, localOnly: true, instantStarter: true });
      return "stream";
    }
    if (!supportsLocalPrompt(clean)) {
      setSourceIssue(fr ? "Je ne peux pas créer cet outil hors ligne. Ta demande est intacte." : "I can’t build this tool offline. Your request is unchanged.");
      return "preserve";
    }
    clearDraft();
    void session.runSurface({ prompt: clean, pushHistory: false, localOnly: true, instantStarter: true });
    return "stream";
  }

  async function approveRemoteConsent(selectedIds: string[]) {
    if (!consentReq || !canShareSelection(consentReq.scope, scope)) return;
    const approvedVariant=variantDestination(consentReq.scope.status);
    if (!approvedVariant) return;
    const set = new Set(selectedIds);
    const filtered = { ...consentReq.request, items: consentReq.request.items.map((item) => ({ ...item, included: set.has(item.id) })) };
    const payload = buildApprovedRemotePayload(filtered);
    setConsentReq(null);
    if (!payload.trim()) return;
    // A fresh surface sends only the checked text. A patch would attach the entire private program.
    if (consentReq.retry) {
      const target = session.currentWorkspace(consentReq.retry);
      if (!target || target.status === "locked" || session.registry.get(target.id)?.phase === "streaming") return;
    }
    const workspaceId = consentReq.retry ?? createCustomWorkspaceId();
    if (!consentReq.retry && session.currentWorkspace(workspaceId)) return;
    const approved = approvedContext(workspaceId, filtered, scope.sources ?? [], scope.excerpts ?? [], frUI() ? "fr" : "en");
    const home = !consentReq.retry && !consentReq.refine;
    const submittedHomePrompt = home ? filtered.items.find(item => item.kind === "prompt" && item.included)?.preview ?? null : null;
    const includedIds = new Set(filtered.items.filter(item => item.included).map(item => item.id));
    const includedExcerpts = (scope.excerpts ?? []).filter(excerpt => includedIds.has(excerpt.id));
    const mediaIds = new Set((scope.sources ?? []).filter(source => includedIds.has(mediaConsentItemId(source.id))).map(source => source.id));
    const excerptSources = new Set(includedExcerpts.map(excerpt => excerpt.sourceId));
    const includedSources = (scope.sources ?? []).flatMap((source): LocalSource[] => {
      if (mediaIds.has(source.id)) return [source];
      if (!excerptSources.has(source.id)) return [];
      // Unchecked media item: send only the approved text excerpt, never the underlying image/keyframe/bytes.
      if (source.kind === "image" || source.kind === "video" || source.kind === "audio") {
        return [{ ...source, aiImageDataUrl: undefined, objectUrl: undefined, ...(source.kind === "image" ? { previewDataUrl: undefined } : {}) }];
      }
      return [source];
    });
    const attachments = await liveAttachmentsFor(includedSources, includedExcerpts);
    setNextLiveAttachments(attachments);
    void Promise.resolve(session.runSurface({ prompt: payload, pushHistory: false, localOnly: true, approvedVariant, workspaceId, submittedHomePrompt })).catch(() => undefined).finally(() => setNextLiveAttachments(null));
    // startSurface reserves its own local slot before the first network tick.
    // Never bind attachments to a different space when its response arrives late.
    if (!session.registry.get(workspaceId) || !session.currentWorkspace(workspaceId)?.localOnly) return;
    if (approved) saveRecord(approved);
    if (home) clearDraft();
  }
  function refuseRemoteConsent() {
    setConsentReq(null);
    if (consentReq?.refine || consentReq?.retry) session.notify(frUI() ? "Envoi annulé. L’espace reste intact." : "Not sent. Your workspace is unchanged.");
    else setSourceIssue(frUI() ? "Rien n’a été envoyé. Ta source reste jointe." : "Nothing was sent. Your source is still attached.");
  }
  return { openWorkingCopy, submitPromptWithSources, executeLocalCreation, compareManual, consentReq, reapprove, approveRemoteConsent, refuseRemoteConsent, sourceIssue, clearIssue };
}
