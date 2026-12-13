import { isElementNode, split, tokenize, walkAST, type ASTNode } from "@openuidev/lang-core";
import { quoteSummary, readQuotes } from "@/context/impact/quoteModel";
import { daySummary } from "@/day/program";
import { stateField } from "@/engine/instrumentContract";
import { parseFormaProgram } from "@/engine/openuiParser";
import { readRefineProgram } from "@/engine/refineLists";
import { isPrivateWorkspace, sanitizeDecisionNote, type SavedWorkspace } from "@/engine/workspaceStore";
import { ledgerSummary } from "@/ledger/program";
import { evidenceVerdict } from "@/openui/components/evidence/evidenceModel";
import { canEditLiteralTableRow } from "@/openui/components/interactive/tableLiteralEdits";
import { readTablePoint } from "@/openui/components/interactive/tablePoint";
import { clamp, formatNumber } from "@/openui/format";
import { computeFingerprint } from "./limits";

export type WorkspaceFact = {
  key: string;
  label: string;
  value: string;
  /** Local explanation only; never part of the excerpt accepted for use. */
  hint?: string;
  preferred?: boolean;
  /** Narrower than the editing key: closes a draft if the subject of a row changes. */
  reviewKey?: string;
};

type Lang = "fr" | "en";
type Program = ReturnType<typeof readRefineProgram>;
type Call = Extract<ASTNode, { k: "Comp" }>;
type Named = { id: string; node: Call; parent: string };
type Scope = ReturnType<typeof readScope>;
const MAX_CODE = 180000;
const MAX_FACTS = 48;
const stateId = /^\$[A-Za-z_]\w*$/u;
const statementId = /^[A-Za-z_][\w-]{0,63}$/u;
const privateTypes = new Set(["DayPlanner", "MonthlyLedger", "QuoteDecision", "EvidenceGrid"]);
const childPorts = new Map<string, readonly [number, string]>([
  ["Surface", [0, "children"]], ["SectionGrid", [1, "children"]],
  ["ControlPanel", [1, "items"]], ["MetricStrip", [0, "items"]],
] as const);
const controls = new Set(["SliderControl", "ToggleSwitch", "SelectControl", "ChoiceBar"]);
const writePorts = new Map<string, readonly number[]>([
  ...[...controls].map(name => [name, [2]] as const),
  ["DataTable", [3]], ["DayMeasure", [1, 5]], ["EnvelopeBoard", [4]], ["SpatialBoard", [4]], ["ReviewDeck", [2]],
  ["ComparisonBoard", [1]], ["WeightedMatrix", [1]], ["TimelineBoard", [1]], ["TimelineItem", [4]],
  ["CheckItem", [2]], ["MatrixCriterion", [2]], ["BudgetSlice", [2]], ["MarkupBoard", [1]], ["PlaceBoard", [2]],
  ["AssignmentBoard", [1]], ["EvidenceGrid", [3]], ["DayPlanner", [0, 1, 2, 3, 4, 5, 6]],
  ["MonthlyLedger", [1, 2, 3, 4, 5, 6]], ["QuoteDecision", [3, 4, 5, 6, 7]],
]);
const allowedNested = new Set([...controls, "DataTable", "MetricStrip"]);
const text = (node?: ASTNode) => node?.k === "Str" ? node.v : undefined;
const array = (node?: ASTNode) => node?.k === "Arr" ? node.els : undefined;
const refs = (node?: ASTNode) => array(node)?.flatMap(item => item.k === "Ref" ? [item.n] : []);
const stringList = (node?: ASTNode) => {
  const items = array(node);
  return items?.every(item => item.k === "Str") ? items.map(item => item.k === "Str" ? item.v : "") : undefined;
};
const distinct = <T,>(items: readonly T[]) => new Set(items).size === items.length;

