import { describe, expect, it } from "vitest";
import { readCsvSource } from "@/context/sources/csvReader";
import { buildQuotesSurface, parseQuotesTable } from "@/context/impact/quotesEngine";
import { buildDayProgram } from "@/day/program";
import { buildLedgerProgram } from "@/ledger/program";
import { listWorkspaceFacts } from "@/context/sources/visibleFacts";
import { buildMarkdownExport } from "./exportSurface";
import { universalInstant } from "./universalInstant";
import { compareWorkspaces } from "./workspaceComparison";
import { capWorkspaces, type SavedWorkspace } from "./workspaceStore";
import { deriveWorkspaceVerdict } from "./workspaceVerdict";

function saved(id: string, program: { code: string; title: string; initialState?: Record<string, unknown> }): SavedWorkspace {
  return { id, scenarioId: id, title: program.title, code: program.code, state: program.initialState ?? {}, localOnly: true, patchCount: 0, updatedAt: 1 };
}
function quotes() {
  const table = parseQuotesTable(["Prestataire", "Prix EUR", "Livraison EUR", "Délai jours"], [
    ["Nova", "210", "20", "6"], ["Atlas", "245", "0", "3"], ["Orbe", "216", "15", "4"],
  ], [0, 1, 2, 3], "sensitive-ref", "secret.csv", 1, "fr");
  const item = saved("quotes", buildQuotesSurface({ table, lang: "fr", prompt: "300 affiches en 4 jours maximum" }));
  item.state.$quoteReply = JSON.stringify({ text: "private-message", edited: true });
  return item;
}

describe("Useful summaries without raw local data", () => {
  it("uses the current eligibility filters, hides the draft and keeps clean source fields out of mentions", () => {
    const a = quotes();
    expect(deriveWorkspaceVerdict(a).headline.replace(/\s+/g, " ")).toContain("Orbe · 231 € · 4 j");
    const b = { ...a, state: { ...a.state, $maxDays: 3 } };
    expect(deriveWorkspaceVerdict(b).headline.replace(/\s+/g, " ")).toContain("Atlas · 245 € · 3 j");
    const compare = compareWorkspaces(a, b);
    expect(compare.rows.some(r => r.differs && r.left.includes("4 j") && r.right.includes("3 j"))).toBe(true);
    expect(compare.delta).toBe(14);
    const md = buildMarkdownExport(b).replace(/\s+/g, " ");
    expect(md).toContain("Atlas · 245 € · 3 j");
    expect(md).toContain("230 €");
    expect(JSON.stringify([md, compare, listWorkspaceFacts(a, "fr")])).not.toMatch(/sensitive-ref|quoteBook|Quote book|private-message|quoteReply|q0_0/);
  });
  it("reduces bank data to a month, category totals and budget", () => {
    const rawText = "Date;Libellé;Montant EUR;Catégorie\n01/11/2026;SecretVendor;-40,50;Courses\n11/11/2026;Metro;-20;Transport";
    const { source, excerpts } = readCsvSource({ ownerWorkspaceId: "draft", title: "Test", rawText, sizeBytes: rawText.length });
    const a = saved("ledger", buildLedgerProgram(source, excerpts, "Mon budget est de 100 € par mois")!);
    expect(deriveWorkspaceVerdict(a).headline.replace(/\s+/g, " ")).toContain("60,50");
    const md = buildMarkdownExport(a);
    expect(md).toContain("Courses");
    expect(md).toContain("39,50");
    expect(JSON.stringify([md, listWorkspaceFacts(a, "fr"), compareWorkspaces(a, a)])).not.toMatch(/SecretVendor|ledgerRules|Ledger rules|sourceId|merchant|ledgerMonth/);
  });
  it("preserves the actual day schedule, including blocked time, and no serialized task lists", () => {
    const a = saved("day", buildDayProgram("Je dois poster ma démo à 18 h. Il est 15 h. Montage 90 min, sous-titres 30 min, export 25 min, publication 10 min. Je suis en réunion de 16 h à 16 h 30. Est-ce que ça passe ?")!);
    const md = buildMarkdownExport(a);
    expect(md).toContain("Fin 18:05 · 5 min de retard");
    expect(md).toContain("16:30");
    expect(md).not.toMatch(/Day tasks|dayTasks|Day busy|dayBusy/);
    expect(deriveWorkspaceVerdict(a).pill).toContain("18:05");
  });
  it("keeps a comparison awaiting data unranked on home, compare and export", () => {
    const a = saved("universal-compare", universalInstant("Compare Nova vs Atlas for video editing")!);
    expect(deriveWorkspaceVerdict(a).pill).toBe("Incomplete");
    expect(buildMarkdownExport(a)).toContain("export");
    expect(JSON.stringify(compareWorkspaces(a, a))).not.toContain("$evidence");
  });
  it("keeps local decisions and locked plans when the starter history rolls over", () => {
    const a = quotes();
    const list = Array.from({ length: 16 }, (_, i) => ({ ...a, localOnly: false, id: String(i), updatedAt: 2 + i }));
    const locked = { ...a, id: "kept", localOnly: false, status: "locked" as const };
    const kept = capWorkspaces([a, locked, ...list]);
    expect(kept).toContain(a);
    expect(kept).toContain(locked);
    expect(kept).toContain(list.at(-1));
  });
});
