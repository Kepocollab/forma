import { describe, expect, it } from "vitest";
import { readCsvSource } from "@/context/sources/csvReader";
import { createPastedTextSource } from "@/context/sources";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { analyzeSourcesForWorkspace } from "./sourceDispatcher";
import { buildQuotesSurface, computeQuotesRanking, parseCentsStrict, parseQuotesTable } from "./quotesEngine";

const headers = ["Prestataire", "Impression EUR", "Livraison EUR", "Délai jours"];
const rows = [["Nova", "210", "20", "6"], ["Atlas", "245", "0", "3"], ["Orbe", "216", "15", "4"]];
const prose = [
  "Nova : 210 € pour 300 affiches, 20 € de livraison. Délai de 6 jours.",
  "Atlas : 245 € pour le même tirage, livraison incluse. Délai de 3 jours.",
  "Orbe : 216 € pour le même tirage, 15 € de livraison. Délai de 4 jours.",
].join("\n\n");
const table = (h = headers, r = rows) => parseQuotesTable(h, r, h.map((_, i) => i), "orig", "Offers.csv", 1, "fr");
const message = (rawText: string) => createPastedTextSource({ ownerWorkspaceId: "draft", rawText });
const csv = (rawText: string) => readCsvSource({ ownerWorkspaceId: "draft", title: "Test", rawText, sizeBytes: rawText.length });
const request = { workspaceId: "draft", requestId: "rq" };
const prompt = "Je dois recevoir 300 affiches en 4 jours maximum. Qui est le moins cher, livraison comprise ?";
const surface = (text = prompt) => buildQuotesSurface({ table: table(), lang: "fr", prompt: text });
const followUp = (text: string, previous = surface()) => {
  const { source, excerpts } = message(text);
  return analyzeSourcesForWorkspace({
    ...request, currentCode: previous.code, currentState: previous.initialState,
    sources: [source], excerpts, incomingSourceId: source.id,
  });
};

