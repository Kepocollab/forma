import { intendedDay } from "@/day/dayIntent";
import { dayProgramFor } from "@/day/program";
import { useLayoutEffect, useState } from "react";
import { destinationLabel, variantDestination } from "@/engine/liveShared";
import { canShareSelection, type ConsentScope } from "./consentOwnership";
import { instrumentRequest } from "@/composition/instruments";
import { applyHomeRoute, routeHomePrompt } from "@/engine/homeRouter";
import { supportsLocalPrompt } from "@/engine/scenarios";
import { classifyPlanCommand, planRefine } from "@/plan/planRefine";
import { readPlanFromCode } from "@/plan/planCode";
import { foldKey } from "@/plan/planTokens";
import { assignmentRequest, assignmentRefine } from "@/composition/program";
import { refinePlaceBoard } from "@/geography/refinePlaces";
import { placeProgramFromPrompt } from "@/geography/program";
import { createCustomWorkspaceId, isPrivateWorkspace } from "@/engine/workspaceStore";
import { buildWorkingTable } from "@/context/impact/workingTable";
import { requestsPlainTable, singleWorkingSelection } from "@/context/impact/tableRequest";
import { approvedContext } from "./approvedContext";
import { setTabDraft } from "@/engine/tabDraft";
import { analyzeSourcesForWorkspace, buildApprovedRemotePayload, buildRemoteConsentRequest } from "@/context/impact";
import { createPastedTextSource } from "@/context/sources";
import { readCsvSource } from "@/context/sources/csvReader";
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
    // A complete day request is answered exactly by the local planner the home preview shows,
    // even when the live provider is unavailable.
    const day = !(isRefine && session.code.length > 0) && !draftSources.length ? intendedDay(clean) : null;
    if (day) {
      const program = dayProgramFor(day);
      session.openLocalSurface({ scenarioId: "day", title: program.title, code: program.code, state: program.initialState, localOnly: true, submittedPrompt: clean });
      clearDraft();
      return "local";
    }
    // A clear update to an existing open space belongs there, not in a duplicate surface.
    const routed = session.showHome && !isRefine && !draftSources.length && clean ? routeHomePrompt({ prompt: clean, workspaces: session.workspaces, lang: frUI() ? "fr" : "en" }) : null;
    if (routed && applyHomeRoute(session, routed)) { clearDraft(); return "local"; }
    if (routed) { session.notify(frUI() ? "Modification non enregistrée. Ta demande reste ici." : "Change not saved. Your request is still here."); return "preserve"; }
    if (session.mode === "live" && (!scope.status.available || scope.status.provider==="none") && (clean || draftSources.length)) {
      const unavailable = frUI() ? "IA indisponible. Ta demande reste ici." : "AI is unavailable. Your request is still here.";
      if (isRefine) session.notify(unavailable);
      else setSourceIssue(unavailable);
      return "preserve";
    }
    if (isRefine && session.code.length > 0) {
      const workspace = session.workspaces.find((w) => w.id === activeWsId);
      const local = workspace && isPrivateWorkspace(workspace);
      if (workspace?.status === "locked") {
        session.notify(frUI() ? "Déverrouillez cet espace pour le modifier." : "Unlock this space to edit.");
        return "preserve";
      }
      if (session.code.includes("AssignmentBoard(")) {
        if (!assignmentRefine(session.code, clean, session.liveState)) {
          session.notify(frUI() ? "Nomme le champ à ajouter, ou modifie les groupes dans l’espace." : "Name the field to add, or edit the groups on the board.");
          return "preserve";
        }
        void session.refineSurface(clean);
        return "stream";
      }
      if (/^[ \t]*[\w$]+[ \t]*=[ \t]*PlaceBoard\s*\(/mu.test(session.code)) {
        const change=refinePlaceBoard(session.code, session.liveState, clean);
        const fr=frUI();
        if (change?.kind === "apply") {
          if (session.commitLocalPatch({ stateChanges:change.stateChanges, label:fr?"Lieux mis à jour":"Places updated" })) return "local";
          session.notify(fr?"Modification non enregistrée. Ta demande reste ici.":"Change not saved. Your request is still here.");
        } else session.notify(change?.message ?? (fr?"Précise le lieu à modifier.":"Name the place to edit."));
        return "preserve";
      }
      if (session.code.includes("QuoteDecision(") || /(?:MonthlyLedger|DayPlanner|EvidenceGrid)\(/.test(session.code)) {
        const { source, excerpts } = createPastedTextSource({ ownerWorkspaceId: activeWsId, rawText: clean });
        return impact.evaluateIncomingForActive(source, excerpts) ? "local" : "preserve";
      }
      if (activeRecord?.hasPrivateSources || local) {
        if (session.code.includes("ProjectPlan(")) {
          // A typed instruction is not a document. A new task must never be sent
          // down the delay-preview path for the named predecessor.
          const command = classifyPlanCommand(clean);
          if (command.kind === "question") {
            const phrase = " " + foldKey(clean).replace(/[^a-z0-9]+/g, " ") + " ";
            const named = readPlanFromCode(session.code,session.liveState)?.tasks.filter(task =>
              phrase.includes(" " + foldKey(task.name).replace(/[^a-z0-9]+/g, " ").trim() + " "));
            const task = named?.length === 1 ? named[0] : undefined;
            session.notify(task ? task.name + " : " + task.days + (frUI() ? " jour" : " day") + (task.days > 1 ? "s" : "")
              : frUI() ? "Pour lire sa durée, nomme une seule tâche." : "Name one task to check its duration.");
            return "preserve";
          }
          const planEdit = planRefine(session.code, clean, session.liveState);
          if (command.kind !== "none" && (!planEdit || planEdit.kind === "error")) {
            session.notify(planEdit?.message ?? (frUI() ? "Précise la modification souhaitée." : "Specify the change to make."));
            return "preserve";
          }
          if (command.kind === "add-task" || command.kind === "duration" && command.op === "set"
            || !activeRecord?.hasPrivateSources && !workspace?.localOnly && planEdit) {
            void session.refineSurface(clean);
            return "stream";
          }
          const { source, excerpts } = createPastedTextSource({ ownerWorkspaceId: activeWsId, rawText: clean });
          if (impact.evaluateIncomingForActive(source, excerpts, true)) return "local";
          if (planEdit) {
            void session.refineSurface(clean);
            return "stream";
          }
        }
        if (session.mode === "live") consent(clean, true);
        else if (!activeRecord?.hasPrivateSources && !session.code.includes("ProjectPlan(")) {
          // While offline, the built-in editor can still change an existing value.
          // Never send the code of a local tool to the patch endpoint.
          void session.refineSurface(clean);
          return "stream";
        } else session.notify(frUI() ? "Précise l’élément à modifier, ou modifie-le dans l’espace." : "Name the item to change, or edit it in the tool.");
        return "preserve";
      }
      void session.refineSurface(clean);
      return "stream";
    }
    if (!clean && !draftSources.length) return "preserve";
    if (session.mode === "live") {
      if (draftSources.length) {
        if (draftExcerpts.some(e => e.selected)) consent(clean, false);
        else setSourceIssue(frUI()
          ? "Sélectionne les passages à envoyer, ou détache le fichier."
          : "Select the passages to send, or detach the file.");
        return "preserve";
      }
      void session.runSurface({ prompt: clean, pushHistory: false });
      return "stream";
    }
    if (!draftSources.length) {
      // Only after the explicit offline choice; never replace an AI request or forward local data.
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
    }
    if (singleWorkingSelection(draftSources, draftExcerpts) && requestsPlainTable(clean))
      return openWorkingCopy(false, clean) ? "local" : "preserve";
    if (executeLocalCreation(clean, draftSources, draftExcerpts)) return "local";
    if (draftSources.length > 0) {
      if (!draftExcerpts.some((e) => e.selected)) setSourceIssue(frUI() ? "Sélectionne le passage ou les colonnes à utiliser." : "Select the passage or columns to use.");
      else setSourceIssue(frUI() ? "Je ne peux pas faire cette analyse hors ligne. Ton fichier reste joint." : "I can’t run this analysis offline. Your file is still attached.");
      return "preserve";
    }
    if (!supportsLocalPrompt(clean)) {
      setSourceIssue(frUI() ? "Je ne peux pas créer cet outil hors ligne. Ta demande est intacte." : "I can’t build this tool offline. Your request is unchanged.");
      return "preserve";
    }
    clearDraft();
    void session.runSurface({ prompt: clean, pushHistory: false, localOnly: true, instantStarter: true });
    return "stream";
  }

  function approveRemoteConsent(selectedIds: string[]) {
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
    void session.runSurface({ prompt: payload, pushHistory: false, localOnly: true, approvedVariant, workspaceId, submittedHomePrompt });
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
