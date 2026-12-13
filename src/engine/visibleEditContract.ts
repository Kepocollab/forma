import { walkAST, type ASTNode } from "@openuidev/lang-core";
import { type InstrumentCall, stateField } from "./instrumentContract";
import type { readRefineProgram } from "./refineLists";
import { isReadout, readoutChanges } from "./visibleReadouts";
import { visibleUnitChanges } from "./visibleUnitContract";
import { measurementConversion } from "./measurementUnits";
import { readLayout, size } from "@/openui/components/instruments/spatialModel";
import { availableBoardFields, boardOwnershipErrors } from "./instrumentOwnership";

type Program = ReturnType<typeof readRefineProgram>;
type Cabinet = Record<string, unknown>;
export type VisibleEditOptions = {
  liveState: Cabinet;
  patch?: Program;
  valueScope?: Record<string, number>;
  appearanceOnly?: boolean;
  renameTarget?: string;
  retainLabels?: boolean;
  removed?: ReadonlySet<string>;
  removedItem?: { owner: string; removal: { index: number; row: number } };
  instruction?: string;
};

const WRITER_PORTS = new Map<string, readonly number[]>([
  ["ToggleSwitch", [2]], ["SliderControl", [2]], ["SelectControl", [2]], ["ChoiceBar", [2]],
  ["CheckItem", [2]], ["TimelineItem", [4]], ["TimelineBoard", [1]], ["WeightedMatrix", [1]],
  ["MatrixCriterion", [2]], ["ComparisonBoard", [1]], ["BudgetSlice", [2]], ["DataTable", [3]], ["ProjectionChart", [8]],
  ["DayMeasure", [1, 5]], ["EnvelopeBoard", [4]], ["SpatialBoard", [4]], ["MarkupBoard", [1]],
  ["ReviewDeck", [2]], ["PlaceBoard", [2]], ["AssignmentBoard", [1]],
  ["ProjectPlan", [3, 4, 8]], ["PlanTask", [2, 4, 7]], ["PlanIdea", [1]],
  ["QuoteDecision", [3, 4, 5, 6, 7]], ["EvidenceGrid", [3]], ["ChecklistBoard", []],
]);
const object = (value: unknown): Cabinet => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Cabinet : {};
const text = (node?: ASTNode) => node?.k === "Str" ? node.v : undefined;
const number = (node?: ASTNode) => node?.k === "Num" ? node.v : undefined;
const name = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
  .replace(/^["«“]|["»”]$/gu, "").trim();
const label = (node: InstrumentCall) => text(node.args[
  node.name === "TimelineItem" ? 2 :
    /^(?:ToggleSwitch|SliderControl|SelectControl|ChoiceBar|CheckItem|MatrixCriterion|BudgetSlice|PlanTask|PlanIdea)$/.test(node.name) ? 1 : 0
]);
const list = (node?: ASTNode): readonly ASTNode[] => node?.k === "Arr" ? node.els : [];

function activeCalls(program: Program) {
  const seen = new Set<string>();
  const calls = new Map<string, { owner: string; node: InstrumentCall }>();
  function visit(owner: string) {
    const statement = program.get(owner);
    if (!statement || seen.has(owner)) return;
    seen.add(owner);
    const positions = new Map<string, number>();
    walkAST(statement.node, node => {
      if (node.k === "Ref") visit(node.n);
      if (node.k === "Comp" && !node.fn && (WRITER_PORTS.has(node.name) || isReadout(node.name))) {
        const position = positions.get(node.name) ?? 0;
        positions.set(node.name, position + 1);
        calls.set(owner + "#" + node.name + "#" + position, { owner, node });
      }
    });
  }
  visit("root");
  return calls;
}

/** A unit change is never approval to reset an unrelated numeric field. */
export function conversionFields(original:Program,next:Program,patch:Program,instruction:string,local:Cabinet) {
  return visibleUnitChanges(original,activeCalls(original),activeCalls(next),local,patch,instruction).converted;
}

export const visibleCustomFields = availableBoardFields;

