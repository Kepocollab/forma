import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { appendOffer } from "@/context/impact/appendOffer";
import { readQuotes } from "@/context/impact/quoteModel";
import { buildQuotesSurface } from "@/context/impact/quoteProgram";
import { decideQuote } from "@/context/impact/quoteReply";
import { parseQuotesTable } from "@/context/impact/quotesMath";
import { quoteViewProvenance } from "@/context/impact/quoteViewProvenance";
import { FormaHostContext, type HostImpactBridge } from "@/openui/hostContext";
import { QuotePanel } from "./QuotePanel";

const noop = () => undefined;
function render(code: string, state: Record<string, unknown>) {
  const ctx: HostImpactBridge = {
    proposal: null, sourcesCount: 1, previewImpact: noop, toggleParallel: noop, applyImpact: noop, revertImpact: noop,
    keepAsPlanB: noop, undoAppliedImpact: noop, recalculateImpact: noop, resolveAmbiguity: noop,
    canUndoApplied: false, lastAppliedProposal: null, openSource: noop, inspectProvenance: noop,
    provenanceByRef: {}, correctQuote: () => true, onAddUpdate: noop,
  };
  const model = readQuotes(code, state)!;
  const verdict = decideQuote(model);
  const fr = model.book.lang === "fr";
  const display = verdict.winner?.name ?? (verdict.tied.length ? fr ? "À égalité" : "Tied" : fr ? "Aucun" : "None");
  return renderToStaticMarkup(<FormaHostContext.Provider value={{
    workspaceId: "local", context: ctx, run: null, progress: null, readOnly: false, stop: noop, regenerate: noop,
  }}><QuotePanel model={model} winnerName={display} gap="—" update={noop} saveReply={noop} /></FormaHostContext.Provider>);
}
function single(lang: "fr" | "en", prompt = "") {
  const headers = lang === "fr" ? ["Prestataire", "Prix EUR", "Délai jours"] : ["Supplier", "Price GBP", "Arrival days"];
  const rows = [["Atlas", "100", "3"]];
  return buildQuotesSurface({ table: parseQuotesTable(headers, rows, [0, 1, 2], "sample", "Demo.csv", 1, lang), lang, prompt });
}

describe("a quoting workspace does not claim to rank a sole offer", () => {
  it.each([
    ["fr", "Une seule offre", "Ajouter une offre", "Corriger Atlas", "Copier l’offre"],
    ["en", "Only one offer", "Add offer", "Edit Atlas", "Copy offer"],
  ] as const)("presents the price and correction, not a winning rank in %s", (lang, title, add, edit, copy) => {
    const { code, initialState } = single(lang);
    const html = render(code, initialState);
    expect(html).toContain(title);
    expect(html).toContain(add);
    expect(html).toContain(edit);
    expect(html).toContain(copy);
    expect(html).toContain("100");
    expect(html).not.toMatch(/Prix le plus bas|Lowest price|Best fit|Retenue<\/small>|Écart au 2e|Gap to 2nd/);
    expect(html).not.toMatch(/class="fq-grid fq-row"[^>]+data-selected="true"/u);
    expect(decideQuote(readQuotes(code, initialState)!).winner?.name).toBe("Atlas");
  });

  it("restores the normal ranking after an added second offer and returns to the single view when undone", () => {
    const { code, initialState } = single("fr");
    const next = appendOffer(code, initialState, "Nova", { $q1_0: 9000, $lead1: 3 })!;
    expect(next).toBeTruthy();
    const html = render(next.code, next.stateChanges);
    expect(html).toContain("Prix le plus bas selon tes critères");
    expect(html).toContain("Nova");
    expect(html).toContain("Copier le comparatif");
    expect(html).toMatch(/class="fq-grid fq-row"[^>]+data-selected="true"/u);
    expect(render(code, initialState)).toContain("Une seule offre");
  });

  it("shows an honest tie after the second matching offer, never treating it as a single offer", () => {
    const { code, initialState } = single("en");
    const next = appendOffer(code, initialState, "Nova", { $q1_0: 10000, $lead1: 3 })!;
    const html = render(next.code, next.stateChanges);
    expect(html).toContain("Same price and delivery");
    expect(html).not.toContain("Only one offer");
    expect(html).not.toMatch(/class="fq-grid fq-row"[^>]+data-selected="true"/u);
  });

  it("keeps the received price visible when the sole offer fails the explicit budget", () => {
    const { code, initialState } = single("en", "Budget £90.");
    const model = readQuotes(code, initialState)!;
    expect(decideQuote(model).winner).toBeNull();
    const html = render(code, initialState);
    expect(html).toContain("Only one offer");
    expect(html).toContain("Over budget");
    expect(html).toContain("£100");
    expect(html).not.toMatch(/Lowest price|Best fit/);
  });

  it("shows the actual origin and total, not a minimum or price gap where there is no second offer", () => {
    const { code, initialState } = single("fr");
    const model = readQuotes(code, initialState)!;
    const offered = quoteViewProvenance("quotes:winner", model);
    const total = quoteViewProvenance("quotes:best", model);
    expect(offered).toMatchObject({ label: "Offre reçue", valueDisplay: "Atlas" });
    expect(offered?.formula).toBeUndefined();
    expect(total).toMatchObject({ label: "Total de l’offre", formula: "Prix EUR" });
    expect(quoteViewProvenance("quotes:gap", model)).toBeUndefined();
  });
});

