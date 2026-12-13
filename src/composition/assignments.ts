import { z } from "zod";

export const assignmentSpecShape = z.object({
  lang: z.enum(["fr", "en"]),
  title: z.string().max(80),
  limit: z.number().int().min(0).max(24),
  groups: z.array(z.object({ id: z.string(), name: z.string().max(48), cap: z.number().int().min(1).max(16) })).min(2).max(8),
  people: z.array(z.object({ id: z.string(), name: z.string().max(48) })).max(24),
  rules: z.array(z.object({ a: z.string(), b: z.string(), relation: z.enum(["together", "apart"]) })).max(32),
  fields: z.array(z.object({ id: z.string(), name: z.string().max(48) })).max(5),
});
export type AssignmentSpec = z.infer<typeof assignmentSpecShape>;
type Person = AssignmentSpec["people"][number];
const stateShape = z.object({
  extra: z.array(z.object({ id: z.string(), name: z.string().max(48) })).max(24),
  slots: z.record(z.string(), z.string()),
  values: z.record(z.string(), z.record(z.string(), z.string().max(80))).default({}),
});
export type AssignmentState = z.infer<typeof stateShape>;
export type Slots = AssignmentState["slots"];

const namePattern = /^[\p{L}][\p{L}\p{M}\d'’\- ]{0,47}$/u;
export const validName = (name: string) => namePattern.test(name.trim());
export const nameKey = (name: string) => name.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").trim();
export const assignmentLabelKey = (name: string) => name.normalize("NFC").trim();
export function validAssignmentLabel(value: string): boolean {
  const name = value.trim();
  return name.length <= 48 && /[^\s\p{Cf}]/u.test(name) &&
    !/[\p{Cc}\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(value);
}
export const safeJson = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; } };
export function readSpec(text: string): AssignmentSpec | null {
  const shape = assignmentSpecShape.safeParse(safeJson(text));
  if (!shape.success) return null;
  const s = shape.data;
  if (new Set(s.people.map(p => p.id)).size !== s.people.length ||
      new Set(s.fields.map(f => f.id)).size !== s.fields.length ||
      new Set(s.groups.map(g => g.id)).size !== s.groups.length) return null;
  return s;
}
const emptyState = (): AssignmentState => ({ extra: [], slots: {}, values: {} });
const validId = (id: string) => id.trim().length > 0 && !Object.hasOwn(Object.prototype, id);
const plainRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const recordKeysAccepted = (value: unknown): value is Record<string, unknown> =>
  plainRecord(value) && Object.keys(value).every(validId);

/** A refusal to edit is not a blank board. Keep the unreadable original intact. */
export function checkedAssignmentState(text: string): AssignmentState | null {
  if (text === "") return emptyState();
  if (text.length > 25_000) return null;
  const raw = safeJson(text);
  if (!plainRecord(raw) || Object.keys(raw).some(key => key !== "extra" && key !== "slots" && key !== "values") ||
      !Array.isArray(raw.extra) || raw.extra.some((row: unknown) => !plainRecord(row) || Object.keys(row).some(key => key !== "id" && key !== "name")) ||
      !recordKeysAccepted(raw.slots) ||
      (raw.values !== undefined && (!recordKeysAccepted(raw.values) || !Object.values(raw.values).every(recordKeysAccepted)))) return null;
  const result = stateShape.safeParse(raw);
  return result.success ? result.data : null;
}

export function readAssignmentState(text: string): AssignmentState {
  const result = text.length <= 25_000 ? stateShape.safeParse(safeJson(text)) : null;
  return result?.success ? result.data : emptyState();
}

export function allPeople(spec: AssignmentSpec, state: AssignmentState): Person[] {
  // Labels are human content; the id, not a transliteration or a line number, is the identity.
  return [...spec.people, ...state.extra];
}

export function nextAssignmentPersonId(spec: AssignmentSpec, state: AssignmentState): string {
  const reserved = new Set([
    ...allPeople(spec, state).map(({ id }) => id),
    ...Object.keys(state.slots), ...Object.keys(state.values),
    ...spec.rules.flatMap(({ a, b }) => [a, b]),
  ]);
  let index = state.extra.length + 1;
  while (reserved.has("person-added-" + index)) index++;
  return "person-added-" + index;
}

export type AssignmentStructureConflict = {
  type: "structure"; reason: "duplicate-id" | "invalid-id" | "missing-person" | "missing-group" | "self-rule"; id: string;
};
export type Conflict = AssignmentStructureConflict | { type: "capacity"; group: string } |
  { type: "rule"; a: string; b: string; relation: "together" | "apart" };
