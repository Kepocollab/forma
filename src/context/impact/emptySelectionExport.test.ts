import { describe, expect, it } from "vitest";
import { readCsvSource, updateCsvSelectedColumns } from "@/context/sources";
import { emptyContextRecord } from "@/hooks/contextWorkspaceHelpers";
import { exportWorkspaceBundle } from "@/hooks/sessionExports";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { checkExportSafety } from "./privacyGate";

async function exportBrief(title: string) {
  const rawText = "Libellé;Montant;Référence\nPapier;1500;CANARI-REATTACHE-421";
  const { source, excerpts } = readCsvSource({ ownerWorkspaceId: "a", title: "Pièce de test", rawText, sizeBytes: rawText.length });
  const selected = updateCsvSelectedColumns(source, excerpts[0]!, []);
  expect(selected).toMatchObject({ includedColumns: [], text: "", selected: false });
  const record = { ...emptyContextRecord("a"), sources: [source], excerpts: [selected], hasPrivateSources: true };
  const ws: SavedWorkspace = { id: "a", title, scenarioId: "custom", code: 'root = Surface([head])\nhead = SurfaceHeader("Résumé")',
    state: {}, patchCount: 0, updatedAt: 0, localOnly: true };
  const announced: string[] = [];
  let sentToGuard = "";
  await exportWorkspaceBundle(ws, "download-markdown", (_id, _kind, content) => {
    sentToGuard = content;
    const check = checkExportSafety({ content, record });
    return { allowed: check.allowed, notice: check.blockedReason };
  }, text => announced.push(text));
  return { sentToGuard, announced };
}

describe("Exports when every CSV column is excluded", () => {
  it("blocks a distinctive excluded value in the actual Markdown brief before a download is offered", async () => {
    const result = await exportBrief("Résultat CANARI-REATTACHE-421");
    expect(result.sentToGuard).toContain("CANARI-REATTACHE-421");
    expect(result.announced.join(" ")).toContain("Export bloqué");
    expect(result.announced.join(" ")).not.toContain("Exported");
  });

  it("does not block amounts or ordinary words that might also occur independently", async () => {
    const result = await exportBrief("Montant Papier 1500");
    expect(result.announced.join(" ")).toContain("Exported");
  });
});
