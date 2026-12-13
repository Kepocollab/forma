import type { ContextLang, LocalSource, RemoteConsentRequest, SourceExcerpt, WorkspaceContextRecord } from "@/context/types";
import { makeSourceId, serializeCsvColumns, updateCsvSelectedColumns, utf8ByteLength } from "@/context/sources";
import { emptyContextRecord, mergeSourcesIntoRecord } from "./contextWorkspaceHelpers";

interface Part {
  source: LocalSource;
  excerpts: SourceExcerpt[];
}

/** Keep precisely what was shared, not an alias to an editable file, bitmap or original text.
 * The local fingerprint lets the owner reattach the original later; it is never sent. */
function selectedSource(owner: string, src: LocalSource, choices: SourceExcerpt[], lang: ContextLang): Part | undefined {
  const fr = lang === "fr";
  const kind = src.kind;
  const rawText = choices.map(item => item.text).join("\n\n");
  const source: LocalSource = {
    id: makeSourceId(kind), kind, ownerWorkspaceId: owner, version: 1,
    title: fr ? "Extrait envoyé" : "Shared excerpt",
    availability: "ready", retention: src.retention,
    fingerprint: src.fingerprint, sizeBytes: utf8ByteLength(rawText), rawText, addedAt: Date.now(),
  };
  function passage(text: string, label: string, anchor: SourceExcerpt["anchor"]): SourceExcerpt {
    return { id: makeSourceId("exc"), sourceId: source.id, selected: true, version: 1, label, text, anchor };
  }

  if (kind === "csv") {
    const { csvHeaders, csvRows } = src;
    if (!csvHeaders || !csvRows || choices.length !== 1) return;
    const indices = [...new Set(choices[0]?.includedColumns ?? [])].filter(i =>
      Number.isInteger(i) && i >= 0 && i < csvHeaders.length).sort((a, b) => a - b);
    if (!indices.length || rawText !== serializeCsvColumns(csvHeaders, csvRows, indices, ",")) return;
    // Reindex cells, not a reparsed string: a final row with a blank selected cell still exists.
    source.csvHeaders = indices.map(index => csvHeaders[index]!);
    source.csvRows = csvRows.map(row => indices.map(index => row[index] ?? ""));
    source.rowCount = csvRows.length;
    source.columnCount = indices.length;
    if (src.csvTruncated) source.csvTruncated = true;
    source.title = fr ? "Colonnes envoyées" : "Shared columns";
    const base = passage(rawText, source.title, { kind, row: 0, col: 0, header: "", rawValue: "" });
    const selected = updateCsvSelectedColumns(source, base, indices.map((_, i) => i));
    return { source, excerpts: [{ ...selected, text: rawText }] };
  }
  if (kind === "pdf") {
    const excerpts: SourceExcerpt[] = [];
    source.pdfPages = [];
    for (const { text, anchor } of choices) {
      if (anchor.kind !== "pdf") continue;
      const page = anchor.page;
      const original = src.pdfPages?.find(item => item.page === page);
      if (!original) continue;
      source.pdfPages.push({ page, text, width: original.width, height: original.height });
      const ex = passage(text, "Page " + page, { kind, page, rect: anchor.rect, quote: text });
      excerpts.push({ ...ex, includedPages: [page] });
    }
    if (excerpts.length !== choices.length) return;
    source.pageCount = excerpts.length;
    return { source, excerpts };
  }
  // An image selection or @mention is a transcript, not permission to see its underlying
  // image or follow a link to the original workspace. No author, title or anchor is copied.
  let start = 0;
  const excerpts = choices.map(({ text }, i) => {
    const end = start + text.length;
    const item = passage(text, (fr ? "Extrait " : "Excerpt ") + (i + 1), { kind: "text", start, end, quote: text });
    start = end + 2;
    return item;
  });
  return { source, excerpts };
}

export function approvedContext(
  owner: string, request: RemoteConsentRequest,
  sources: readonly LocalSource[], excerpts: readonly SourceExcerpt[], lang: ContextLang,
): WorkspaceContextRecord | undefined {
  if (!owner || owner === "draft" || owner === request.workspaceId) return;
  const groups = new Map<LocalSource, SourceExcerpt[]>();
  for (const item of request.items) {
    if (!item.included || item.kind !== "excerpt" || !item.preview.trim()) continue;
    const ex = excerpts.find(candidate => candidate.id === item.id && candidate.selected);
    const source = sources.find(candidate => candidate.id === ex?.sourceId);
    if (!ex || !source || source.ownerWorkspaceId !== request.workspaceId || source.availability !== "ready") continue;
    if (source.kind !== "csv" && item.preview !== ex.text) continue;
    const group = groups.get(source) ?? [];
    group.push({ ...ex, text: item.preview });
    groups.set(source, group);
  }
  const parts: Part[] = [];
  for (const [src, selections] of groups) {
    const part = selectedSource(owner, src, selections, lang);
    if (part) parts.push(part);
  }
  if (!parts.length) return;
  return mergeSourcesIntoRecord(emptyContextRecord(owner),
    parts.map(part => part.source), parts.flatMap(part => part.excerpts));
}