const structure = (reason: AssignmentStructureConflict["reason"], id: string): AssignmentStructureConflict =>
  ({ type: "structure", reason, id });

export function assignmentRuleConflict(people: ReadonlySet<string>, rule: AssignmentSpec["rules"][number]): AssignmentStructureConflict | null {
  if (!validId(rule.a)) return structure("invalid-id", rule.a);
  if (!validId(rule.b)) return structure("invalid-id", rule.b);
  if (!people.has(rule.a)) return structure("missing-person", rule.a);
  if (!people.has(rule.b)) return structure("missing-person", rule.b);
  return rule.a === rule.b ? structure("self-rule", rule.a) : null;
}

/** Imported rows and slots remain readable even when they are unsafe to use in a placement. */
export function assignmentStructureConflict(
  spec: AssignmentSpec, people: readonly Person[] = spec.people, slots: Slots = {},
): AssignmentStructureConflict | null {
  for (const records of [people, spec.groups, spec.fields]) {
    const seen = new Set<string>();
    for (const { id } of records) {
      if (!validId(id)) return structure("invalid-id", id);
      if (seen.has(id)) return structure("duplicate-id", id);
      seen.add(id);
    }
  }
  const roster = new Set(people.map(p => p.id)), groups = new Set(spec.groups.map(g => g.id));
  for (const rule of spec.rules) {
    const problem = assignmentRuleConflict(roster, rule);
    if (problem) return problem;
  }
  for (const [id, group] of Object.entries(slots)) {
    if (!group) continue;
    if (!roster.has(id)) return structure("missing-person", id);
    if (!groups.has(group)) return structure("missing-group", group);
  }
  return null;
}

const slotAt = (slots: Slots, id: string) => Object.hasOwn(slots, id) ? slots[id] : undefined;
function validateOccupancy(spec: AssignmentSpec, slots: Slots): Exclude<Conflict, AssignmentStructureConflict> | null {
  const counts = new Map<string, number>();
  for (const id of Object.values(slots)) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const g of spec.groups) if ((counts.get(g.id) ?? 0) > g.cap) return { type: "capacity", group: g.name };
  for (const r of spec.rules) {
    const a = slotAt(slots, r.a), b = slotAt(slots, r.b);
    if (a && b && (a === b) !== (r.relation === "together")) return { type: "rule", ...r };
  }
  return null;
}

export function validateSlots(spec: AssignmentSpec, slots: Slots, people: readonly Person[] = spec.people): Conflict | null {
  return assignmentStructureConflict(spec, people, slots) ?? validateOccupancy(spec, slots);
}

/** Bounded deterministic search. "Limit" deliberately does not mean impossible. Keeps valid existing placements. */
export function suggestSlots(spec: AssignmentSpec, people: readonly Person[], current: Slots):
  { kind: "ok"; value: Slots } | { kind: "impossible" | "incomplete" | "limit" } |
  { kind: "structure"; conflict: AssignmentStructureConflict } {
  const conflict = assignmentStructureConflict(spec, people, current);
  if (conflict) return { kind: "structure", conflict };
  if (people.length < spec.limit || people.length === 0) return { kind: "incomplete" };
  if (people.length > spec.groups.reduce((sum, group) => sum + group.cap, 0) || validateOccupancy(spec, current)) return { kind: "impossible" };
  const pending = people.filter(p => !slotAt(current, p.id)).sort((a, b) => degree(b.id) - degree(a.id));
  const slots = { ...current };
  let remaining = 20_000;
  function degree(id: string) { return spec.rules.filter(r => r.a === id || r.b === id).length; }
  function search(index: number): boolean {
    const person = pending[index];
    if (!person) return true;
    if (--remaining < 0) return false;
    for (const group of spec.groups) {
      slots[person.id] = group.id;
      if (!validateOccupancy(spec, slots) && search(index + 1)) return true;
      if (remaining < 0) break;
    }
    delete slots[person.id];
    return false;
  }
  return search(0) ? { kind: "ok", value: slots } : { kind: remaining < 0 ? "limit" : "impossible" };
}

export function previewMove(slots: Slots, from: string, group: string, exchange?: string): Slots {
  const next = { ...slots, [from]: group };
  if (exchange && exchange !== from) {
    const previous = slotAt(slots, from);
    if (previous) next[exchange] = previous;
    else delete next[exchange];
  }
  if (!group) delete next[from];
  return next;
}