function displayText(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim() || value.length > 480 ||
      /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value)) return false;
  if (!/^\s*[[{]/u.test(value)) return true;
  try { const parsed: unknown = JSON.parse(value); return typeof parsed !== "object"; }
  catch { return true; }
}

function fact(ws: SavedWorkspace, path: string[], label: unknown, value: unknown, hint?: string): WorkspaceFact | null {
  if (!displayText(label) || !displayText(value)) return null;
  return { key: computeFingerprint(JSON.stringify(["visible-fact:v1", ws.id, ...path])), label, value,
    ...(displayText(hint) ? { hint } : {}) };
}

function readScope(code: string, program: Program) {
  const incoming = new Map<string, number>();
  const writers = new Map<string, number>();
  for (const { node } of program.values()) walkAST(node, part => {
    if (part.k === "Ref") incoming.set(part.n, (incoming.get(part.n) ?? 0) + 1);
    else if (part.k === "Comp" && !part.fn) for (const index of writePorts.get(part.name) ?? []) {
      const field = stateField(part.args[index]);
      if (field) writers.set(field, (writers.get(field) ?? 0) + 1);
    }
  });
  const root = program.get("root")?.node;
  const parsed = parseFormaProgram(code);
  const visible: Named[] = [];
  const visited = new Set<string>();
  function addChildren(value: unknown, parent: Call, depth: number) {
    if (!isElementNode(value) || value.typeName !== parent.name) return;
    const port = childPorts.get(parent.name);
    if (!port) return; // Disclosure, actions and provenance are not child ports.
    const [index, prop] = port;
    const children: unknown = value.props[prop];
    const expected = new Set(refs(parent.args[index]) ?? []);
    if (!Array.isArray(children)) return;
    for (const child of children) {
      const id = isElementNode(child) ? child.statementId : undefined;
      if (id && expected.has(id)) walk(id, child, parent.name, depth);
    }
  }
  function walk(id: string, value: unknown, parent: string, depth: number) {
    if (visible.length >= 128 || depth > 4 || visited.has(id) || incoming.get(id) !== 1 || !statementId.test(id)) return;
    const node = program.get(id)?.node;
    if (node?.k !== "Comp" || node.fn || !isElementNode(value) || node.name !== value.typeName) return;
    if (parent === "MetricStrip" ? node.name !== "MetricTile" :
        parent === "ControlPanel" ? !allowedNested.has(node.name) :
        parent === "SectionGrid" ? node.name !== "ControlPanel" && !allowedNested.has(node.name) :
        node.name === "MetricTile" || node.name === "Surface") return;
    if (node.name === "SectionGrid" && text(node.args[0]) !== "2" && text(node.args[0]) !== "3") return;
    if (node.name === "ControlPanel" && node.args[0]?.k !== "Str" && node.args[0]?.k !== "Null") return;
    visited.add(id);
    visible.push({ id, node, parent });
    addChildren(value, node, depth + 1);
  }
  if (root?.k === "Comp" && root.name === "Surface" && !root.fn && !incoming.has("root") &&
      !parsed.rootExpression && !parsed.meta.incomplete) addChildren(parsed.root, root, 0);
  return { visible, writers, root };
}

function literal(node?: ASTNode): unknown {
  if (!node) return undefined;
  if (node.k === "Str" || node.k === "Bool" || node.k === "Num") return node.v;
  if (node.k === "UnaryOp" && node.op === "-" && node.operand.k === "Num") return -node.operand.v;
  if (node.k === "Arr") return node.els.map(literal);
}

function cleanField(name: string) {
  return stateId.test(name) && !/^\$(?:__|constructor$|prototype$)/u.test(name);
}

function readField(ws: SavedWorkspace, program: Program, name: string) {
  if (!cleanField(name) || !program.has(name)) return undefined;
  return Object.hasOwn(ws.state, name) ? ws.state[name] : literal(program.get(name)?.node);
}

function renderControl(ws: SavedWorkspace, program: Program, scope: Scope, { id, node }: Named, lang: Lang) {
  const { args, name } = node;
  if (!controls.has(name) || !displayText(text(args[0]))) return null;
  const field = stateField(args[2]);
  if (scope.writers.get(field) !== 1) return null;
  const value = readField(ws, program, field);
  let shown: string;
  if (name === "SliderControl") {
    const [min, max, step] = args.slice(3, 6).map(literal);
    const prefix = text(args[6]), unit = text(args[7]);
    if (typeof value !== "number" || typeof min !== "number" || typeof max !== "number" || typeof step !== "number" ||
        ![value, min, max, step].every(Number.isFinite) || max <= min || step <= 0 ||
        args.slice(6).some(arg => arg.k !== "Str" && arg.k !== "Null")) return null;
    shown = (prefix ?? "") + formatNumber(clamp(value, min, max), Number.isInteger(step) ? 0 : 2) + (unit ? " " + unit : "");
  } else if (name === "ToggleSwitch" && typeof value === "boolean") {
    shown = value ? lang === "fr" ? "Oui" : "Yes" : lang === "fr" ? "Non" : "No";
  } else {
    const options = stringList(args[3]);
    if (name === "ToggleSwitch" || typeof value !== "string" || !options?.includes(value) || !distinct(options)) return null;
    shown = value;
  }
  return fact(ws, ["control", name, id, field], text(args[1]), shown);
}

function tableFacts(ws: SavedWorkspace, program: Program, scope: Scope, table: Named, autonomous: boolean) {
  const { id, node: { args } } = table;
  const columns = stringList(args[1]), rows = refs(args[2]);
  const field = stateField(args[3]), selected = readField(ws, program, field);
  if (!displayText(text(args[0])) || !columns || !rows || rows.length !== array(args[2])?.length ||
      typeof selected !== "string" || !selected.trim() || scope.writers.get(field) !== 1) return [];
  if (autonomous) {
    const root = scope.root;
    const rootChildren = root?.k === "Comp" ? array(root.args[0]) : undefined;
    const allowed = new Set(["root", id, field, ...rows]);
    if (ws.scenarioId !== "working-table" || rootChildren?.length !== 1 || table.parent !== "Surface" ||
        program.size !== allowed.size || [...program.keys()].some(key => !allowed.has(key))) return [];
  }
  const matches = rows.flatMap(name => {
    const node = program.get(name)?.node;
    return node?.k === "Comp" && node.name === "TableRow" && text(node.args[0]) === selected ? [{ name, node }] : [];
  });
  const entry = matches.length === 1 ? matches[0] : undefined;
  const cells = entry ? stringList(entry.node.args[1]) : undefined;
  if (!entry || !cells || !canEditLiteralTableRow(ws.code, { table: id, row: entry.name, id: selected, columns, cells })) return [];
  const column = readTablePoint({ owner: ws.id, table: id, columns }, { id: selected, statement: entry.name });
  return columns.flatMap((name, index) => {
    const item = fact(ws, ["table", id, entry.name, selected, name.trim().normalize("NFC").toLowerCase()], name, cells[index], cells[0]);
    if (!item) return [];
    item.reviewKey=computeFingerprint(JSON.stringify(["picked-cell:v1",item.key,text(args[0]),index===0 ? null : cells[0]]));
    return [{ item, picked: index === column }];
  });
}

const dayFields = ["$dayLang", "$dayDate", "$dayStart", "$dayDeadline", "$dayTasks", "$dayBusy", "$daySplit"];
const ledgerFields = ["$ledger", "$ledgerMonth", "$ledgerBudget", "$ledgerRules", "$ledgerDirection", "$ledgerCurrency"];
const quoteFields = ["$filterDelay", "$maxDays", "$strictDays", "$budgetCents", "$quoteReply"];
const matchesFields = (args: ASTNode[], expected: string[]) => args.length === expected.length &&
  args.every((item, index) => stateField(item) === expected[index]);

/** Protected types honor their explicitly rendered existing summary, not generic regex inference. */
function protectedResult(ws: SavedWorkspace, program: Program, scope: Scope): string | undefined {
  const root = scope.root;
  if (root?.k !== "Comp" || array(root.args[0])?.length !== 1 || scope.visible.length !== 1) return;
  const node = scope.visible[0]?.node;
  if (!node) return;
  const values = (keys: string[]) => Object.fromEntries(keys.map(key => [key, readField(ws, program, key)]));
  if (node.name === "DayPlanner" && matchesFields(node.args, dayFields)) return daySummary(values(dayFields));
  if (node.name === "MonthlyLedger" && matchesFields(node.args.slice(1), ledgerFields)) return ledgerSummary(values(ledgerFields));
  if (node.name === "EvidenceGrid") return evidenceVerdict(ws.code, ws.state)?.headline;
  if (node.name !== "QuoteDecision" || stateField(node.args[0]) !== "$quoteBook" ||
      !matchesFields(node.args.slice(3, 8), quoteFields)) return;
  const model = readQuotes(ws.code, ws.state);
  if (!model) return;
  const costs = array(node.args[1]), delays = array(node.args[2]);
  const priceKeys = model.book.offers.flatMap((_, i) => model.book.columns.map((__, j) => `$q${i}_${j}`));
  const delayKeys = model.book.offers.map((_, i) => "$lead" + i);
  if (costs && delays && matchesFields(costs, priceKeys) && matchesFields(delays, delayKeys)) return quoteSummary(model);
}

/** A manual correction makes even an AI-created surface local-only. This does not
 * reopen its menu. Only an earlier choice of that very literal cell in this draft
 * may be compared; no private state, other rows, notes or source payloads. */
function selectedLocalRow(ws:SavedWorkspace) {
  if (!ws.localOnly || !ws.viaAi || ws.run || !Number.isSafeInteger(ws.patchCount) ||
    ws.patchCount<1 || isPrivateWorkspace({code:ws.code}) || ws.code.length>MAX_CODE) return [];
  try {
    if (!distinct(split(tokenize(ws.code)).map(item=>item.id))) return [];
    const program=readRefineProgram(ws.code);
    const scope=readScope(ws.code,program);
    if (scope.visible.some(item=>privateTypes.has(item.node.name))) return [];
    return scope.visible.flatMap(item=>item.node.name==="DataTable" ? tableFacts(ws,program,scope,item,false) : []);
  } catch { return []; }
}

export function reviewEditedCells(ws:SavedWorkspace, requested:ReadonlySet<string>) {
  return requested.size ? selectedLocalRow(ws).map(entry=>entry.item)
    .filter(item=>item.reviewKey && requested.has(item.reviewKey)) : [];
}

/** Only for a direct, local insertion. Not a menu of private facts for the AI. */
export function localTablePoint(ws:SavedWorkspace) {
  const points=selectedLocalRow(ws).filter(entry=>entry.picked);
  if (points.length!==1) return;
  return {...points[0]!.item,preferred:true};
}

/** Offer only deliberately selectable, statically proven facts. Nothing here attaches or sends a value. */
export function listWorkspaceFacts(ws: SavedWorkspace, lang: Lang): WorkspaceFact[] {
  const fr = lang === "fr";
  const items: WorkspaceFact[] = [];
  const add = (value: WorkspaceFact | null) => { if (value) items.push(value); };
  add(fact(ws, ["title"], fr ? "Titre" : "Title", ws.title));
  const protectedWorkspace = isPrivateWorkspace(ws);
  if (!protectedWorkspace) add(fact(ws, ["note"], fr ? "Note de décision" : "Decision note", sanitizeDecisionNote(ws.note)));
  if (ws.run || ws.code.length > MAX_CODE) return items;
  try {
    if (!distinct(split(tokenize(ws.code)).map(item => item.id))) return items;
    const program = readRefineProgram(ws.code);
    const scope = readScope(ws.code, program);
    const protection = protectedWorkspace || scope.visible.some(block => privateTypes.has(block.node.name));
    if (protection) {
      // The local working-table exception never admits notes, raw state, or a second tool.
      const titleOnly = items.filter(item => item.label === (fr ? "Titre" : "Title"));
      items.splice(0, items.length, ...titleOnly);
      add(fact(ws, ["result"], fr ? "Résultat" : "Result", protectedResult(ws, program, scope)));
      if (ws.scenarioId !== "working-table" || scope.visible.length !== 1 || scope.visible[0]?.node.name !== "DataTable") return items;
    }
    const staged: { item: WorkspaceFact; picked: boolean }[] = [];
    for (const item of scope.visible) {
      if (item.node.name === "DataTable") {
        staged.push(...tableFacts(ws, program, scope, item, protection));
      } else if (!protection && item.node.name === "MetricTile") {
        const { args } = item.node;
        if (args.slice(4).every(arg => arg.k === "Null")) add(fact(ws, ["result", item.id], text(args[0]), text(args[1])));
      } else if (!protection) add(renderControl(ws, program, scope, item, lang));
    }
    const points = staged.filter(entry => entry.picked);
    const preferred = points.length === 1 ? points[0] : undefined;
    if (preferred) items.unshift({ ...preferred.item, preferred: true });
    for (const entry of staged) if (entry !== preferred) add(entry.item);
  } catch { /* Broken, oversized or interrupted programs still have their own title. */ }
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.key, (counts.get(item.key) ?? 0) + 1);
  return items.filter(item => counts.get(item.key) === 1).slice(0, MAX_FACTS);
}
