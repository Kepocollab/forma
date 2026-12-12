import { describe, expect, it } from "vitest";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { buildQuotesSurface, parseQuotesTable } from "./quotesEngine";
import { readQuotes, quoteSummary } from "./quoteModel";
import { appendOffer } from "./appendOffer";

const table = parseQuotesTable(["Offre", "Prix EUR", "Livraison EUR", "Délai jours"], [
  ["Nord", "225", "6", "4"], ["Est", "245", "0", "3"],
], [0, 1, 2, 3], "original", "devis.csv", 1, "fr");
const { code, initialState } = buildQuotesSurface({ table, lang: "fr", prompt: "300 affiches en 4 jours maximum" });
const state = { ...initialState, $quoteReply: "TEXTE-PRIVÉ", $q0_0: 22942 };
const values = { $q2_0: 20990, $q2_1: 1200, $lead2: 3 };

describe("Add a new offer after deciding", () => {
  it("uses the current corrected price and deadline, preserves the draft and marks the manual facts", () => {
    const next = appendOffer(code, state, "Atelier Sud", values)!;
    expect(validateOpenUiProgram(next.code).ok).toBe(true);
    expect(next.code).not.toContain("TEXTE-PRIVÉ");
    const model = readQuotes(next.code, next.stateChanges)!;
    expect(model.reply).toBe("TEXTE-PRIVÉ");
    expect(model.table.offers[0]?.totalCents).toBe(23542);
    expect(model.limits.maxDays).toBe(4);
    expect(model.table.offers).toHaveLength(3);
    expect(quoteSummary(model)).toContain("Atelier Sud");
    expect(next.entries.filter(e => e.origin === "user")).toHaveLength(3);
    expect(next.entries.some(e => e.sourceId === "original")).toBe(false);
  });
  it("does not turn a missing delivery fee or day into a free or immediate delivery", () => {
    const incomplete: Record<string, number>[] = [{ $q2_0: 1, $lead2: 1 }, { $q2_0: 2, $q2_1: 0 }];
    for (const partial of incomplete) {
      const next = appendOffer(code, state, "Sud", partial)!;
      expect(quoteSummary(readQuotes(next.code, next.stateChanges)!)).toContain("Nord");
    }
  });
  it("rejects duplicate names, malformed values, other rows, and empty input", () => {
    expect(appendOffer(code, state, "nôrd ", values)).toBeNull();
    expect(appendOffer(code, state, "   ", values)).toBeNull();
    expect(appendOffer(code, state, "Sud", { ...values, $q0_0: 1 })).toBeNull();
    expect(appendOffer(code, state, "Sud", { ...values, $q2_0: -20 })).toBeNull();
    expect(appendOffer(code, state, "Sud", {})).toBeNull();
  });
});
