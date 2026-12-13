import { describe, expect, it } from "vitest";
import { parseCsvText, readCsvSource } from "@/context/sources/csvReader";
import { createPastedTextSource } from "@/context/sources";
import { createWorkspaceMentionSource } from "@/context/sources/workspaceMention";
import { editExcerptTextInList } from "@/hooks/contextWorkspaceHelpers";
import { buildApprovedRemotePayload, buildRemoteConsentRequest } from "./privacyGate";

const base = { workspaceId: "draft", destination: "OpenUI", actionLabel: "Generate", prompt: "Compare" };

describe("Sending exactly the approved text and no local labels", () => {
  it("does not reintroduce a removed first line through the original pasted label", () => {
    const { source, excerpts } = createPastedTextSource({ ownerWorkspaceId: "draft", rawText: "CANARY_PRIVATE details kept only on this device." });
    const updated = editExcerptTextInList(excerpts, excerpts[0]!.id, "Public");
    const request = buildRemoteConsentRequest({ ...base, sources: [source], excerpts: updated });
    expect(buildApprovedRemotePayload(request)).toBe("Compare\n\nPublic");
  });
  it("does not reattach the workspace title after unchecking it", () => {
    const targetWorkspace = {
      id: "ws-2", title: "CANARY_WORKSPACE", scenarioId: "test", state: {}, patchCount: 0, updatedAt: 0, code: "",
    };
    const { source, excerpts } = createWorkspaceMentionSource({
      ownerWorkspaceId: "draft", targetWorkspace, targetRevision: 1,
      selectedFields: { Titre: targetWorkspace.title, Résultat: "12 h" },
    });
    const request = buildRemoteConsentRequest({ ...base, sources: [source], excerpts });
    request.items[1]!.included = false;
    expect(buildApprovedRemotePayload(request)).toBe("Compare\n\nRésultat: 12 h");
  });
  it("keeps a decimal, a quoted name and a multiline entry in their exact columns", () => {
    const rawText = 'libellé;quantité;secret\n"Reste, \"\"modele\"\"\nbleu";12,5;EXCLU-42';
    const { source, excerpts } = readCsvSource({ ownerWorkspaceId:"draft", title:"stocks.csv", sizeBytes:100, rawText });
    const req = buildRemoteConsentRequest({ ...base, prompt:"", sources:[source], excerpts });
    const text = buildApprovedRemotePayload(req);
    expect(text).not.toContain("EXCLU");
    expect(parseCsvText(text).rows[0]).toEqual(['Reste, "modele"\nbleu', '12,5']);
  });
  it("never copies raw CSV text when column selection is missing or empty", () => {
    const { source, excerpts } = readCsvSource({ ownerWorkspaceId:"draft", title:"stocks.csv", sizeBytes:90, rawText:"name;secret\nLoup;EXCLU-510" });
    for (const includedColumns of [undefined, [], [2], [-1]]) {
      const ambiguous = { ...excerpts[0]!, text:"EXCLU-510", includedColumns };
      const req = buildRemoteConsentRequest({ ...base, prompt:"", sources:[source], excerpts:[ambiguous] });
      expect(req.items).toEqual([]);
      expect(buildApprovedRemotePayload(req)).toBe("");
    }
  });
  it("drops orphan excerpts and never sends a prompt missing from the manifest", () => {
    const { excerpts } = createPastedTextSource({ ownerWorkspaceId: "draft", rawText: "CANARY_ORPHAN" });
    const request = buildRemoteConsentRequest({ ...base, sources: [], excerpts, prompt: "" });
    expect(buildApprovedRemotePayload(request)).toBe("");
  });
});
