import {
  evaluateElementProps, isElementNode, isReactiveAssign, isReactiveSchema, split, tokenize, walkAST,
  type ASTNode, type ElementNode,
} from "@openuidev/lang-core";
import { stateField } from "@/engine/instrumentContract";
import { parseMeasuredText } from "@/engine/measuredText";
import { measureMagnitude, monetary, recognizedMeasureUnit } from "@/engine/measurementUnits";
import { parseFormaProgram } from "@/engine/openuiParser";
import { pickupValue } from "@/engine/pickupValue";
import { readRefineProgram } from "@/engine/refineLists";
import { formatNumber } from "@/openui/format";
import { formaLibrary } from "@/openui/library";

export type NumericReceipt = Readonly<{
  statementId: string;
  field: string;
  name: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  initial: number;
  before: number;
}>;
type Reason = "stale" | "same" | "unclear" | "incompatible" | "bounds" | "step" | "rounded";
export type NumericPickup =
  | { ok: true; value: number; display: string; converted: boolean; stateChanges: Record<string, number> }
  | { ok: false; reason: Reason };

type Program = ReturnType<typeof readRefineProgram>;
type PropsState = Readonly<Record<string, unknown>>;
type Decimal = { ticks: bigint; places: number };
const codeSeal = Symbol("local numeric receipt");
type Sealed = NumericReceipt & { [codeSeal]?: string };
const id = /^[A-Za-z_][\w-]{0,63}$/u;
const fieldId = /^\$[A-Za-z][A-Za-z0-9_]{0,63}$/u;
const childPorts = new Map<string, readonly [number, string]>([
  ["Surface", [0, "children"]], ["ControlPanel", [1, "items"]], ["SectionGrid", [1, "children"]],
]);

const text = (node?: ASTNode) => node?.k === "Str" ? node.v : undefined;
const number = (node?: ASTNode) => node?.k === "Num" ? node.v :
  node?.k === "UnaryOp" && node.op === "-" && node.operand.k === "Num" ? -node.operand.v : undefined;
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
const bareName = (value: string) => value.startsWith("$") ? value : "$" + value;
const visibleText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= 480 && !/[\u0000-\u001f\u007f-\u009f\u2028-\u202e]/u.test(value);

function decimal(raw: string): Decimal | undefined {
  const clean = raw.replace(/\s/gu, "").replace("−", "-").replace(",", ".");
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/iu.exec(clean);
  if (!match?.[2]) return;
  const digits = match[3] ?? "";
  const places = digits.length - Number(match[4] ?? 0);
  if (Math.abs(places) > 20) return;
  const ticks = BigInt((match[1] === "-" ? "-" : "") + match[2] + digits);
  return places < 0 ? { ticks: ticks * 10n ** BigInt(-places), places: 0 } : { ticks, places };
}
const atScale = (value: Decimal, places: number) => value.ticks * 10n ** BigInt(places - value.places);

function onGrid(value: number, min: number, step: number) {
  const point = decimal(String(value)), origin = decimal(String(min)), increment = decimal(String(step));
  if (!point || !origin || !increment || increment.ticks <= 0n) return false;
  const scale = Math.max(point.places, origin.places, increment.places);
  return (atScale(point, scale) - atScale(origin, scale)) % atScale(increment, scale) === 0n;
}

function exactDisplay(value: number, step: number) {
  // Match SliderControl's current displayed precision, not only its underlying store.
  return Number(formatNumber(value, Number.isInteger(step) ? 0 : 2).replace(/,/gu, "")) === value;
}

function exactNumberInText(text: string, value: number) {
  const written = /^[+−-]?[0-9](?:[0-9.,\s]*[0-9])?/u.exec(text.trim())?.[0];
  const exact = written ? decimal(written) : undefined;
  const stored = decimal(String(value));
  if (!exact || !stored) return false;
  const scale = Math.max(exact.places, stored.places);
  return atScale(exact, scale) === atScale(stored, scale);
}

function mentions(node: ASTNode | undefined, field: string, program: Program) {
  if (!node) return false;
  const seen = new Set<string>();
  let hit = false;
  const visit = (item: ASTNode) => {
    if (hit) return;
    if (stateField(item) === field || item.k === "Assign" && bareName(item.target) === field) hit = true;
    if (item.k !== "Ref" || seen.has(item.n)) return;
    seen.add(item.n);
    const referred = program.get(item.n)?.node;
    if (referred) walkAST(referred, visit);
  };
  walkAST(node, visit);
  return hit;
}

function ownership(program: Program, field: string) {
  const incoming = new Map<string, string[]>();
  let writers = 0;
  for (const [owner, { node }] of program) walkAST(node, part => {
    if (part.k === "Ref") {
      const uses = incoming.get(part.n) ?? [];
      uses.push(owner);
      incoming.set(part.n, uses);
    } else if (part.k === "Assign" && bareName(part.target) === field) writers++;
    else if (part.k === "Comp") {
      if (part.name === "Set" && stateField(part.args[0]) === field) writers++;
      if (part.name === "Reset" && part.args.some(arg => stateField(arg) === field)) writers++;
      const props = !part.fn ? formaLibrary.components[part.name]?.props.shape : undefined;
      const schemas = Object.values(props ?? {});
      for (const [i, schema] of schemas.entries()) {
        if (isReactiveSchema(schema) && mentions(part.args[i], field, program)) writers++;
      }
    }
  });
  return { incoming, writers };
}

