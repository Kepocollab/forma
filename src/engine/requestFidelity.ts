import { walkAST, type ASTNode } from "@openuidev/lang-core";
import { convertMeasure, monetary, unitKey } from "./measurementUnits";
import { readRefineProgram } from "./refineLists";

/** A concrete contradiction, never a vote on completeness or intent. */
export interface RequestFidelityIssue {
  kind: "value" | "unit";
  row: string;
  field: string;
  expected: string;
  observed: string;
}

interface Measurement {
  value: number;
  unit: string;
  resolution: number;
}
interface Fact { row: string; field: string; original: string; quantity: Measurement }
type Program = ReturnType<typeof readRefineProgram>;
type Call = Extract<ASTNode, {k: "Comp"}>;
interface Table { heading: string[]; rows: string[][] }

const MAX_PROMPT = 16000;
const MAX_PROGRAM = 180000;
const MAX_FACTS = 64;
const identityHeaders = new Set(["id", "identifier", "identifiant", "key", "clé", "name", "nom", "label", "libellé", "reference", "référence", "ref", "réf", "code"]);
const bases = ["m", "s", "kg", "°C", "Δ°C", "%"] as const;
const normalized = (value: string) => value.trim().normalize("NFC").replace(/\s+/gu, " ").toLowerCase();

function quantity(text: string): Measurement | undefined {
  const valueAndUnit = /^([+\-−]?\d{1,12}(?:[.,]\d{1,8})?)\s*([\p{L}°Δ%€$£][\p{L}°Δ%€$£]*(?:\s+[\p{L}]+){0,2})?$/u.exec(text.trim());
  if (!valueAndUnit?.[1]) return;
  const digits = valueAndUnit[1].replace("−", "-");
  // "1,234" and "1.234" can encode different values in different locales.
  if (/^[+-]?[1-9]\d{0,2}[.,]\d{3}$/u.test(digits)) return;
  const canonical = digits.replace(",", ".");
  const value = Number(canonical);
  if (!Number.isFinite(value)) return;
  const decimals = canonical.split(".")[1]?.length ?? 0;
  return { value, unit: unitKey(valueAndUnit[2] ?? ""), resolution: 10 ** -decimals };
}

function assertionSegments(prompt: string): string[] {
  let fence: "`" | "~" | undefined;
  const segments: string[] = [];
  for (const line of prompt.split(/\r?\n/u)) {
    const marker = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1]?.[0];
    if (marker === "`" || marker === "~") {
      if (!fence) fence = marker;
      else if (marker === fence) fence = undefined;
      continue;
    }
    if (!fence && !/^\s*>/u.test(line)) segments.push(...line.split(";"));
  }
  return segments;
}

function factsIn(prompt: string): Fact[] {
  const facts = new Map<string, Fact | null>();
  // A complete record is an assertion: "P‑A — Épaisseur : 14 mm".
  // Never mine approximate, conditional or ranged amounts from a paragraph.
  for (const segment of assertionSegments(prompt)) {
    const clause = segment.trim().replace(/\.$/u, "");
    const match = /^([\p{L}\p{N}][^—–:;?.!=<>]{0,78}?) +[—–] +([\p{L}][^—–:;?.!=<>]{0,78}?)\s*:\s*(\S.*?)$/u.exec(clause);
    if (!match?.[1] || !match[2] || !match[3]) continue;
    const row = match[1].trim(), field = match[2].trim(), original = match[3].trim();
    const measured = quantity(original);
    // Bare numbers may be counts, currency, percentage points or a scale.
    if (!measured?.unit || !family(measured.unit)) continue;
    const key = JSON.stringify([normalized(row), normalized(field)]);
    facts.set(key, facts.has(key) ? null : { row, field, original, quantity: measured });
    if (facts.size > MAX_FACTS) return [];
  }
  return [...facts.values()].filter((fact): fact is Fact => fact !== null);
}

function unitScale(unit: string): { convert: string; scale: number } {
  // Shared converter treats cm as a length; express mm without changing its global vocabulary.
  return /^(?:mm|millimeters?|millimetres?|millimètres?)$/iu.test(unit) ? {convert: "cm", scale: 0.1} : {convert: unit, scale: 1};
}

function family(unit: string) {
  const candidate = unitScale(unit).convert;
  return monetary(candidate) ? "currency" : bases.find(base => convertMeasure(1, candidate, base) !== undefined);
}

function stringArray(node?: ASTNode): string[] | null {
  return node?.k === "Arr" && node.els.every(item => item.k === "Str")
    ? node.els.flatMap(item => item.k === "Str" ? [item.v] : []) : null;
}

