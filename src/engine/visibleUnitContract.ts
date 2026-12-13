import type { ASTNode } from "@openuidev/lang-core";
import { stateField, type InstrumentCall } from "./instrumentContract";
import { convertMeasure, displayedMeasure, measurementConversion, measurementName, monetary } from "./measurementUnits";
import type { readRefineProgram } from "./refineLists";

type Program = ReturnType<typeof readRefineProgram>;
type Calls = ReadonlyMap<string, { owner: string; node: InstrumentCall }>;
const str = (node?: ASTNode) => node?.k === "Str" ? node.v : "";
function num(node?: ASTNode): number | undefined {
  if (node?.k === "Num") return node.v;
  if (node?.k === "UnaryOp" && node.operand.k === "Num" && node.op === "-") return -node.operand.v;
  return undefined;
}

const MONEY_SCALE = 100;
function close(expected: number, actual: number, resolution: number) {
  return Number.isFinite(expected) && Number.isFinite(actual) &&
    Math.abs(expected - actual) <= resolution / 2 + Number.EPSILON * Math.max(1, Math.abs(expected)) * 16;
}
function closeEnough(before: InstrumentCall, after: InstrumentCall, old: number, incoming: number,
  from: string, to: string, rate?: number): boolean {
  const step = num(after.args[5]), low = num(after.args[3]), high = num(after.args[4]);
  const previousMin = num(before.args[3]), previousMax = num(before.args[4]), previousStep = num(before.args[5]);
  const expected = convertMeasure(old, from, to, rate);
  if (low === undefined || high === undefined || step === undefined || previousMin === undefined ||
    previousMax === undefined || previousStep === undefined || expected === undefined || !(step > 0) ||
    !(incoming >= low && incoming <= high && high > low)) return false;
  const resolution = monetary(to) ? 1 / MONEY_SCALE : Number.isInteger(step) ? 1 : 0.01;
  const wasLow = convertMeasure(previousMin, from, to, rate), wasHigh = convertMeasure(previousMax, from, to, rate);
  const wasTick = convertMeasure(previousMin + previousStep, from, to, rate);
  if (wasLow === undefined || wasHigh === undefined || wasTick === undefined) return false;
  // A changed unit also changes the meaning of the interactive range and step.
  // The display precision applies to readouts, not to accepting arbitrary bounds.
  return close(expected, incoming, resolution) && close(wasLow, low, 0.01) && close(wasHigh, high, 0.01) &&
    close(wasTick - wasLow, step, 0.01);
}

/** Units are data: simply changing a displayed symbol corrupts the user's tool. */
export function visibleUnitChanges(previous: Program, before: Calls, after: Calls, state: Record<string, unknown>,
  patch?: Program, instruction?: string, removed?: ReadonlySet<string>) {
  const request = instruction ? measurementConversion(instruction) : null;
  const controls = [...before.entries()].filter(([, { node }]) => node.name === "SliderControl");
  const named = request ? controls.filter(([, { node }]) => measurementName(str(node.args[1])) === request.label) : [];
  const errors: string[] = [];
  const converted = new Map<string, { from: string; to: string }>();
  let targetField = "";
  for (const [identity, { owner, node }] of before) {
    if (removed?.has(owner)) continue;
    const next = after.get(identity)?.node;
    if (node.name === "EnvelopeBoard") {
      const field = stateField(node.args[4]);
      if (Object.hasOwn(state, field) && next?.name === node.name && str(next.args[3]).trim() !== str(node.args[3]).trim()) {
        errors.push("Keep the currency of the edited amounts in " + owner + ".");
      }
      continue;
    }
    if (node.name !== "SliderControl") continue;
    const field = stateField(node.args[2]);
    const targetsThis = named.length === 1 && named[0]?.[0] === identity;
    const old = Object.hasOwn(state, field) ? state[field] : num(previous.get(field)?.node);
    if (typeof old !== "number" || (!targetsThis && !Object.hasOwn(state, field))) continue;
    if (!next || next.name !== node.name) continue;
    const oldUnit = displayedMeasure(str(node.args[6]), str(node.args[7]));
    const newUnit = displayedMeasure(str(next.args[6]), str(next.args[7]));
    const same = oldUnit.unit === newUnit.unit && oldUnit.qualifier === newUnit.qualifier;
    if (same && (!targetsThis || request?.to === oldUnit.unit)) continue;
    const incoming = patch?.get(field)?.node;
    const nextValue = incoming ? num(incoming) : old;
    const shared = controls.filter(([, control]) => stateField(control.node.args[2]) === field).length > 1;
    const difference = /\b(?:difference|delta|variation|écart|offset)\b/iu.test(str(node.args[1])) &&
      /^(?:°C|°F|K)$/u.test(oldUnit.unit);
    const approved = request && targetsThis && !shared && !difference && oldUnit.qualifier === newUnit.qualifier &&
      (!request.from || request.from === oldUnit.unit) && request.to === newUnit.unit && nextValue !== undefined &&
      closeEnough(node, next, old, nextValue, oldUnit.unit, newUnit.unit, request.rate);
    if (!approved) {
      const hint = monetary(oldUnit.unit) || monetary(newUnit.unit) ? " A currency conversion needs an explicit exchange rate." : "";
      errors.push("Keep the quantity, unit and usable range of " + str(node.args[1]) + "." + hint);
      continue;
    }
    targetField = field;
    converted.set(field, { from: oldUnit.unit, to: newUnit.unit });
  }
  if (request && named.length > 1) errors.push("Specify which of the identically named measurements to convert.");
  if (targetField && patch) for (const [key, { node }] of patch) {
    if (key !== targetField && Object.hasOwn(state, key) && key.startsWith("$") &&
      !(node.k === "Num" || node.k === "Str" || node.k === "Bool" ? node.v === state[key] : node.k === "Null" && state[key] === null)) {
      errors.push("Keep the unrelated saved value " + key + " during conversion.");
    }
  }
  return { errors, converted };
}
