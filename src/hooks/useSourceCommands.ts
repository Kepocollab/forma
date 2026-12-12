import { useState } from "react";
import { supportsLocalPrompt } from "@/engine/scenarios";
import { planRefine } from "@/plan/planRefine";
import { assignmentRequest, assignmentRefine } from "@/composition/program";
import { placeProgramFromPrompt } from "@/geography/program";
import { isPrivateWorkspace } from "@/engine/workspaceStore";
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
  const [consentReq, setConsentReq] = useState<{ request: RemoteConsentRequest; refine: boolean; retry?: string } | null>(null);
  const [sourceIssue, setSourceIssue] = useState("");
  const clearIssue = () => setSourceIssue("");
  function executeLocalCreation(promptText: string, sources: LocalSource[], excerpts: SourceExcerpt[], manualQuotes = false) {
    const dispatch = analyzeSourcesForWorkspace({ workspaceId: "draft", requestId: `req-${Date.now().toString(36)}`, prompt: promptText, sources, excerpts });
    if (dispatch.mode === "attention") { setSourceIssue(dispatch.actionLabel); return true; }
    if (dispatch.mode !== "create") return false;
    const wsId = session.openLocalSurface({
      scenarioId: dispatch.domain === "brief" ? "project-plan" : dispatch.domain,
      title: dispatch.surface.title, code: dispatch.surface.code,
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
    if (!executeLocalCreation(goal, [source], excerpts, true)) setSourceIssue("Vérifiez les deux offres et leurs montants.");
  }

  function consent(prompt: string, refine: boolean, retry?: string) {
    const request = buildRemoteConsentRequest({
      workspaceId: retry ?? (refine ? activeWsId : "draft"), prompt,
      destination: session.liveStatus.provider === "openai-compatible" ? "Fournisseur configuré" : "OpenUI Gateway",
      actionLabel: refine ? "Créer une variante" : "Créer l’interface",
      sources: retry ? [] : refine ? activeRecord?.sources ?? [] : draftSources,
      excerpts: retry ? [] : refine ? activeRecord?.excerpts ?? [] : draftExcerpts,
    });
    setConsentReq({ request, refine, retry });
  }

  const reapprove = (id: string, text: string) => consent(text, false, id);

  function submitPromptWithSources(prompt: string, isRefine: boolean): "stream" | "local" | "preserve" {
    const clean = prompt.trim();
    clearIssue();
    if (isRefine && session.code.length > 0) {
      const workspace = session.workspaces.find((w) => w.id === activeWsId);
      const local = workspace && isPrivateWorkspace(workspace);
      if (workspace?.status === "locked") {
        session.notify(/"fr"|Planning/.test(session.code) ? "Déverrouillez cet espace pour le modifier." : "Unlock this space to edit.");
        return "preserve";
      }
      if (session.code.includes("AssignmentBoard(")) {
        if (!assignmentRefine(session.code, clean)) {
          session.notify(/\bAjoute|\bchamp\b/i.test(clean) || navigator.language.startsWith("fr")
            ? "Nomme le champ à ajouter, ou modifie les groupes dans l’espace." : "Name the field to add, or edit the groups on the board.");
          return "preserve";
        }
        void session.refineSurface(clean);
        return "stream";
      }
      if (session.code.includes("PlaceBoard(")) {
        session.notify(/"fr"/.test(session.code) ? "Corrige le lieu dans la liste ou ouvre une source GeoJSON." : "Edit the location in the list or open a GeoJSON source.");
        return "preserve";
      }
      if (session.code.includes("QuoteDecision(") || /(?:MonthlyLedger|DayPlanner|EvidenceGrid)\(/.test(session.code)) {
        const { source, excerpts } = createPastedTextSource({ ownerWorkspaceId: activeWsId, rawText: clean });
        return impact.evaluateIncomingForActive(source, excerpts) ? "local" : "preserve";
      }
      if (activeRecord?.hasPrivateSources || local) {
        if (session.code.includes("ProjectPlan(")) {
          if (!activeRecord?.hasPrivateSources && !workspace?.localOnly && planRefine(session.code, clean, session.liveState)) {
            void session.refineSurface(clean);
            return "stream";
          }
          const { source, excerpts } = createPastedTextSource({ ownerWorkspaceId: activeWsId, rawText: clean });
          if (impact.evaluateIncomingForActive(source, excerpts, true)) return "local";
          if (planRefine(session.code, clean, session.liveState)) {
            void session.refineSurface(clean);
            return "stream";
          }
        }
        if (session.mode === "live") consent(clean, true);
        else session.notify("Précisez la tâche et le changement, ou modifiez les valeurs dans l’espace.");
        return "preserve";
      }
      void session.refineSurface(clean);
      return "stream";
    }
    if (!clean && !draftSources.length) return "preserve";
    if (session.mode === "live") {
      if (draftSources.length) {
        if (draftExcerpts.some(e => e.selected)) consent(clean, false);
        else setSourceIssue(navigator.language.startsWith("fr")
          ? "Sélectionne les passages à envoyer, ou détache le fichier."
          : "Select the passages to send, or detach the file.");
        return "preserve";
      }
      void session.runSurface({ prompt: clean, pushHistory: false });
      return "stream";
    }
    if (!draftSources.length) {
      const seating = assignmentRequest(clean);
      if (seating && "issue" in seating) {
        setSourceIssue(seating.issue);
        return "preserve";
      }
      const composed = seating ?? placeProgramFromPrompt(clean);
      if (composed) {
        session.openLocalSurface({ scenarioId: composed.id, title: composed.title, code: composed.code, localOnly: true });
        clearDraft();
        return "local";
      }
    }
    if (executeLocalCreation(clean, draftSources, draftExcerpts)) return "local";
    if (draftSources.length > 0) {
      if (!draftExcerpts.some((e) => e.selected)) setSourceIssue("Sélectionnez un passage ou les colonnes utiles dans la source.");
      else setSourceIssue("Source conservée. Précisez les offres et leurs prix, ou les tâches et leurs durées.");
      return "preserve";
    }
    if (!supportsLocalPrompt(clean)) {
      const fr = /[àâçéèêëîïôùûüœ]/i.test(clean) || navigator.language.startsWith("fr");
      setSourceIssue(fr ? "Je ne sais pas traiter cette demande sur cet appareil. Précise une tâche, des montants ou des délais, ou choisis « Avec l’IA »."
        : "This request needs more detail on this device. Include tasks, amounts or dates, or choose “With AI”.");
      return "preserve";
    }
    clearDraft();
    void session.runSurface({ prompt: clean, pushHistory: false });
    return "stream";
  }

  function approveRemoteConsent(selectedIds: string[]) {
    if (!consentReq) return;
    const set = new Set(selectedIds);
    const filtered = { ...consentReq.request, items: consentReq.request.items.map((item) => ({ ...item, included: set.has(item.id) })) };
    const payload = buildApprovedRemotePayload(filtered);
    setConsentReq(null);
    if (!payload.trim()) return;
    // A fresh surface sends only the checked text. A patch would attach the entire private program.
    if (consentReq.retry && !session.currentWorkspace(consentReq.retry)) return;
    void session.runSurface({ prompt: payload, pushHistory: false, localOnly: true, workspaceId: consentReq.retry });
    if (!consentReq.retry && !consentReq.refine) clearDraft();
  }

  function refuseRemoteConsent() {
    setConsentReq(null);
    if (consentReq?.refine || consentReq?.retry) session.notify("Votre espace reste en local.");
    else setSourceIssue("Source conservée. Sélectionnez les informations utiles dans le document.");
  }

  return { submitPromptWithSources, executeLocalCreation, compareManual, consentReq, reapprove, approveRemoteConsent, refuseRemoteConsent, sourceIssue, clearIssue };
}