function renderPath(program: Program, incoming: Map<string, string[]>, statementId: string) {
  const path: string[] = [], visited = new Set<string>();
  let child = statementId;
  while (child !== "root") {
    if (visited.has(child) || path.length >= 5) return;
    visited.add(child);
    const uses = incoming.get(child), parentId = uses?.[0];
    if (uses?.length !== 1 || !parentId) return;
    const parent = program.get(parentId)?.node;
    if (parent?.k !== "Comp" || parent.fn || parentId === "root" && parent.name !== "Surface") return;
    if (parent.name === "SectionGrid" && !["2", "3"].includes(text(parent.args[0]) ?? "")) return;
    const port = childPorts.get(parent.name);
    const children = port ? parent.args[port[0]] : undefined;
    if (children?.k !== "Arr" || !children.els.some(item => item.k === "Ref" && item.n === child)) return;
    path.unshift(child);
    child = parentId;
  }
  return path;
}

function mountedAt(root: ElementNode, path: readonly string[]) {
  let current = root;
  for (const id of path) {
    const port = childPorts.get(current.typeName);
    const children: unknown = port ? current.props[port[1]] : undefined;
    if (!Array.isArray(children)) return;
    const matches = children.filter((node): node is ElementNode => isElementNode(node) && node.statementId === id);
    if (matches.length !== 1 || !matches[0]) return;
    current = matches[0];
  }
  return current.typeName === "SliderControl" ? current : undefined;
}

/** Prove the explicitly named write owner, not a title or a nearby number. */
export function readNumericReceipt(code: string, state: PropsState, statementId: string): NumericReceipt | null {
  if (!id.test(statementId) || statementId === "root" || code.length > 180000) return null;
  try {
    const names = split(tokenize(code)).map(item => item.id);
    if (new Set(names).size !== names.length) return null;
    const program = readRefineProgram(code);
    const slider = program.get(statementId)?.node;
    if (slider?.k !== "Comp" || slider.name !== "SliderControl" || slider.fn || slider.args.length !== 8) return null;
    const args = slider.args;
    const field = stateField(args[2]);
    if (!fieldId.test(field) || field === "$constructor" || field === "$prototype") return null;
    const name = text(args[0]), label = text(args[1]), unit = text(args[7]), prefix = args[6];
    if (!visibleText(name) || !visibleText(label) || !visibleText(unit) ||
        prefix?.k !== "Null" && (prefix?.k !== "Str" || prefix.v.trim() !== "")) return null;
    const canonical = recognizedMeasureUnit(unit);
    if (!canonical || monetary(canonical)) return null;
    const [min, max, step] = args.slice(3, 6).map(number);
    const initial = number(program.get(field)?.node);
    const before = Object.hasOwn(state, field) ? state[field] : initial;
    if (!finite(min) || !finite(max) || !finite(step) || !finite(initial) || !finite(before) || max <= min || step <= 0 ||
        [min, max].some(value => !measureMagnitude(value, canonical)) ||
        [initial, before].some(value => value < min || value > max || !onGrid(value, min, step) || !exactDisplay(value, step))) return null;

    const { incoming, writers } = ownership(program, field);
    if (writers !== 1 || incoming.has("root")) return null;
    const path = renderPath(program, incoming, statementId);
    const parsed = parseFormaProgram(code);
    if (!path || parsed.root?.typeName !== "Surface" || parsed.rootExpression || parsed.meta.incomplete ||
        parsed.meta.errors.length || parsed.meta.unresolved.length ||
        !Object.hasOwn(parsed.stateDeclarations, field) || !Object.is(parsed.stateDeclarations[field], initial)) return null;
    const mounted = mountedAt(parsed.root, path);
    if (!mounted) return null;
    const { props } = evaluateElementProps(mounted, {
      ctx: { getState: key => key === field ? before : parsed.stateDeclarations[key], resolveRef: () => undefined },
      library: formaLibrary, store: null,
    });
    const runtime = props.value;
    if (!isReactiveAssign(runtime) || runtime.target !== field || runtime.expr.k !== "StateRef" || runtime.expr.n !== "$value" ||
        props.name !== name || props.label !== label || props.unit !== unit ||
        props.min !== min || props.max !== max || props.step !== step) return null;
    const receipt: NumericReceipt = { statementId, field, name, label, unit, min, max, step, initial, before };
    return Object.freeze(Object.defineProperty(receipt, codeSeal, { value: code }));
  } catch { return null; }
}

const fail = (reason: Reason): NumericPickup => ({ ok: false, reason });

/** Recheck before preview or confirmation; output describes one state write and never changes code. */
export function prepareNumericPickup(code: string, state: PropsState, receipt: NumericReceipt,
  source: string, lang: "fr" | "en"): NumericPickup {
  if (!receipt || (receipt as Sealed)[codeSeal] !== code) return fail("stale");
  const live = readNumericReceipt(code, state, receipt.statementId);
  if (!live || live.field !== receipt.field || !Object.is(live.before, receipt.before)) return fail("stale");
  return projectNumericPickup(live,source,lang);
}

/** A preview can compare many facts without parsing the program on each row.
 * This pure conversion never confers write access. Confirmation obtains a new receipt. */
export function projectNumericPickup(live:NumericReceipt,source:string,lang:"fr"|"en"):NumericPickup {
  const result = pickupValue(source, live.before + " " + live.unit, lang);
  if (!result.ok) return fail(result.reason);
  const parsed = parseMeasuredText(result.value);
  if (!parsed || parsed.unit !== recognizedMeasureUnit(live.unit) || !finite(parsed.value)) return fail("unclear");
  const value = parsed.value;
  if (value < live.min || value > live.max) return fail("bounds");
  if (!onGrid(value, live.min, live.step)) return fail("step");
  if (!exactDisplay(value, live.step) || !exactNumberInText(result.value, value)) return fail("rounded");
  if (value === live.before) return fail("same");
  const display = String(value).replace(".", lang === "fr" ? "," : ".") + " " + live.unit.trim();
  return { ok: true, value, display, converted: result.converted, stateChanges: { [live.field]: value } };
}