describe("A usable quote decision, independent of order and input format", () => {
  it.each([
    ["en 4 jours maximum", 4, false, "Orbe"], ["sous 4 jours", 4, false, "Orbe"],
    ["en 3 jours maximum", 3, false, "Atlas"], ["en moins de 4 jours", 4, true, "Atlas"],
    ["sous 2 jours", 2, false, null], ["sous quatre jours", 4, false, "Orbe"],
    ["under 4 days", 4, true, "Atlas"], ["within 4 days", 4, false, "Orbe"],
    ["< 4 days", 4, true, "Atlas"], ["4 days or less", 4, false, "Orbe"],
  ] as const)("understands %s", (text, max, strict, expected) => {
    const { initialState, code, provenance } = surface(text);
    expect(initialState.$filterDelay).toBe(true);
    expect(initialState.$maxDays).toBe(max);
    expect(initialState.$strictDays).toBe(strict);
    expect(provenance.find((p) => p.refId === "quotes:winner")?.valueDisplay).toBe(expected ?? "Aucun");
    expect(validateOpenUiProgram(code).errors).toEqual([]);
  });

  it("applies the budget before ranking, with no silent relaxation", () => {
    const limited = surface("300 affiches sous 4 jours, budget 230,99 €");
    expect(limited.initialState.$budgetCents).toBe(23099);
    expect(limited.provenance.find((p) => p.refId === "quotes:winner")?.valueDisplay).toBe("Aucun");
    expect(surface("le moins cher").initialState.$filterDelay).toBe(false);
  });

  it("does not turn a missing date, departure time, quantity or tax rate into a price", () => {
    const parsed = table(["Nom", "Quantité", "Prix EUR", "Délai", "TVA %"], [["Lune", "100", "9", "?", "20"], ["Soleil", "100", "10", "4", "20"]]);
    expect(parsed.offers.map((o) => o.totalCents)).toEqual([900, 1000]);
    expect(computeQuotesRanking(parsed.offers, true, 4).winner?.name).toBe("Soleil");
    const shipping = table(["Nom", "Prix EUR", "Expédition (jours)"], [["Soleil", "10", "2"]]);
    expect(shipping.offers[0]?.deliveryDays).toBeNull();
    expect(buildQuotesSurface({ table: shipping, prompt, lang: "fr" }).initialState.$filterDelay).toBe(true);
    expect(parseCentsStrict("1,2,3")).toBeNull();
    expect(parseCentsStrict("1.234,567")).toBeNull();
  });

  it("handles unknown and tied totals without a row-order winner", () => {
    const parsed = table(headers, [["North", "", "2", "3"], ["West", "12", "0", "4"], ["East", "10", "2", "4"]]);
    for (const offers of [parsed.offers, [...parsed.offers].reverse()]) {
      const ranking = computeQuotesRanking(offers, true, 4);
      expect(ranking.winner).toBeNull();
      expect(ranking.eligible.map((offer) => offer.name)).toEqual(["East", "West"]);
    }
  });

  it.each([prose, prose.split("\n\n").reverse().join("\n")])("extracts selected messages before planning", (text) => {
    const { source, excerpts } = message(text + "\n\nNote interne à exclure : Kappa 1 € livraison incluse sous 1 jour.");
    const result = analyzeSourcesForWorkspace({ ...request, prompt, sources: [source], excerpts });
    expect(result.domain).toBe("quotes");
    if (result.mode !== "create" || result.domain !== "quotes") throw new Error("Missing quotes");
    expect(result.surface.code).not.toContain("Kappa");
    expect(result.surface.table.offers).toHaveLength(3);
    expect(result.surface.provenance.find((p) => p.refId === "quotes:winner")?.valueDisplay).toBe("Orbe");
    expect(result.surface.provenance.find((p) => p.refId === "quotes:delay:orbe")?.sourceId).toBe(source.id);
  });

  it("handles English prose, freight and uncertain arrival separately", () => {
    const { source, excerpts } = message("Mercury: $50 plus $5 shipping, ships in 2 days.\nVenus: $60 shipping included. Delivered in 4 days.");
    const result = analyzeSourcesForWorkspace({ ...request, prompt: "Receive within four days", sources: [source], excerpts });
    expect(result.domain).toBe("quotes");
    if (result.mode !== "create" || result.domain !== "quotes") throw new Error("Missing quotes");
    expect(result.surface.table.currency).toBe("$");
    expect(result.surface.table.offers.map((o) => [o.totalCents, o.deliveryDays])).toEqual([[5500, null], [6000, 4]]);
    expect(result.surface.provenance.find((p) => p.refId === "quotes:winner")?.valueDisplay).toBe("Venus");
  });

  it("keeps a deadline and previous values on reopen without retaining the source", () => {
    const result = followUp("Orbe vient de confirmer cinq jours de délai au lieu de quatre.");
    expect(result.mode).toBe("impact");
    if (result.mode !== "impact") throw new Error("Missing preview");
    expect(result.proposal.quotesBefore?.winner).toBe("Orbe");
    expect(result.proposal.quotesAfter?.winner).toBe("Atlas");
    expect(result.proposal.summary).toContain("14");
    const next = surface();
    Object.assign(next.initialState, result.proposal.stateChanges);
    const same = followUp("Le délai de Orbe passe à 5 jours.", next);
    expect(same.mode === "impact" && same.proposal.status).toBe("applied");
  });

  it("preserves constraints on CSV refresh and uses the latest chosen values", () => {
    const { source, excerpts } = csv([headers, ...rows.map((r) => r[0] === "Orbe" ? ["Orbe", "216", "15", "5"] : r)].map((r) => r.join(";")).join("\n"));
    const prev = surface();
    const result = analyzeSourcesForWorkspace({ ...request, sources: [source], excerpts, incomingSourceId: source.id, currentCode: prev.code, currentState: prev.initialState });
    expect(result.mode).toBe("impact");
    if (result.mode !== "impact") throw new Error("Missing update");
    expect(result.proposal.quotesAfter?.winner).toBe("Atlas");
    expect(result.proposal.stateChanges.$maxDays).toBe(4);
  });

  it("does not rank unrelated counts or restore an excluded column", () => {
    const { source, excerpts } = csv("Mois;Visites\nMai;20\nJuin;18");
    expect(analyzeSourcesForWorkspace({ ...request, sources: [source], excerpts }).mode).toBe("generic");
    const off = csv("Offre;Prix;Délais\nA;1;2\nB;2;3");
    expect(analyzeSourcesForWorkspace({ ...request, sources: [off.source], excerpts: off.excerpts.map((e) => ({ ...e, includedColumns: [] })) }).mode).toBe("generic");
  });
});
