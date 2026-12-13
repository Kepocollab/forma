import { isElementNode, split, tokenize, walkAST, type ASTNode } from "@openuidev/lang-core";
import { parseFormaProgram } from "@/engine/openuiParser";
import { readRefineProgram } from "@/engine/refineLists";

export type ReviewDeckEditWitness = { statementId: string; field: string; initial:string };

const MAX_PROGRAM = 180000;
const ID = /^[A-Za-z_]\w*$/u;
const FIELD = /^\$[A-Za-z_]\w*$/u;
const childPort = new Map([["Surface",0], ["SectionGrid",1], ["ControlPanel",1], ["Disclosure",1]]);
type Program = ReturnType<typeof readRefineProgram>;

const withDollar = (name: string) => name.startsWith("$") ? name : "$" + name;

function rendersChild(parent: ASTNode | undefined, child: string) {
  if (parent?.k !== "Comp" || parent.fn) return false;
  const port = childPort.get(parent.name);
  if (port === undefined) return false;
  const children = parent.args[port];
  return children?.k === "Arr" && children.els.some(item => item.k === "Ref" && item.n === child);
}

function hasSingleRenderPath(program: Program, parents: Map<string, string[]>, statementId: string) {
  const visited = new Set<string>();
  let current = statementId;
  while (current !== "root") {
    if (visited.has(current)) return false;
    visited.add(current);
    const inbound = parents.get(current);
    const owner = inbound?.[0];
    if (!owner || inbound.length !== 1 || !rendersChild(program.get(owner)?.node, current)) return false;
    current = owner;
  }
  return true;
}

function isDeckState(value: string) {
  if (value === "") return true;
  try {
    const decoded: unknown = JSON.parse(value);
    return decoded !== null && typeof decoded === "object" && !Array.isArray(decoded);
  } catch { return false; }
}

type StringInstrument="ReviewDeck"|"AssignmentBoard";
function mountedCount(value: unknown, statementId: string, kind:StringInstrument): number {
  if (Array.isArray(value)) return value.reduce<number>((count, child) =>
    count > 1 ? count : count + mountedCount(child, statementId, kind), 0);
  if (!isElementNode(value)) return 0;
  const own = value.typeName === kind && value.statementId === statementId ? 1 : 0;
  return own + mountedCount(Object.values(value.props), statementId, kind);
}

/**
 * A witness for local edits on one named, directly bound instrument. The
 * caller must also check the current workspace, exact pair/revision and
 * whether edits are allowed there. Nothing here writes code or sends data.
 */
function stringWitness(code:string,statementId:string|undefined,kind:StringInstrument):ReviewDeckEditWitness|null {
  if (!statementId || !ID.test(statementId) || code.length > MAX_PROGRAM) return null;
  const raw = split(tokenize(code));
  // readRefineProgram uses last assignment wins. Ambiguous ownership is not editable.
  if (new Set(raw.map(statement => statement.id)).size !== raw.length) return null;
  const program = readRefineProgram(code);
  const root = program.get("root")?.node, deck = program.get(statementId)?.node;
  if (root?.k !== "Comp" || root.fn || root.name !== "Surface" ||
      deck?.k !== "Comp" || deck.fn || deck.name !== kind) return null;
  const binding = deck.args[kind==="ReviewDeck" ? 2 : 1];
  if (binding?.k !== "StateRef") return null;
  const field = withDollar(binding.n);
  if (!FIELD.test(field) || /^\$(?:__openui_.*|__proto__|constructor|prototype)$/u.test(field)) return null;
  const initializer = program.get(field)?.node;
  if (initializer?.k !== "Str" || !isDeckState(initializer.v)) return null;

  const parents = new Map<string, string[]>();
  let claims = 0;
  for (const [owner, statement] of program) walkAST(statement.node, node => {
    if (node.k === "Ref") {
      const incoming = parents.get(node.n) ?? [];
      incoming.push(owner);
      parents.set(node.n, incoming);
    } else if (node.k === "StateRef" && withDollar(node.n) === field) claims++;
  });
  // Count every use, even in hidden declarations or actions. A shared
  // ancestor has multiple render edges even when the deck itself has one.
  if (claims !== 1 || !hasSingleRenderPath(program, parents, statementId)) return null;
  const parsed = parseFormaProgram(code);
  if (parsed.rootExpression || parsed.meta.incomplete || parsed.meta.errors.length || parsed.meta.unresolved.length ||
      !Object.hasOwn(parsed.stateDeclarations, field) || parsed.stateDeclarations[field] !== initializer.v ||
      mountedCount(parsed.root, statementId, kind) !== 1) return null;
  return { statementId, field, initial:initializer.v };
}

export function getReviewDeckEditWitness(code:string,statementId:string|undefined) {
  return stringWitness(code,statementId,"ReviewDeck");
}
export function getAssignmentEditWitness(code:string,statementId:string|undefined) {
  return stringWitness(code,statementId,"AssignmentBoard");
}