function actualValue(state: Cabinet, patch: Program | undefined, field: string) {
  const next = patch?.get(field)?.node;
  if (next?.k === "Num" || next?.k === "Str" || next?.k === "Bool") return next.v;
  if (next?.k === "Null") return null;
  return state[field];
}

function inBounds(before: InstrumentCall, after: InstrumentCall, value: unknown) {
  if (typeof value !== "number") return true;
  if (after.name === "DayMeasure") {
    const newMax = number(after.args[2]);
    if (newMax === number(before.args[2])) return true;
    return newMax !== undefined && value >= 0 && value <= Math.min(365, Math.max(1, Math.round(newMax) || 30));
  }
  if (after.name === "SliderControl") {
    const lower = number(after.args[3]), upper = number(after.args[4]);
    if (lower === number(before.args[3]) && upper === number(before.args[4])) return true;
    if (lower === undefined || upper === undefined) return false;
    return value >= lower && value <= (upper > lower ? upper : lower + 1);
  }
  return true;
}

function groupNames(envelope: InstrumentCall) {
  return new Set([...new Set(list(envelope.args[2]).flatMap(node => text(node)?.trim().slice(0, 40) || []))].slice(0, 4));
}

function shownEnvelopes(envelope: InstrumentCall, groups: ReadonlySet<string>) {
  const visible = new Map<string, number>();
  list(envelope.args[1]).slice(0, 24).forEach((node, index) => {
    if (node.k !== "Obj") return;
    const record = new Map(node.entries);
    const id = text(record.get("id")), group = text(record.get("group"));
    if (id && group && groups.has(group) && !visible.has(id)) visible.set(id, index);
  });
  return visible;
}

function retainsEnvelopeEdits(before: InstrumentCall, after: InstrumentCall, raw: unknown, removedRow?: number) {
  if (typeof raw !== "string" || !raw) return true;
  let data: Cabinet;
  try { data = object(JSON.parse(raw)); } catch { return true; }
  const moves = Object.hasOwn(data, "moves") || Object.hasOwn(data, "amounts") ? object(data.moves) : data;
  const authoredIds = new Set([...Object.keys(moves), ...Object.keys(object(data.amounts))]);
  const beforeGroups = groupNames(before), afterGroups = groupNames(after);
  const previous = shownEnvelopes(before, beforeGroups), next = shownEnvelopes(after, afterGroups);
  for (const id of authoredIds) {
    const row = previous.get(id);
    if (row === undefined || row === removedRow) continue;
    if (!next.has(id)) return false;
    const destination = moves[id];
    if (typeof destination === "string" && beforeGroups.has(destination) && !afterGroups.has(destination)) return false;
  }
  return true;
}

function retainsSpatialEdits(before: InstrumentCall, after: InstrumentCall, state: Cabinet, field: string, patch?: Program) {
  const beforeItems = list(before.args[3]).flatMap((el) => {
    if (el.k !== "Obj") return [];
    const id = text(new Map(el.entries).get("id"));
    return id ? [id] : [];
  });
  const afterItems = new Set(list(after.args[3]).flatMap((el) => {
    if (el.k !== "Obj") return [];
    const id = text(new Map(el.entries).get("id"));
    return id ? [id] : [];
  }));
  if (beforeItems.some((id) => !afterItems.has(id))) return false;
  const raw = actualValue(state, patch, field);
  if (typeof raw !== "string" || !raw) return true;
  const widthM = number(after.args[1]) ?? 0, heightM = number(after.args[2]) ?? 0;
  const afterLayout = readLayout(raw);
  if (typeof state[field] === "string" && state[field]) {
    const beforeLayout = readLayout(state[field] as string);
    for (const [id, piece] of Object.entries(beforeLayout.pieces)) {
      if ((piece.placed || piece.name) && !Object.hasOwn(afterLayout.pieces, id)) return false;
    }
  }
  if (widthM > 0 && heightM > 0) {
    for (const piece of Object.values(afterLayout.pieces)) {
      if (piece.x < -0.02 || piece.x > widthM + 0.02 || piece.y < -0.02 || piece.y > heightM + 0.02) return false;
      if (size(piece.w) !== null && piece.w! > widthM + 0.02) return false;
      if (size(piece.h) !== null && piece.h! > heightM + 0.02) return false;
    }
  }
  return true;
}

