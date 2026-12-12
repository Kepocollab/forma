import { describe, expect, it } from "vitest";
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
  it("drops orphan excerpts and never sends a prompt missing from the manifest", () => {
    const { excerpts } = createPastedTextSource({ ownerWorkspaceId: "draft", rawText: "CANARY_ORPHAN" });
    const request = buildRemoteConsentRequest({ ...base, sources: [], excerpts, prompt: "" });
    expect(buildApprovedRemotePayload(request)).toBe("");
  });
});
