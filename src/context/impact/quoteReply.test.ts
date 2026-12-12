import { describe, expect, it } from "vitest";
import { parseQuotesTable } from "./quotesMath";
import { buildQuotesSurface } from "./quoteProgram";
import { readQuotes } from "./quoteModel";
import { decideQuote, quoteDraft, readDraft } from "./quoteReply";

function model() {
  const table = parseQuotesTable(["Offre", "Prix EUR", "Livraison EUR", "Délai jours"], [
    ["Cap", "210", "20", "6"], ["Flux", "245", "0", "3"], ["Linéa", "216", "15", "4"],
  ], [0, 1, 2, 3], "s", "A", 1, "fr");
  const surface = buildQuotesSurface({ table, prompt: "Je dois recevoir 300 affiches en 4 jours maximum.", lang: "fr" });
  return readQuotes(surface.code)!;
}

describe("A decision leads to action", () => {
  it("finds the price of earlier delivery, preserving all vendor promises", () => {
    const m = model();
    const before = JSON.stringify(m);
    const decision = decideQuote(m);
    expect(decision.winner?.name).toBe("Linéa");
    expect(decision.faster?.name).toBe("Flux");
    expect(decision.extra).toBe(1400);
    expect(decision.earlierDays).toBe(1);
    expect(JSON.stringify(m)).toBe(before);
    const trial = decideQuote({ ...m, limits: { ...m.limits, maxDays: 3 } });
    expect(trial.winner?.name).toBe("Flux");
    expect(trial.faster).toBeNull();
    expect(decideQuote(m).winner?.name).toBe("Linéa");
  });

  it("drafts a real question, never invents a delivery date and preserves stale personal edits", () => {
    const m = model();
    const original = quoteDraft(m);
    expect(original?.text.replace(/\s+/g, " ")).toBe("Bonjour, pouvez-vous confirmer la réception des 300 affiches sous quatre jours pour 231 € au total, livraison comprise ?");
    const next = quoteDraft({ ...m, limits: { ...m.limits, maxDays: 3 } })!;
    const edits = JSON.stringify({ ...original, text: "Notre formule", edited: true });
    expect(readDraft(edits, next)).toMatchObject({ stale: true, text: "Notre formule" });
    expect(readDraft(JSON.stringify(original), next).text).toContain("245");
    expect(readDraft(edits, original)).toMatchObject({ stale: false, text: "Notre formule" });
  });

  it("asks the supplier for missing information without asserting a promise", () => {
    const m = model();
    const uncertain = m.table.offers[1]!;
    uncertain.deliveryDays = null;
    uncertain.dispatchOnly = true;
    const draft = quoteDraft(m, uncertain.id);
    expect(draft?.text).toContain("délai de réception");
    expect(draft?.text).not.toContain("trois jours");
    expect(quoteDraft({ ...m, limits: { ...m.limits, maxDays: 1 } })?.text).toContain("délai de réception");
    expect(quoteDraft({ ...model(), limits: { ...m.limits, maxDays: 1 } })).toBeNull();
  });

  it("keeps unavailable, unpriced or over-budget faster alternatives out of suggestions", () => {
    const m = model();
    m.limits.budgetCents = 23500;
    expect(decideQuote(m).faster).toBeNull();
    m.limits.budgetCents = -1;
    m.table.offers[1]!.unavailable = true;
    expect(decideQuote(m).faster).toBeNull();
    m.table.offers[1]!.unavailable = false;
    m.table.offers[1]!.totalCents = null;
    expect(decideQuote(m).faster).toBeNull();
  });
});