function sameStateEntry(value: unknown, node?: ASTNode) {
  return node?.k === "Null" ? value === null :
    (node?.k === "Str" || node?.k === "Num" || node?.k === "Bool") && node.v === value;
}

/** Protect what the user sees, not merely the original variable names or JSON keys. */
export function visibleEditErrors(previous: Program, revised: Program, options: VisibleEditOptions) {
  const { liveState, patch, valueScope, appearanceOnly, renameTarget, retainLabels, removed, removedItem, instruction } = options;
  const before = activeCalls(previous), after = activeCalls(revised);
  const hasSpatialPatch = Boolean(patch && [...before.values()].some(({ node }) =>
    node.name === "SpatialBoard" && Boolean(stateField(node.args[4]) && patch.has(stateField(node.args[4])!))));
  if (!Object.keys(liveState).length && !valueScope && !hasSpatialPatch && !(instruction && measurementConversion(instruction))) return [];
  const units = visibleUnitChanges(previous, before, after, liveState, patch, instruction, removed);
  const readouts = readoutChanges(previous, revised, before, after, liveState, instruction, units.converted, removed);
  const errors = [...units.errors, ...readouts.errors, ...boardOwnershipErrors(previous, revised, liveState, removed)];
  const authored = new Set<string>();
  const readable = new Set<string>();
  for (const [identity, { owner, node }] of before) {
    if (removed?.has(owner)) continue;
    const next = after.get(identity)?.node;
    for (const index of WRITER_PORTS.get(node.name) ?? []) {
      const field = stateField(node.args[index]);
      if (!field) continue;
      readable.add(field);
      if (node.name === "SpatialBoard" && next && !retainsSpatialEdits(node, next, liveState, field, patch)) {
        errors.push("Keep untouched placed and custom pieces inside " + owner + " ($layout JSON) with valid coordinates inside the room.");
      }
      if (!Object.hasOwn(liveState, field)) continue;
      authored.add(field);
      if (!next || next.name !== node.name || stateField(next.args[index]) !== field) {
        errors.push("Keep " + field + " connected to the original working control " + owner + ".");
        continue;
      }
      const caption = label(node);
      const lockedLabel = retainLabels || appearanceOnly && (!caption || !renameTarget || name(caption) !== name(renameTarget)) ||
        valueScope && !Object.hasOwn(valueScope, field);
      if (caption !== undefined && lockedLabel && label(next) !== caption) {
        errors.push("Keep the visible label of the unrelated control " + owner + ".");
      }
      if (!inBounds(node, next, actualValue(liveState, patch, field))) {
        errors.push("Keep the edited value of " + owner + " inside its visible range.");
      }
      if (node.name === "EnvelopeBoard" && typeof liveState[field] === "string") {
        const row = removedItem?.owner === owner && removedItem.removal.index === 1 ? removedItem.removal.row : undefined;
        if (!retainsEnvelopeEdits(node, next, liveState[field], row)) {
          errors.push("Keep the edited rows and saved destination groups in " + owner + ".");
        }
      }
    }
  }
  if (patch && (valueScope || appearanceOnly || readouts.explicitFormula)) {
    for (const [field, { node }] of patch) {
      if (!authored.has(field) || (valueScope && Object.hasOwn(valueScope, field))) continue;
      if (!sameStateEntry(liveState[field], node)) errors.push("Do not reset the unrelated saved value " + field + ".");
    }
    for (const [field, value] of Object.entries(valueScope ?? {})) {
      if (readable.has(field) && actualValue(liveState, patch, field) !== value) {
        errors.push("Set the requested value " + field + " without changing a different control.");
      }
    }
  }
  return [...new Set(errors)];
}
