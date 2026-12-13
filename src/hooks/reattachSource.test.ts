import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SourceReaderContent } from "@/components/context/SourceReaderContent";
import { buildRemoteConsentRequest } from "@/context/impact/privacyGate";
import { describe, expect, it, vi } from "vitest";
import { readCsvSource, readTextSource, type ImportedSourceResult } from "@/context/sources";
import type { LocalSource, NormalizedRect, WorkspaceContextRecord } from "@/context/types";
import { emptyContextRecord } from "./contextWorkspaceHelpers";
import { reattachOriginal } from "./reattachSource";

const text = (rawText: string, ownerWorkspaceId = "a") =>
  readTextSource({ rawText, ownerWorkspaceId, title: "Exemple", kind: "text", sizeBytes: rawText.length });
const csv = "Poste;Montant;Exclu\nPapier;12;CANARI-ISOLE";
const importCsv = () => readCsvSource({ rawText: csv, ownerWorkspaceId: "a", title: "Import", sizeBytes: csv.length });
function detached({ source }: ImportedSourceResult): LocalSource {
  const { rawText: _dropped, csvRows: _rows, csvHeaders: _headers, ...metadata } = source;
  return { ...metadata, availability: "detached" };
}

function fixture(imported = text("Contenu de la pièce jointe. Aucune donnée réelle.")) {
  const old = detached(imported);
  const existing = text("Ce passage appartient à une autre source.");
  let record: WorkspaceContextRecord | undefined = { ...emptyContextRecord("a"), sources: [old, existing.source], excerpts: existing.excerpts };
  let allowed = true;
  const save = vi.fn((next: WorkspaceContextRecord) => { record = next; });
  const read = vi.fn(async (_file: File, _owner: string) => imported);
  const access = { read, save, current: (id: string) => id === "a" ? record : undefined, mayAttach: () => allowed };
  return { record: () => record, change: (next?: WorkspaceContextRecord) => { record = next; }, lock: () => { allowed = false; },
    imported, existing, old, save, read,
    reattach: (sourceId = old.id) => reattachOriginal({ workspaceId: "a", sourceId, file: new File(["synthetic"], "exemple.txt"), ...access }),
  };
}

describe("Reattach the original, not a replacement file", () => {
  it("does not destroy a detached source with a valid but different file or an unreadable one", async () => {
    const f = fixture();
    f.read.mockResolvedValueOnce(text("Autre fichier. Ne pas le coller sur les anciens faits."));
    f.read.mockResolvedValueOnce({ source: { ...f.imported.source, availability: "error", errorMessage: "Fichier de test illisible" }, excerpts: [] });
    f.read.mockRejectedValueOnce(new Error("Cannot read revoked permission"));
    await expect(f.reattach()).resolves.toMatchObject({ status: "different" });
    await expect(f.reattach()).resolves.toMatchObject({ status: "unreadable", detail: "Fichier de test illisible" });
    await expect(f.reattach()).resolves.toMatchObject({ status: "unreadable" });
    expect(f.record()?.sources[0]).toBe(f.old);
    expect(f.save).not.toHaveBeenCalled();
  });

  it("rejects an identical-looking result stamped for another workspace", async () => {
    const f = fixture();
    f.read.mockResolvedValueOnce({ ...f.imported, source: { ...f.imported.source, ownerWorkspaceId: "b" } });
    await expect(f.reattach()).resolves.toMatchObject({ status: "obsolete" });
    expect(f.save).not.toHaveBeenCalled();
  });

  it("does not reselect columns when the selection was not kept on disk", async () => {
    const f = fixture(importCsv());
    expect(f.imported.excerpts[0]?.selected).toBe(true);
    await expect(f.reattach()).resolves.toMatchObject({ status: "attached", reviewSelection: true });
    const restored = f.record()?.sources.find(s => s.id === f.old.id);
    const excerpt = f.record()?.excerpts.find(e => e.sourceId === f.old.id);
    expect(restored).toMatchObject({ id: f.old.id, ownerWorkspaceId: "a", version: 2, retention: "memory", availability: "ready" });
    expect(excerpt).toMatchObject({ selected: false, includedColumns: [] });
    const record = f.record()!;
    const request = buildRemoteConsentRequest({ workspaceId: "a", destination: "Test", actionLabel: "Test", prompt: "",
      sources: record.sources, excerpts: record.excerpts });
    expect(request.items).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: excerpt?.id })]));
    expect(JSON.stringify(request)).not.toContain("CANARI-ISOLE");
    const html = renderToStaticMarkup(createElement(SourceReaderContent, { source: restored!, excerpts: record.excerpts, lang: "fr" }));
    const checkboxes = html.match(/<input type="checkbox"[^>]*>/g) ?? [];
    expect(checkboxes).toHaveLength(3);
    expect(checkboxes.every(tag => !tag.includes("checked"))).toBe(true);
  });
});

