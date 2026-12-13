import type { ASTNode } from "@openuidev/lang-core";
import { stateField, type InstrumentCall } from "./instrumentContract";
import { requestedCalculation, unitKey } from "./measurementUnits";
import type { readRefineProgram } from "./refineLists";
type Program = ReturnType<typeof readRefineProgram>;
type Calls = ReadonlyMap<string, { owner: string; node: InstrumentCall }>;

const READ_PORTS: Readonly<Record<string, number[]>> = {
  MetricTile: [1], ProjectionChart: [1, 2, 3, 4, 5], SparkBar: [1, 2], BudgetSplit: [1, 2, 4],
};
const READ_FORMATTERS: Readonly<Record<string, string>> = { FormatCurrency: "$", FormatCents: "€", FormatMinutes: "min", HoursPerDay: "h/day" };
export function isReadout(component: string): boolean { return Object.hasOwn(READ_PORTS, component); }
const str = (node?: ASTNode) => node?.k === "Str" ? node.v : undefined;

function expression(program: Program, ports: unknown[]) {
  // Ref aliases do not change a calculation. Bound unfolding so generated
  // alias chains cannot turn a review of one chart into unbounded traversal.
  let budget = 2000;
  let complete = true;
  const touched = new Set<string>();
  const active = new Set<string>();
  const memo = new Map<string, unknown>();
  function expand(value: unknown): unknown {
    if (--budget < 0) { complete = false; return null; }
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(expand);
    const candidate = value as Record<string, unknown>;
    if (candidate.k === "StateRef" && typeof candidate.n === "string") touched.add(candidate.n.startsWith("$") ? candidate.n : "$" + candidate.n);
    if (candidate.k === "Ref" && typeof candidate.n === "string") {
      const key = candidate.n;
      if (memo.has(key)) return memo.get(key);
      if (active.has(key)) { complete = false; return null; }
      const referenced = program.get(key);
      if (!referenced) { complete = false; return value; }
      active.add(key);
      // Reuse computed subtree checks in memory but do not serialize a repeated
      // subtree as a potentially exponential flattened JSON document.
      const expanded = expand(referenced.node);
      active.delete(key); memo.set(key, expanded);
      return expanded;
    }
    return Object.fromEntries(Object.entries(candidate)
      .filter(([key]) => key !== "componentId")
      .map(([key, child]) => [key, expand(child)]));
  }
  return { shape: expand(ports), touched, complete };
}

function equal(a: unknown, b: unknown, seen = new WeakMap<object, WeakSet<object>>()): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const pairs = seen.get(a);
  if (pairs?.has(b)) return true;
  if (pairs) pairs.add(b); else seen.set(a, new WeakSet([b]));
  const left = Object.entries(a), right = Object.entries(b);
  return left.length === right.length && left.every(([key, value], index) => key === right[index]?.[0] && equal(value, right[index]?.[1], seen));
}

function dereference(program: Program, node?: ASTNode) {
  let next = node;
  for (let hop = 0; hop < 32 && next?.k === "Ref"; hop++) next = program.get(next.n)?.node;
  return next;
}

function display(program: Program, component: InstrumentCall) {
  const node = dereference(program, component.args[1]);
  if (component.name === "ProjectionChart") return { units: [str(component.args[5]) ?? "", str(component.args[2]) ?? ""] };
  if (component.name === "BudgetSplit") return { units: [str(component.args[2]) ?? "", str(component.args[4]) ?? ""] };
  if (component.name !== "MetricTile") return { units: [] };
  if (node?.k === "Comp" && node.fn && Object.hasOwn(READ_FORMATTERS, node.name)) {
    return { units: [unitKey(str(node.args[1]) || READ_FORMATTERS[node.name] || "")], kind: node.name,
      direct: stateField(dereference(program, node.args[0])) };
  }
  if (node?.k === "BinOp" && node.op === "+" && node.right.k === "Str") {
    return { units: [unitKey(node.right.v)], kind: "suffix", direct: stateField(dereference(program, node.left)) };
  }
  return { units: [], direct: stateField(node) };
}

type Conversion = { from: string; to: string };
export function readoutChanges(previous: Program, revised: Program, before: Calls, after: Calls,
  state: Record<string, unknown>, instruction?: string, converted?: ReadonlyMap<string, Conversion>, removed?: ReadonlySet<string>) {
  const errors: string[] = [];
  let explicitFormula = false;
  for (const [identity, { owner, node }] of before) {
    if (!isReadout(node.name) || removed?.has(owner)) continue;
    const indexes = READ_PORTS[node.name] ?? [];
    const old = expression(previous, indexes.map(index => node.args[index]));
    if (![...old.touched].some(key => typeof state[key] === "number" || converted?.has(key))) continue;
    const next = after.get(identity)?.node;
    const label = str(node.args[0]) ?? owner;
    const oldDisplay = display(previous, node);
    const current = next?.name === node.name ? expression(revised, indexes.map(index => next.args[index])) : undefined;
    const newDisplay = next?.name === node.name ? display(revised, next) : null;
    const convertedInputs = [...old.touched].filter(key => converted?.has(key));
    if (convertedInputs.length && newDisplay && oldDisplay.direct && newDisplay.direct === oldDisplay.direct && newDisplay.kind === oldDisplay.kind) {
      const migration = converted?.get(oldDisplay.direct);
      if (migration && oldDisplay.units[0] === migration.from && newDisplay.units[0] === migration.to) continue;
    }
    if (!convertedInputs.length && current?.complete && old.complete && equal(old.shape, current.shape)) continue;
    if (!convertedInputs.length && newDisplay && current?.complete && current.touched.size > 0 &&
      requestedCalculation(instruction, label) && next && str(next.args[0]) === label && equal(oldDisplay.units, newDisplay.units)) {
      explicitFormula = true;
      continue;
    }
    errors.push("Keep the live calculation and units of " + label + "; name that calculation if you want to change it.");
  }
  return { errors, explicitFormula };
}
