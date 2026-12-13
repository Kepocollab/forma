import { describe, expect, it } from "vitest";
import { createPastedTextSource, readCsvSource, updateCsvSelectedColumns } from "@/context/sources";
import { sanitizeRecordForStorage } from "@/context/sources/contextDb";
import { buildApprovedRemotePayload, buildRemoteConsentRequest } from "@/context/impact/privacyGate";
import { approvedContext } from "./approvedContext";

function arrange() {
  const rawText='secret;id;quantité;n° interne\nCANARI-PAS-POUR-IA;"Nom, composé";12,50;SECRET-1\nCANARI-DISCRET;B;;SECRET-2';
  const file=readCsvSource({ ownerWorkspaceId:"draft", title:"CANARI-TITRE.csv", sizeBytes:130, rawText });
  const csv=updateCsvSelectedColumns(file.source,file.excerpts[0]!,[1,2]);
  const note=createPastedTextSource({ ownerWorkspaceId:"draft", rawText:"CANARI-ANCIEN-EXTRAIT" });
  const cited={ ...note.excerpts[0]!, text:"Vérifier la ligne B" };
  const sources=[file.source,note.source], excerpts=[csv,cited];
  const request=buildRemoteConsentRequest({workspaceId:"draft",prompt:"Vérifie les entrées",actionLabel:"Envoyer",
    destination:"Fictional",sources,excerpts});
  return { sources,excerpts,request,file,cited,csv };
}

describe("a generated workspace can inspect only the excerpts it actually used", () => {
  it("keeps the selected CSV fields and the revised text, not the file, title or original note", () => {
    const {sources,excerpts,request,file}=arrange();
    const rec=approvedContext("ws-real",request,sources,excerpts,"fr");
    expect(rec?.workspaceId).toBe("ws-real");
    expect(rec?.sources.length).toBe(2);
    expect(rec?.hasPrivateSources).toBe(true);
    expect(rec?.sources[0]).toMatchObject({ownerWorkspaceId:"ws-real", fingerprint:file.source.fingerprint, retention:"memory",
      kind:"csv", csvHeaders:["id","quantité"], csvRows:[["Nom, composé","12,50"],["B",""]]});
    expect(JSON.stringify(rec)).not.toMatch(/CANARI|SECRET-/);
    expect(rec?.sources[1]?.rawText).toBe("Vérifier la ligne B");
    const subsequent=buildRemoteConsentRequest({...request,prompt:"", sources:rec!.sources,excerpts:rec!.excerpts});
    expect(buildApprovedRemotePayload(subsequent)).toBe(request.items.slice(1).map(item=>item.preview).join("\n\n"));
    expect(file.source.csvHeaders).toEqual(["secret","id","quantité","n° interne"]);
  });
  it("does not recover deselected snippets, even when the prompt is checked", () => {
    const {sources,excerpts,request}=arrange();
    request.items[2]!.included=false;
    const rec=approvedContext("ws-real",request,sources,excerpts,"en");
    expect(rec?.sources.length).toBe(1);
    expect(JSON.stringify(rec)).not.toContain("Vérifier la ligne B");
    request.items[1]!.included=false;
    expect(approvedContext("ws-real",request,sources,excerpts,"en")).toBeUndefined();
  });
  it("after reopening, asks for the original without saving the excerpt unless device retention was chosen", () => {
    const {sources,excerpts,request}=arrange();
    const storage=sanitizeRecordForStorage(approvedContext("ws-real",request,sources,excerpts,"fr")!);
    expect(storage.sources.map(s=>s.availability)).toEqual(["detached","detached"]);
    expect(JSON.stringify(storage)).not.toMatch(/CANARI|SECRET-|Nom, composé|Vérifier la ligne/);
    sources[0]!.retention="device";
    const retained=sanitizeRecordForStorage(approvedContext("ws-real",request,sources,excerpts,"fr")!);
    expect(retained.sources[0]?.csvRows?.[0]).toEqual(["Nom, composé","12,50"]);
    expect(retained.excerpts).toHaveLength(1);
    expect(JSON.stringify(retained)).not.toMatch(/CANARI|SECRET-|Vérifier la ligne/);
  });
  it("a stale or no longer selected source is not attributed to a new space", () => {
    const {sources,excerpts,request}=arrange();
    sources[0]!.availability="detached";
    excerpts[1]!.selected=false;
    expect(approvedContext("ws-new",request,sources,excerpts,"fr")).toBeUndefined();
  });
});
