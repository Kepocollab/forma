import { split, tokenize, walkAST, type ASTNode } from "@openuidev/lang-core";
import { sanitizeOpenUiOutput, validateOpenUiProgram } from "@/engine/liveRepair";
import { readRefineProgram } from "@/engine/refineLists";

/** A witness supplied by the mounted OpenUI component, never reconstructed from labels. */
export interface TableRowWitness {
  table: string;
  row: string;
  id: string;
  columns: readonly string[];
  cells: readonly string[];
}
export interface TableEditIntent { witness: TableRowWitness; cells: readonly string[] }

export const MAX_TABLE_CELL = 480;
const MAX_SOURCE = 180000;
const MAX_ROWS = 240;
const word = /^[A-Za-z_]\w*$/u;
const text = (node?: ASTNode) => node?.k === "Str" ? node.v : undefined;
const nothing = (node: ASTNode) => node.k === "Null";
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, index) => value === b[index]);
const values = (node?: ASTNode) => node?.k === "Arr" && node.els.every(item => item.k === "Str")
  ? node.els.map(item => item.k === "Str" ? item.v : "") : undefined;
const references = (node?: ASTNode) => node?.k === "Arr" && node.els.every(item => item.k === "Ref")
  ? node.els.map(item => item.k === "Ref" ? item.n : "") : undefined;
const distinct = (entries: readonly string[]) => new Set(entries).size === entries.length;

export function validTableCell(value: string) {
  return value.length <= MAX_TABLE_CELL && !/[\u0000-\u001f\u007f]/u.test(value) &&
    sanitizeOpenUiOutput(value) === value;
}

function getEditScope(code: string, witness: TableRowWitness) {
  if (code.length > MAX_SOURCE || !word.test(witness.table) || !word.test(witness.row)) return null;
  const raw = split(tokenize(code));
  if (!distinct(raw.map(statement => statement.id))) return null;
  const program = readRefineProgram(code);
  const table = program.get(witness.table)?.node, root = program.get("root")?.node;
  if (table?.k !== "Comp" || table.name !== "DataTable" || table.fn || root?.k !== "Comp" || root.name !== "Surface" || root.fn) return null;
  const columns = values(table.args[1]), rows = references(table.args[2]);
  if (!columns || columns.length < 1 || columns.length > 12 || !columns.every(column => column.trim() && validTableCell(column)) ||
    !distinct(columns.map(column => column.trim().normalize("NFC").toLowerCase())) || !same(columns, witness.columns) ||
    !rows || rows.length > MAX_ROWS || !distinct(rows) || !rows.includes(witness.row)) return null;
  const inbound = new Map<string, string[]>();
  for (const [owner, statement] of program) walkAST(statement.node, node => {
    if (node.k !== "Ref") return;
    const uses = inbound.get(node.n) ?? [];
    uses.push(owner);
    inbound.set(node.n, uses);
  });
  // A single edge to a shared ancestor would still mount the table twice.
  let ancestor = witness.table;
  const path = new Set<string>();
  while (ancestor !== "root") {
    if (path.has(ancestor)) return null;
    path.add(ancestor);
    const parents = inbound.get(ancestor);
    if (parents?.length !== 1 || !parents[0]) return null;
    ancestor = parents[0];
  }
  const ids = new Set<string>();
  for (const owner of rows) {
    const row = program.get(owner)?.node;
    if (row?.k !== "Comp" || row.fn || row.name !== "TableRow" || row.args.slice(2).some(arg => !nothing(arg)) ||
      inbound.get(owner)?.length !== 1 || inbound.get(owner)?.[0] !== witness.table) return null;
    const id = text(row.args[0]), cells = values(row.args[1]);
    // Badges and computed/sourced siblings can become false after another row changes.
    if (!id?.trim() || ids.has(id) || !cells?.[0]?.trim() || cells.length !== columns.length || !cells.every(validTableCell)) return null;
    if (owner === witness.row && (id !== witness.id || !same(cells, witness.cells))) return null;
    ids.add(id);
  }
  return raw.find(statement => statement.id === witness.row) ?? null;
}

// Match only the already-proven literal cells argument. Keep the rest byte-for-byte.
// The quoted alternatives contain escaped delimiters, not instructions or markup.
const literal = String.raw`(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')`;
const cellArray = new RegExp(String.raw`^([A-Za-z_]\w*\s*=\s*TableRow\s*\(\s*${literal}\s*,\s*)\[(?:(?:\s|,)|${literal})*\]`, "u");

export function canEditLiteralTableRow(code: string, witness: TableRowWitness): boolean {
  const target = getEditScope(code, witness);
  return !!target && target.start !== undefined && target.end !== undefined &&
    cellArray.test(code.slice(target.start, target.end));
}

export function buildLiteralTableEdit(code: string, { witness, cells }: TableEditIntent): string | null {
  if (same(witness.cells, cells) || cells.length !== witness.columns.length || !cells[0]?.trim() || !cells.every(validTableCell)) return null;
  const target = getEditScope(code, witness);
  if (!target || target.start === undefined || target.end === undefined) return null;
  const source = code.slice(target.start, target.end);
  if (!cellArray.test(source)) return null;
  const edited = source.replace(cellArray, (match: string, prefix: string) => {
    let column = 0;
    return prefix + match.slice(prefix.length).replace(new RegExp(literal, "gu"), raw => {
      const index = column++;
      return cells[index] === witness.cells[index] ? raw : JSON.stringify(cells[index]);
    });
  });
  const next = code.slice(0, target.start) + edited + code.slice(target.end);
  if (next.length > MAX_SOURCE || validateOpenUiProgram(next).errors.some(error => !error.startsWith("orphaned:"))) return null;
  const row = readRefineProgram(sanitizeOpenUiOutput(next)).get(witness.row)?.node;
  const written = row?.k === "Comp" ? values(row.args[1]) : undefined;
  return written && same(written, cells) ? next : null;
}
