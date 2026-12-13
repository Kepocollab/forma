import { mergeStatements } from "@openuidev/react-lang";
import { walkAST, type ASTNode } from "@openuidev/lang-core";
import { stateField, type InstrumentCall } from "./instrumentContract";
import { convertMeasure, displayedMeasure, measurementConversion, measurementName, monetary, unitKey } from "./measurementUnits";
import { readRefineProgram } from "./refineLists";
import { guardDestructivePatch, validateOpenUiProgram } from "./liveRepair";
import { CURRENCY_CLARIFY, currencyDisplaySymbol } from "./codeRewrite";

const numeric = (node?: ASTNode): number | undefined => node?.k === "Num" ? node.v :
  node?.k === "UnaryOp" && node.op === "-" && node.operand.k === "Num" ? -node.operand.v : undefined;
const text = (node?: ASTNode) => node?.k === "Str" ? node.v : "";
const parseLiteral = (source: string): unknown => { try { return JSON.parse(source); } catch { return undefined; } };
const staticUnit = (node?: ASTNode) => node === undefined || node.k === "Null" || node.k === "Str";
const precise = (value: number) => Number(value.toPrecision(14));
const directReadouts = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@(?:FormatCurrency|FormatCents)\(\s*([$]?[A-Za-z_]\w*)\s*(?:,\s*("(?:\\.|[^"\\])*"|null)\s*)?\)|([$]?[A-Za-z_]\w*)\s*\+\s*("(?:\\.|[^"\\])*")/g;
type Program = ReturnType<typeof readRefineProgram>;

function reachableSlider(program: Program, label: string) {
  const visited = new Set<string>();
  const matches: { owner: string; control: InstrumentCall; standalone: boolean }[] = [];
  function visit(owner: string) {
    if (visited.has(owner)) return;
    visited.add(owner);
    const statement = program.get(owner);
    if (!statement) return;
    walkAST(statement.node, node => {
      if (node.k === "Ref") visit(node.n);
      if (node.k === "Comp" && node.name === "SliderControl" && measurementName(text(node.args[1])) === label) {
        // Keep the original statement and any other control unchanged.
        matches.push({ owner, control: node, standalone: statement.node === node });
      }
    });
  }
  visit("root");
  return matches.length === 1 && matches[0]?.standalone ? matches[0] : undefined;
}

function resolveBinding(program: Program, symbol: string) {
  let key = symbol;
  for (let hop = 0; hop < 24; hop++) {
    if (key.startsWith("$")) return key;
    const node = program.get(key)?.node;
    if (node?.k === "Ref") key = node.n;
    else return stateField(node);
  }
  return "";
}

function alignReadouts(program: Program, source: string, field: string, from: string, to: string) {
  return source.replace(directReadouts, (raw: string, fnRef?: string, unitRaw?: string, suffixRef?: string, suffixRaw?: string) => {
    if (fnRef && resolveBinding(program, fnRef) === field) {
      const fmt = raw.startsWith("@FormatCents(") ? "FormatCents" : "FormatCurrency";
      const previous = unitRaw && unitRaw.startsWith('"') ? parseLiteral(unitRaw) : fmt === "FormatCents" ? "€" : "$";
      const symbol = currencyDisplaySymbol(to);
      if (symbol && typeof previous === "string" && unitKey(previous) === from) return "@" + fmt + "(" + fnRef + ", " + JSON.stringify(symbol) + ")";
    }
    if (suffixRef && suffixRaw && resolveBinding(program, suffixRef) === field) {
      const previous = parseLiteral(suffixRaw);
      if (typeof previous === "string" && unitKey(previous) === from) return suffixRef + " + " + JSON.stringify(" " + (currencyDisplaySymbol(to) ?? to));
    }
    return raw;
  });
}

export function instantMeasurementChange(code: string, instruction: string, liveState?: Record<string, unknown>) {
  const request = measurementConversion(instruction);
  if (!request) return null;
  const program = readRefineProgram(code);
  const target = reachableSlider(program, request.label);
  if (!target) return null;
  const { owner, control: { args } } = target;
  const field = stateField(args[2]);
  const from = displayedMeasure(text(args[6]), text(args[7]));
  const previous = liveState?.[field] ?? numeric(program.get(field)?.node);
  const oldLow = numeric(args[3]), oldHigh = numeric(args[4]), oldTick = numeric(args[5]);
  const failure = "This change would alter linked quantities; the previous tool was kept.";
  if (monetary(from.unit) && monetary(request.to) && from.unit !== request.to && request.rate === undefined) return CURRENCY_CLARIFY;
  if (!field || typeof previous !== "number" || oldLow === undefined || oldHigh === undefined || oldTick === undefined ||
    !staticUnit(args[6]) || !staticUnit(args[7]) || from.unit === request.to ||
    (request.from && request.from !== from.unit)) return null;
  const values = [previous, oldLow, oldHigh, oldLow + oldTick].map(value => convertMeasure(value, from.unit, request.to, request.rate));
  const [settled, low, high, tick] = values;
  if (settled === undefined || low === undefined || high === undefined || tick === undefined || tick <= low) return failure;
  const stateValue = monetary(request.to) ? precise(Math.round(settled * 100) / 100) : precise(settled);
  const destination = currencyDisplaySymbol(request.to);
  const prefix = destination ?? (from.qualifier ? text(args[6]) : "");
  const suffix = destination ? from.qualifier : request.to;
  const updated = owner + " = SliderControl(" + [
    JSON.stringify(text(args[0])), JSON.stringify(text(args[1])), field, precise(low), precise(high), precise(tick - low),
    JSON.stringify(prefix), JSON.stringify(suffix),
  ].join(", ") + ")";
  const entries = [...program];
  const revised = entries.map(([key, { source }]) => key === owner ? updated : key === field ?
    field + " = " + stateValue : alignReadouts(program, source, field, from.unit, request.to));
  const patchCode = revised.filter((source, index) => source !== entries[index]?.[1].source).join("\n");
  if (!patchCode) return null;
  const mergedCode = mergeStatements(code, patchCode, "root");
  const guard = guardDestructivePatch({ currentCode: code, patchCode, mergedCode, instruction, liveState });
  if (guard.shouldRepair || !validateOpenUiProgram(mergedCode).ok) return failure;
  return { mergedCode, patchCode, stateChanges: { [field]: stateValue } };
}
