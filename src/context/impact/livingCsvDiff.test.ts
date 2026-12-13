import { describe, expect, it } from "vitest";
import type { LocalSource, SourceExcerpt } from "@/context/types";
import { buildBriefPlanSurface, buildPlanImpactProposal, recomputePlanProposalWithParallel } from "./planImpact";
import { analyzeSourcesForWorkspace } from "./sourceDispatcher";
import { buildLivingCsvDiffProposal } from "./livingCsvDiff";

function csvSource(id: string, title: string, headers: string[], rows: string[][]): { source: LocalSource; excerpt: SourceExcerpt } {
  const rawText = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  return {
    source: {
      id, ownerWorkspaceId: "ws-1", version: 1, kind: "csv", title, availability: "ready", retention: "memory",
      fingerprint: `fp-${id}`, sizeBytes: rawText.length, addedAt: Date.now(), rawText, csvHeaders: headers, csvRows: rows,
    },
    excerpt: {
      id: `exc-${id}`, sourceId: id, version: 1, label: title,
      anchor: { kind: "csv", row: 0, col: 0, header: headers[0] ?? "", rawValue: rows[0]?.[0] ?? "" },
      text: rawText, selected: true, includedColumns: headers.map((_, i) => i),
    },
  };
}

describe("Living CSV re-import diff & goal-seeking overlap", () => {
  it("computes incremental Quotes diff (added, changed, removed) on re-import", () => {
    const first = csvSource("s1", "devis-mai.csv", ["Offre", "Location EUR", "Livraison EUR"], [
      ["Studio", "1000", "70"],
      ["Atelier", "1100", "70"],
      ["Nord", "1250", "80"],
    ]);
    const created = analyzeSourcesForWorkspace({ workspaceId: "draft", requestId: "r1", sources: [first.source], excerpts: [first.excerpt] });
    expect(created.mode).toBe("create");
    if (created.mode !== "create" || created.domain !== "quotes") throw new Error("expected quotes create");

    const second = csvSource("s2", "devis-juin.csv", ["Offre", "Location EUR", "Livraison EUR"], [
      ["Studio", "1000", "180"],
      ["Atelier", "1100", "70"],
      ["Ouest", "990", "60"],
    ]);
    const diff = analyzeSourcesForWorkspace({
      workspaceId: "ws-1", requestId: "r2", currentCode: created.surface.code, currentState: created.surface.initialState,
      sources: [first.source, second.source], excerpts: [first.excerpt, second.excerpt], incomingSourceId: "s2",
    });
    expect(diff.mode).toBe("impact");
    if (diff.mode !== "impact") throw new Error("expected impact");
    expect(diff.proposal.kind).toBe("quotes");
    expect(diff.proposal.summary).toContain("+1 ajouté");
    expect(diff.proposal.summary).toContain("1 modifié");
    expect(diff.proposal.summary).toContain("1 retiré");
    expect(diff.proposal.quotesAfter?.winner).toBe("Ouest");
    expect(diff.proposal.nextCode).toContain("Ouest");
  });

  it("computes incremental Activity diff on re-import", () => {
    const first = csvSource("a1", "sport-s1.csv", ["Activité", "Durée en minutes", "Statut"], [
      ["Footing", "30", "Terminé"],
      ["Endurance", "50", "À faire"],
    ]);
    const created = analyzeSourcesForWorkspace({ workspaceId: "draft", requestId: "r1", sources: [first.source], excerpts: [first.excerpt] });
    if (created.mode !== "create" || created.domain !== "activity") throw new Error("expected activity");

    const second = csvSource("a2", "sport-s2.csv", ["Activité", "Durée en minutes", "Statut"], [
      ["Footing", "35", "Terminé"],
      ["Fractionné", "40", "À faire"],
    ]);
    const diff = analyzeSourcesForWorkspace({
      workspaceId: "ws-1", requestId: "r2", currentCode: created.surface.code, currentState: created.surface.initialState,
      sources: [first.source, second.source], excerpts: [first.excerpt, second.excerpt], incomingSourceId: "a2",
    });
    expect(diff.mode).toBe("impact");
    if (diff.mode !== "impact") throw new Error("expected activity impact");
    expect(diff.proposal.kind).toBe("activity");
    expect(diff.proposal.summary).toContain("+1 ajouté");
    expect(diff.proposal.summary).toContain("1 modifié");
    expect(diff.proposal.summary).toContain("1 retiré");
  });

  it("supports continuous 1-day and 2-day goal-seeking overlap on planning impact", () => {
    const brief =
      "Lancement de la bêta\n" +
      "Tests du 15 au 22 mai 2027 inclus. Prévoir ensuite deux jours pour préparer le lancement. " +
      "Publication le lendemain de la fin de la préparation. Objectif de sortie le 25 mai 2027. " +
      "La publication doit attendre la fin des tests et de la préparation.";
    const surface = buildBriefPlanSurface({ briefText: brief, sourceId: "b1", sourceTitle: "Brief", sourceVersion: 1, excerptId: "e1", lang: "fr" });
    const msgSource: LocalSource = {
      id: "m1", ownerWorkspaceId: "ws-1", version: 1, kind: "text", title: "QA", availability: "ready", retention: "memory",
      fingerprint: "fp-m1", sizeBytes: 42, addedAt: Date.now(), rawText: "Il faut deux jours de tests en plus.",
    };
    const msgExcerpt: SourceExcerpt = {
      id: "em1", sourceId: "m1", version: 1, label: "QA", anchor: { kind: "text", start: 0, end: 36, quote: "deux jours de tests en plus" },
      text: "Il faut deux jours de tests en plus.", selected: true,
    };
    const prop = buildPlanImpactProposal({
      workspaceId: "ws-1", requestId: "r3", baseRevision: 0, currentCode: surface.code, currentState: surface.initialState,
      source: msgSource, excerpt: msgExcerpt, targetDate: surface.targetDate, appliedFingerprints: [],
    });
    expect(prop?.planAfter?.release).toBe("2027-05-27");
    const oneDay = recomputePlanProposalWithParallel(prop!, surface.code, surface.initialState, true, 1);
    expect(oneDay.planAfter?.release).toBe("2027-05-26");
    expect(oneDay.parallelOption?.overlapDays).toBe(1);
    const twoDays = recomputePlanProposalWithParallel(prop!, surface.code, surface.initialState, true, 2);
    expect(twoDays.planAfter?.release).toBe("2027-05-25");
    expect(twoDays.parallelOption?.overlapDays).toBe(2);
  });
});

