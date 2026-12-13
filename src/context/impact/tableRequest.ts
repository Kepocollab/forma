import type { LocalSource, SourceExcerpt } from "@/context/types";

/** The action belongs to one selected draft file, never to a best guess from several sources. */
export function singleWorkingSelection(sources: readonly LocalSource[], excerpts: readonly SourceExcerpt[]) {
  const source = sources[0], excerpt = excerpts[0];
  if (sources.length !== 1 || excerpts.length !== 1 || source?.kind !== "csv" || source.ownerWorkspaceId !== "draft" ||
    source.availability !== "ready" || !excerpt?.selected || source.id !== excerpt.sourceId ||
    !Array.isArray(excerpt.includedColumns) || !excerpt.includedColumns.length) return null;
  return { source, excerpt };
}

// Entire sentences only. "Show this table AND …" is a different request.
const plainTable = [
  /^(?:(?:ouvre|ouvrir|afficher?|montre(?: moi)?|met(?:s|tre)|transformer?|creer?|fais(?: moi)?) (?:uniquement |seulement )?)?(?:(?:ce|un|le|mon) )?(?:tableau|tableur|csv|fichier(?: csv)? en tableau|csv en tableau)(?: modifiable| editable)?$/,
  /^(?:(?:open|display|show(?: me)?|create|make) )?(?:(?:an?|the|my|this) )?(?:editable )?(?:csv|spreadsheet|table|working copy of (?:this |the )?csv)$/,
  /^(?:make|turn|open|display|show|view) (?:this |my |the )?(?:csv|file)(?: into| as)? an? (?:editable )?table$/,
];
export function requestsPlainTable(text: string) {
  const clean = text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/[.!? ]+$/, "")
    .replace(/[-\s]+/g, " ").replace(/^(?:je veux |je voudrais |please |i want )/, "");
  return plainTable.some(pattern => pattern.test(clean));
}