function literalTable(program: Program, node: Call): Table | null {
  const heading = stringArray(node.args[1]);
  const children = node.args[2];
  if (!heading?.length || !children || children.k !== "Arr") return null;
  const ids = new Set<string>();
  const rows: string[][] = [];
  for (const entry of children.els) {
    const row = entry.k === "Ref" ? program.get(entry.n)?.node : entry;
    if (row?.k !== "Comp" || row.fn || row.name !== "TableRow") return null;
    const id = row.args[0];
    const values = stringArray(row.args[1]);
    // Uncertain layouts/duplicate row ids do not establish a unique reference.
    if (id?.k !== "Str" || !id.v.trim() || ids.has(id.v) || !values || values.length !== heading.length) return null;
    ids.add(id.v);
    rows.push(values);
  }
  return { heading, rows };
}

function visibleTables(code: string): Array<Table | null> {
  const program = readRefineProgram(code);
  const root = program.get("root")?.node;
  if (root?.k !== "Comp" || root.fn || root.name !== "Surface") return [];
  const traversed = new Set<string>();
  const found = new Set<Call>();
  const visit = (symbol: string) => {
    if (traversed.has(symbol)) return;
    traversed.add(symbol);
    const statement = program.get(symbol);
    if (!statement) return;
    walkAST(statement.node, node => {
      if (node.k === "Ref") visit(node.n);
      if (node.k === "Comp" && !node.fn && node.name === "DataTable") found.add(node);
    });
  };
  visit("root");
  return [...found].map(node => literalTable(program, node));
}

function splitHeading(value: string): { label: string; unit: string } {
  const match = /^(.*?)\s*\(([^()]*)\)\s*$/u.exec(value);
  if (!match?.[1] || !match[2]) return {label: normalized(value), unit: ""};
  const unit = unitKey(match[2]);
  return family(unit) ? {label: normalized(match[1]), unit} : {label: normalized(value), unit: ""};
}

function observedFact(fact: Fact, table: Table) {
  const labels = table.heading.map(splitHeading);
  const fields = labels.flatMap((item, index) => item.label === normalized(fact.field) ? [index] : []);
  if (!fields.length) return [];
  const key = normalized(fact.row);
  const identity = labels.flatMap(({label}, index) =>
    (index === 0 || identityHeaders.has(label)) && !fields.includes(index) ? [index] : []);
  const namedRows = table.rows.filter(row => identity.some(index => normalized(row[index] ?? "") === key));
  return namedRows.flatMap(row => fields.map(index => ({ text: row[index] ?? "", unit: labels[index]?.unit ?? "" })));
}

function sameUnit(left: string, right: string) {
  const a = unitScale(left), b = unitScale(right);
  return a.convert === b.convert && a.scale === b.scale;
}

function contradiction(expected: Measurement, seen: Measurement): RequestFidelityIssue["kind"] | undefined {
  const source = family(expected.unit), displayed = family(seen.unit);
  if (!source || !displayed) return;
  if (source !== displayed) return "unit";
  const from = unitScale(expected.unit), to = unitScale(seen.unit);
  const exact = convertMeasure(expected.value * from.scale, from.convert, to.convert);
  if (exact === undefined) return; // In particular, never assume a foreign-exchange rate.
  const reference = exact / to.scale;
  // The output may round to the precision it displays. Detect only values
  // outside the entire rounding interval, including ambiguous ties.
  const tolerance = seen.resolution / 2 + Math.max(Math.abs(reference), Math.abs(seen.value), 1) * Number.EPSILON * 8;
  return Math.abs(seen.value - reference) > tolerance ? "value" : undefined;
}

/** Compare only scope-proven, uniquely visible literal cells, not computed outputs or absent facts. */
export function validateRequestFidelity(prompt: string, code: string): RequestFidelityIssue[] {
  if (prompt.length > MAX_PROMPT || code.length > MAX_PROGRAM || !code.includes("DataTable")) return [];
  const facts = factsIn(prompt);
  if (!facts.length) return [];
  const tables = visibleTables(code);
  // A computed or unresolved table could be the scoped table. Don't decide its semantics here.
  if (!tables.length || tables.some(table => !table)) return [];
  return facts.flatMap(fact => {
    const candidates = tables.flatMap(table => table ? observedFact(fact, table) : []);
    const candidate = candidates[0];
    if (candidates.length !== 1 || !candidate) return [];
    const parsed = quantity(candidate.text);
    if (!parsed || (parsed.unit && candidate.unit && !sameUnit(parsed.unit, candidate.unit))) return [];
    const unit = parsed.unit || candidate.unit;
    if (!unit) return [];
    const kind = contradiction(fact.quantity, {...parsed, unit});
    return kind ? [{ kind, row: fact.row, field: fact.field, expected: fact.original,
      observed: parsed.unit ? candidate.text : candidate.text + " " + unit }] : [];
  });
}
