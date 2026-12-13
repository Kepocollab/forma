import type { ASTNode } from "@openuidev/lang-core";
import {
  assignmentLabelKey, assignmentRuleConflict, assignmentStructureConflict, readSpec, type AssignmentSpec,
} from "@/composition/assignments";

export type InstrumentCall = Extract<ASTNode, {k: "Comp"}>;

// These fields hold structured user state with different schemas. Reading a
// numeric variable in a readout is allowed; two tools writing one JSON field is not.
const JSON_FIELDS = new Map<string, number>([
  ["SpatialBoard", 4], ["EnvelopeBoard", 4], ["DayMeasure", 5], ["ReviewDeck", 2],
  ["MarkupBoard", 1], ["PlaceBoard", 2], ["AssignmentBoard", 1],
]);

export function stateField(node?: ASTNode): string {
  return node?.k === "StateRef" ? (node.n.startsWith("$") ? node.n : "$" + node.n) : "";
}

export function instrumentBinding(node: ASTNode): string {
  if (node.k !== "Comp") return "";
  const index = JSON_FIELDS.get(node.name);
  return index === undefined ? "" : stateField(node.args[index]);
}

export function instrumentBindingCounts(calls: Iterable<ASTNode>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const call of calls) {
    const key = instrumentBinding(call);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function assignmentSpec(node?: ASTNode) {
  return node?.k === "Str" ? readSpec(node.v) : null;
}

function covers<T>(previous: readonly T[], next: readonly T[], key: (entry: T) => string) {
  const counts = new Map<string, number>();
  for (const entry of next) {
    const id = key(entry);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return previous.every(entry => {
    const id = key(entry), left = counts.get(id) ?? 0;
    if (left === 0) return false;
    counts.set(id, left - 1);
    return true;
  });
}

function sameBag<T>(first: readonly T[], second: readonly T[], key: (entry: T) => string) {
  return first.length === second.length && covers(first, second, key);
}

const ruleKey = ({ a, b, relation }: AssignmentSpec["rules"][number]) =>
  JSON.stringify([[a, b].sort(), relation]);

function assignmentRules(spec: AssignmentSpec): string[] {
  const counts = new Map<string, number>();
  for (const { name } of spec.people) {
    const label = assignmentLabelKey(name);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const people = new Map(spec.people.map(person => {
    const label = assignmentLabelKey(person.name);
    // A unique label can carry identity across generated ids. An identical label cannot.
    return [person.id, JSON.stringify([label, counts.get(label) === 1 ? null : person.id])] as const;
  }));
  return spec.rules.map(({ a, b, relation }) => ruleKey({ a: people.get(a)!, b: people.get(b)!, relation }));
}

function preservesRuleIntegrity(before: AssignmentSpec, after: AssignmentSpec): boolean {
  const oldIds = new Set(before.people.map(({ id }) => id)), newIds = new Set(after.people.map(({ id }) => id));
  const oldIssues = before.rules.filter(rule => assignmentRuleConflict(oldIds, rule));
  const newIssues = after.rules.filter(rule => assignmentRuleConflict(newIds, rule));
  // Unrelated edits may retain old defects, not introduce or silently rebind them.
  for (const { a, b } of oldIssues) {
    if ((!oldIds.has(a) && newIds.has(a)) || (!oldIds.has(b) && newIds.has(b))) return false;
  }
  return covers(newIssues, oldIssues, ruleKey);
}

/** Model IDs can differ only when the same visible name uniquely proves each rule endpoint. */
export function matchesAssignment(expected: AssignmentSpec, actual: AssignmentSpec): boolean {
  return !assignmentStructureConflict(expected) && !assignmentStructureConflict(actual) &&
    expected.limit === actual.limit &&
    sameBag(expected.groups, actual.groups, group => String(group.cap)) &&
    sameBag(expected.people, actual.people, person => assignmentLabelKey(person.name)) &&
    sameBag(assignmentRules(expected), assignmentRules(actual), rule => rule);
}

const scalar = (node?: ASTNode) => {
  if (node?.k === "Str" || node?.k === "Num") return node.v;
  if (node?.k === "Null") return null;
  return undefined;
};

const array = (node?: ASTNode): readonly ASTNode[] => node?.k === "Arr" ? node.els : [];
const record = (node: ASTNode): Record<string, ReturnType<typeof scalar>> => node.k === "Obj" ? Object.fromEntries(node.entries.map(([key, value]) => [key, scalar(value)])) : {};
const recordKey = (keys: string[]) => (node: ASTNode) => {
  const row = record(node);
  return JSON.stringify(keys.map(key => row[key]));
};

const KNOWN_ROWS = new Map<string, { index: number; label: string; fields: string[] }>([
  ["SpatialBoard", {index: 3, label: "label", fields: ["id", "kind", "label", "w", "h"]}],
  ["EnvelopeBoard", {index: 1, label: "label", fields: ["id", "label", "amount", "group"]}],
  ["DayMeasure", {index: 4, label: "label", fields: ["id", "label", "daysBefore"]}],
  ["ReviewDeck", {index: 1, label: "question", fields: ["question", "answer"]}],
]);

export type AllowedItemRemoval = { index: number; row: number };

export function knownInstrumentItems(call: InstrumentCall): Array<{ name: string; item: AllowedItemRemoval }> {
  if (call.name === "AssignmentBoard") return (assignmentSpec(call.args[0])?.fields ?? []).map(({name}, row) =>
    ({ name, item: { index: 0, row } }));
  if (call.name === "PlaceBoard") return array(call.args[0]).flatMap((node, row) =>
    node.k === "Str" ? [{ name: node.v, item: { index: 0, row } }] : []);
  const rows = KNOWN_ROWS.get(call.name);
  return rows ? array(call.args[rows.index]).flatMap((node, row) => {
    const name = record(node)[rows.label];
    return typeof name === "string" ? [{ name, item: { index: rows.index, row } }] : [];
  }) : [];
}

export function isAddition(instruction: string): boolean {
  const plain = instruction.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim();
  const addition = /^(?:(?:please|stp|can you|could you|peux-tu|pourrais-tu)[\s,]+)*(?:add|include|append|ajoute[rz]?|rajoute[rz]?|ajoutons|inclus|insere[rz]?)\s+/iu;
  const mixed = /(?:[;\n.]|\b(?:and|then|et|puis)\b)\s*(?:also\s+)?(?:remove|delete|drop|replace|rename|change|swap|retire[rz]?|supprime[rz]?|remplace[rz]?|change[rz]?|renomme[rz]?)\b/iu;
  return addition.test(plain) && !mixed.test(plain);
}

/** Guard additive work, but permit someone to deliberately rename, move or replace a row. */
export function keepsInstrumentData(before: InstrumentCall, after: InstrumentCall, removed?: AllowedItemRemoval): boolean {
  const same = (index: number) => scalar(before.args[index]) === scalar(after.args[index]);
  const keep = (_entry: unknown, row: number, index: number) => !removed || removed.index !== index || removed.row !== row;
  const previous = (index: number) => array(before.args[index]).filter((node, row) => keep(node, row, index));
  const includesValues = (index: number) =>
    covers(previous(index), array(after.args[index]), node => JSON.stringify(scalar(node)) ?? "?");
  const rows = KNOWN_ROWS.get(before.name);
  if (rows && !covers(previous(rows.index), array(after.args[rows.index]), recordKey(rows.fields))) return false;
  switch (before.name) {
    case "SpatialBoard": return same(1) && same(2);
    case "EnvelopeBoard": return same(3) && same(6) && includesValues(2);
    case "DayMeasure": {
      const was = scalar(before.args[2]), now = scalar(after.args[2]);
      return typeof was !== "number" || typeof now === "number" && now >= was;
    }
    case "PlaceBoard": return includesValues(0);
    case "AssignmentBoard": {
      const was = assignmentSpec(before.args[0]), now = assignmentSpec(after.args[0]);
      return !was || !!now && was.limit === now.limit &&
        covers(was.people, now.people, ({id, name}) => JSON.stringify([id, name])) &&
        covers(was.groups, now.groups, ({id, name, cap}) => JSON.stringify([id, name, cap])) &&
        covers(was.fields.filter((entry, row) => keep(entry, row, 0)), now.fields, ({id, name}) => JSON.stringify([id, name])) &&
        covers(was.rules, now.rules, ruleKey) && preservesRuleIntegrity(was, now);
    }
    default: return true;
  }
}
