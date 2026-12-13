import type { ASTNode } from "@openuidev/lang-core";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { readRefineProgram } from "@/engine/refineLists";
import { MAX_TABLE_CELL, validTableCell } from "@/openui/components/interactive/tableLiteralEdits";

export type WorkingTableResult =
  | { kind: "ready"; title: string; code: string; initialState: Record<string, unknown>; rowCount: number; columnCount: number }
  | { kind: "issue"; reason: "selection" | "size" | "ambiguous-headers" | "unsupported-cell" | "invalid"; message: string };

type IssueReason = Extract<WorkingTableResult, { kind: "issue" }>["reason"];
const MAX_COLS = 12;
const MAX_ROWS = 240;
// Table edits and local backups allow 180,000; leave room for later corrections.
const MAX_COPY_CODE = 165_000;
const HEADER_TITLE_LIMIT = 54;
const q = (value: unknown) => JSON.stringify(value);

const messages: Record<IssueReason, readonly [string, string]> = {
  selection: ["Sélectionne des colonnes dans un CSV disponible.", "Select columns from an available CSV."],
  size: ["Ce tableau est trop grand pour une copie modifiable. Choisis moins de colonnes ou scinde le CSV.", "This table is too large for an editable copy. Choose fewer columns or split the CSV."],
  "ambiguous-headers": ["Choisis des colonnes dont les en-têtes sont renseignés et différents.", "Choose columns with distinct, non-empty headers."],
  "unsupported-cell": ["Vérifie les cellules sélectionnées. La première colonne doit être remplie et les cellules sur une seule ligne.", "Check the selected cells. The first column must be filled and cells must fit on one line."],
  invalid: ["La copie n’a pas pu être créée sans modifier les valeurs.", "The copy could not be made without changing its values."],
};

function issue(lang: ContextLang, reason: IssueReason): WorkingTableResult {
  return { kind: "issue", reason, message: messages[reason][lang === "fr" ? 0 : 1] };
}

function sameStrings(node: ASTNode | undefined, expected: readonly string[]) {
  return node?.k === "Arr" && node.els.length === expected.length &&
    node.els.every((item, i) => item.k === "Str" && item.v === expected[i]);
}

function keepsAllLiterals(code: string, headers: string[], rows: string[][]) {
  const program = readRefineProgram(code);
  const normalized = program.get("table")?.node;
  return normalized?.k === "Comp" && sameStrings(normalized.args[1], headers) &&
    rows.every((row, i) => {
      const node = program.get("row" + (i + 1))?.node;
      return node?.k === "Comp" && sameStrings(node.args[1], row);
    });
}

/** Produce a local working copy from one selection; the attached file is neither edited nor linked to copied values. */
export function buildWorkingTable({ source, excerpt, lang }: {
  source: LocalSource; excerpt: SourceExcerpt; lang: ContextLang;
}): WorkingTableResult {
  const { csvHeaders, csvRows } = source;
  const selection = excerpt.includedColumns;
  if (source.kind !== "csv" || source.availability !== "ready" || !Array.isArray(csvHeaders) || !Array.isArray(csvRows) ||
    excerpt.sourceId !== source.id || !excerpt.selected || !Array.isArray(selection) || !selection.length || !csvRows.length ||
    !selection.every(col => Number.isInteger(col) && col >= 0 && col < csvHeaders.length) ||
    new Set(selection).size !== selection.length) return issue(lang, "selection");
  if (source.csvTruncated || csvRows.length > MAX_ROWS || selection.length > MAX_COLS) return issue(lang, "size");

  const columns = [...selection].sort((a, b) => a - b);
  const labels = columns.map(col => csvHeaders[col]);
  if (!labels.every((label): label is string => typeof label === "string" && label.trim().length > 0) ||
    new Set(labels.map(label => label.trim().normalize("NFC").toLowerCase())).size !== labels.length) {
    return issue(lang, "ambiguous-headers");
  }
  if (labels.some(label => label.length > MAX_TABLE_CELL)) return issue(lang, "size");
  if (!labels.every(validTableCell)) return issue(lang, "unsupported-cell");

  const caption = lang === "fr" ? "Copie de travail" : "Working copy";
  const title = labels[0]!.length <= HEADER_TITLE_LIMIT && labels[1] === undefined ? labels[0]!
    : labels[1] !== undefined && labels[0]!.length + labels[1].length + 3 <= HEADER_TITLE_LIMIT
      ? [labels[0]!, labels[1]].join(" · ") : caption;
  const names = csvRows.map((_, i) => "row" + (i + 1));
  const lines = [
    '$tableSelected = ""',
    "root = Surface([table])",
    "table = DataTable(" + q(caption) + ", " + q(labels) + ", [" + names.join(", ") + "], $tableSelected)",
  ];
  let size = lines.join("\n").length;
  const kept: string[][] = [];
  for (const [i, row] of csvRows.entries()) {
    if (!Array.isArray(row)) return issue(lang, "unsupported-cell");
    const values = columns.map(col => row[col]);
    if (!values.every((value): value is string => typeof value === "string") || !values[0]?.trim()) {
      return issue(lang, "unsupported-cell");
    }
    if (values.some(value => value.length > MAX_TABLE_CELL)) return issue(lang, "size");
    if (!values.every(validTableCell)) return issue(lang, "unsupported-cell");
    const line = names[i] + " = TableRow(" + q("row-" + (i + 1)) + ", " + q(values) + ")";
    size += line.length + 1;
    if (size > MAX_COPY_CODE) return issue(lang, "size");
    kept.push(values);
    lines.push(line);
  }
  const code = lines.join("\n");
  if (!validateOpenUiProgram(code).ok || !keepsAllLiterals(code, labels, kept)) return issue(lang, "invalid");
  return { kind: "ready", title, code, initialState: { $tableSelected: "" }, rowCount: kept.length, columnCount: labels.length };
}

