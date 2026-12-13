import { describe, expect, it } from "vitest";
import { createPastedTextSource } from "@/context/sources";
import { readCsvSource } from "@/context/sources/csvReader";
import { analyzeSourcesForWorkspace } from "./sourceDispatcher";
import { resolveLocalScenario } from "@/engine/scenarios";

const make = { workspaceId: "draft", requestId: "in" };
const studio = "Je dois poster ma démo à 18 h. Il est 15 h. Montage 90 min, sous-titres 30 min, export 25 min, publication 10 min. Je suis en réunion de 16 h à 16 h 30. Est-ce que ça passe ?";
const csv = (rawText: string) => readCsvSource({ ownerWorkspaceId: "draft", title: "Test.csv", rawText, sizeBytes: rawText.length });
const first = csv("Date;Libellé;Montant EUR;Catégorie\n01/11/2026;Crèmerie;-40,50;Courses\n11/11/2026;Métro;-20;Transport\n12/11/2026;Remboursement Métro;5;Transport\n15/11/2026;Salaire;1200;Revenu");
const second = csv("Date;Libellé;Montant EUR;Catégorie\n01/12/2026;Crèmerie;-44,50;Courses\n04/12/2026;Métro;-25;Transport");
describe("Tools persist the work, including approved updates", () => {
  it("recognises the same day plan as prompt or as source", () => {
    const text = createPastedTextSource({ ownerWorkspaceId: "draft", rawText: studio });
    for (const data of [{ sources: [], excerpts: [], prompt: studio }, { sources: [text.source], excerpts: text.excerpts }]) {
      const result = analyzeSourcesForWorkspace({ ...make, ...data });
      expect(result.domain).toBe("day");
      if (result.mode !== "create" || result.domain !== "day") throw new Error("Missing day");
      expect(result.surface.initialState.$dayDeadline).toBe("18:00");
    }
  });

  it("takes a pasted offer comparison through the same local route as a file", () => {
    const prompt = "Qui livre sous 4 jours ? Nova : 210 € + 20 € de livraison. Délai de 6 jours. Atlas : 245 €, livraison incluse. Délai de 3 jours. Orbe : 216 € + 15 € de livraison. Délai de 4 jours.";
    const result = analyzeSourcesForWorkspace({ ...make, prompt, sources: [], excerpts: [] });
    expect(result.domain).toBe("quotes");
    if (result.mode !== "create" || result.domain !== "quotes") throw new Error("No quotes");
    expect(result.surface.table.offers).toHaveLength(3);
    expect(result.surface.provenance.find((p) => p.refId === "quotes:winner")?.valueDisplay).toBe("Orbe");
  });

  it.each([
    "Audit my recurring subscriptions: €500 per month, cap €380",
    "Réduis mes abonnements : 500 € par mois ; plafond 380 €",
  ])("does not mistake a spending baseline and limit for two vendors: %s", prompt => {
    const result = analyzeSourcesForWorkspace({ ...make, prompt, sources: [], excerpts: [] });
    expect(result.domain).toBe("generic");
    const plan = resolveLocalScenario({ prompt });
    expect(plan.id).toBe("subscriptions");
    expect(plan.code).toContain("$monthlyBurn = 500");
    expect(plan.code).toContain("$cap = 380");
  });

  it("opens a statement and merges next month, keeping labels out of state and code", () => {
    const result = analyzeSourcesForWorkspace({ ...make, prompt: "Mon budget est de 100 € par mois", sources: [first.source], excerpts: first.excerpts });
    expect(result.domain).toBe("ledger");
    if (result.mode !== "create" || result.domain !== "ledger") throw new Error("Missing ledger");
    expect(result.surface.initialState.$ledgerBudget).toBe(10000);
    expect(JSON.stringify(result.surface)).not.toContain("Crèmerie");
    const update = analyzeSourcesForWorkspace({
      ...make, sources: [second.source], excerpts: second.excerpts, incomingSourceId: second.source.id,
      currentCode: result.surface.code, currentState: result.surface.initialState,
    });
    expect(update.mode).toBe("impact");
    if (update.mode !== "impact") throw new Error("Missing update");
    expect(update.proposal.summary).toContain("69,50");
    expect(update.proposal.summary).toContain("14");
    expect(update.proposal.stateChanges.$ledgerBudget).toBe(10000);
    expect(JSON.stringify(update.proposal)).not.toMatch(/Crèmerie|Métro/);
    const repeated = analyzeSourcesForWorkspace({
      ...make, sources: [second.source], excerpts: second.excerpts, incomingSourceId: second.source.id,
      currentCode: result.surface.code, currentState: update.proposal.stateChanges,
    });
    expect(repeated).toMatchObject({ mode: "impact", proposal: { status: "applied", stateChanges: {} } });
  });

  it("never routes an invalid statement to generic quotes or an external provider", () => {
    const broken = csv("Date;Libellé;Montant EUR\n01/12/2026;X;?");
    const result = analyzeSourcesForWorkspace({ ...make, sources: [broken.source], excerpts: broken.excerpts });
    expect(result.mode).toBe("attention");
    expect(result.domain).toBe("ledger");
  });
});