const sessionHeaders = ["Activité", "Durée en minutes", "Statut"];

function activityRefresh(rows: string[][], options?: { lostSource?: boolean; saved?: Record<string, unknown> }) {
  const first = csvSource("v1", "seances-v1.csv", sessionHeaders, [
    ["Mobilité", "10", "Terminé"], ["Endurance", "25", "À faire"], ["Repos", "0", "À faire"],
  ]);
  const initial = analyzeSourcesForWorkspace({ workspaceId: "ws-1", requestId: "initial", sources: [first.source], excerpts: [first.excerpt] });
  if (initial.mode !== "create" || initial.domain !== "activity") throw new Error("initial activity was not created");
  const next = csvSource("v2", "seances-v2.csv", sessionHeaders, rows);
  const state = { ...initial.surface.initialState, ...options?.saved };
  return buildLivingCsvDiffProposal({
    workspaceId: "ws-1", requestId: "refresh", baseRevision: 0, currentCode: initial.surface.code,
    currentState: state, domain: "activity", previousCsv: options?.lostSource ? undefined : first.source,
    previousCols: first.excerpt.includedColumns!, incomingCsv: next.source,
    incomingCols: next.excerpt.includedColumns!, excerpt: next.excerpt, lang: "fr", appliedFingerprints: [],
  });
}

describe("Activity refresh keeps personal progress", () => {
  const choices = { customItems: [{ id: "custom-1", label: "Ma note d’exercice", checked: true }], renamed: { endurance: "Endurance maison" } };
  const board = { value: choices, componentType: "ChecklistBoard" };
  const saved = { $goalMin: 120, $a0: false, $a1: true, "checklist:Séances": board };

  it("carries checked and unchecked choices by unique label, not CSV order; keeps the objective and an added item", () => {
    const proposal = activityRefresh([
      ["Endurance", "25", "À faire"], ["Respiration", "5", "À faire"], ["Mobilité", "10", "Terminé"], ["Repos", "0", "À faire"],
    ], { saved });
    expect(proposal?.summary).toBe("+1 ajouté");
    expect(proposal?.stateChanges).toMatchObject({
      $goalMin: 120, $a0: true, $a1: false, $a2: false, $a3: false,
      "checklist:Séances": board,
    });
    expect(proposal?.nextCode).toMatch(/SliderControl\("goal-min".*\u0024goalMin, 10, 120, 5/);
    expect(proposal?.addedProvenance.find(e => e.refId === "activity:done")?.valueDisplay).toBe("25 min");
  });

  it("compares an incoming file to a reopened program even when the original file is detached", () => {
    const proposal = activityRefresh([
      ["Mobilité", "10", "Terminé"], ["Endurance", "30", "À faire"], ["Repos", "0", "À faire"], ["Respiration", "5", "À faire"],
    ], { lostSource: true, saved });
    expect(proposal?.summary).toContain("+1 ajouté");
    expect(proposal?.stateChanges).toMatchObject({ $goalMin: 120, $a1: true });
    expect(proposal?.nextCode).toContain("Respiration");
  });

  it("refuses a duplicate identity rather than guessing which duplicate is the edited one", () => {
    expect(activityRefresh([
      ["Mobilité", "10", "Terminé"], ["Endurance", "25", "À faire"], ["endurance", "5", "À faire"], ["Repos", "0", "À faire"],
    ], { saved })).toBeNull();
  });

  it("does not silently delete an activity with personal changes from a new file", () => {
    expect(activityRefresh([
      ["Mobilité", "10", "Terminé"], ["Repos", "0", "À faire"], ["Respiration", "5", "À faire"],
    ], { saved })).toBeNull();
  });
});