describe("Restored readers show only confirmed selections", () => {
  it("renders a restored PDF with both pages unchecked until the user selects one", async () => {
    const parsed = text("Première page.");
    const base = parsed.excerpts[0]!;
    const source: LocalSource = { ...parsed.source, kind: "pdf", pageCount: 2, pdfPages: [1, 2].map(page =>
      ({ page, text: "Page fictive " + page, width: 320, height: 200 })) };
    const pdf: ImportedSourceResult = { source, excerpts: [1, 2].map(page =>
      ({ ...base, id: "page-" + page, anchor: { kind: "pdf", page, rect: [0, 0, 1, 1], quote: "Fictif" },
        includedPages: [page], selected: true })) };
    const f = fixture(pdf);
    await expect(f.reattach()).resolves.toMatchObject({ status: "attached", reviewSelection: true });
    const { sources, excerpts } = f.record()!;
    const html = renderToStaticMarkup(createElement(SourceReaderContent, { source: sources[0]!, excerpts, lang: "fr" }));
    const checkboxes = html.match(/<input type="checkbox"[^>]*>/g) ?? [];
    expect(checkboxes).toHaveLength(2);
    expect(checkboxes.every(tag => !tag.includes("checked"))).toBe(true);
    expect(excerpts.filter(e => e.sourceId === f.old.id).map(e => e.includedPages)).toEqual([[1], [2]]);
  });

  it("preserves a previously edited photo region and its manual confirmation if they still exist", async () => {
    const parsed = text("Photo fictive");
    const base = parsed.excerpts[0]!;
    const originalArea: NormalizedRect = [0, 0, 1, 1], region: NormalizedRect = [.2, .3, .5, .4];
    const source: LocalSource = { ...parsed.source, kind: "image", imageRegion: originalArea };
    const f = fixture({ source, excerpts: [{ ...base, anchor: { kind: "image", rect: originalArea }, text: "", selected: false }] });
    const confirmed = { ...base, sourceId: f.old.id, anchor: { kind: "image" as const, rect: region }, text: "Mesure vérifiée", selected: true };
    f.change({ ...f.record()!, sources: [{ ...f.old, imageRegion: region }, f.existing.source], excerpts: [confirmed, ...f.existing.excerpts] });
    await expect(f.reattach()).resolves.toMatchObject({ status: "attached", reviewSelection: false });
    const { sources, excerpts } = f.record()!;
    expect(sources[0]?.imageRegion).toEqual(region);
    expect(excerpts.find(e => e.id === confirmed.id)).toBe(confirmed);
    const html = renderToStaticMarkup(createElement(SourceReaderContent, { source: sources[0]!, excerpts, lang: "fr" }));
    expect(html).toContain("left:20%;top:30%;width:50%;height:40%");
    expect(html).toContain("Mesure vérifiée");
  });
});

describe("Rereading one source never rolls back the current record", () => {
  it("keeps another source added and edited after clicking the file picker", async () => {
    const f = fixture();
    const reattach = f.reattach();
    const previous = f.record()!;
    const third = text("Troisième pièce jointe.");
    const changed = previous.excerpts.map(e => ({ ...e, selected: false, text: "Passage corrigé" }));
    f.change({ ...previous, revision: previous.revision + 1, sources: [...previous.sources, third.source], excerpts: [...changed, ...third.excerpts] });
    await expect(reattach).resolves.toMatchObject({ status: "attached" });
    expect(f.record()).toMatchObject({
      workspaceId: "a", revision: 1, sources: [{ id: f.old.id, availability: "ready" }, f.existing.source, third.source],
    });
    expect(f.record()?.excerpts).toEqual(expect.arrayContaining([...changed, ...third.excerpts]));
    expect(f.read.mock.calls[0]?.[1]).toBe("a");
  });

  it("does not overwrite a changed target even when its source version is unchanged", async () => {
    const f = fixture();
    const oldExc = { ...f.imported.excerpts[0]!, sourceId: f.old.id };
    f.change({ ...f.record()!, excerpts: [oldExc, ...f.existing.excerpts] });
    const pending = f.reattach();
    f.change({ ...f.record()!, excerpts: [{ ...oldExc, text: "Nouvelle sélection fiable" }, ...f.existing.excerpts] });
    await expect(pending).resolves.toMatchObject({ status: "obsolete" });
    expect(f.save).not.toHaveBeenCalled();
  });

  it.each(["source", "workspace", "locked"] as const)("cannot revive a removed or unavailable %s", async what => {
    const f = fixture();
    const reattach = f.reattach();
    if (what === "source") f.change({ ...f.record()!, sources: [f.existing.source] });
    if (what === "workspace") f.change(undefined);
    if (what === "locked") f.lock();
    await expect(reattach).resolves.toMatchObject({ status: "obsolete" });
    expect(f.save).not.toHaveBeenCalled();
  });

  it("starts no read for a missing source or a locked workspace", async () => {
    const f = fixture();
    await expect(f.reattach("another-space")).resolves.toMatchObject({ status: "obsolete" });
    f.lock();
    await expect(f.reattach()).resolves.toMatchObject({ status: "obsolete" });
    expect(f.read).not.toHaveBeenCalled();
  });
});
