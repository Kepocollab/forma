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
  values: z.record(z.string(), z.record(z.string(), z.string().max(80))),
});
export type AssignmentState = z.infer<typeof stateShape>;
export type Slots = AssignmentState["slots"];

const namePattern = /^[\p{L}][\p{L}\p{M}\d'’\- ]{0,47}$/u;
export const validName = (name: string) => namePattern.test(name.trim());
export const nameKey = (name: string) => name.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").trim();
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
export function readAssignmentState(text: string): AssignmentState {
  const result = text.length <= 25_000 ? stateShape.safeParse(safeJson(text)) : null;
  return result?.success ? result.data : { extra: [], slots: {}, values: {} };
}
export function allPeople(spec: AssignmentSpec, state: AssignmentState): Person[] {
  const added = new Map<string, Person>();
  for (const p of [...spec.people, ...state.extra]) {
    const key = nameKey(p.name);
    if (validName(p.name) && !added.has(key)) added.set(key, p);
  }
  return [...added.values()];
}
export type Conflict = { type: "capacity"; group: string } | { type: "rule"; a: string; b: string; relation: "together" | "apart" };

export function validateSlots(spec: AssignmentSpec, slots: Slots): Conflict | null {
  for (const g of spec.groups) if (Object.values(slots).filter(id => id === g.id).length > g.cap) return { type: "capacity", group: g.name };
  for (const r of spec.rules) {
    const a = slots[r.a], b = slots[r.b];
    if (a && b && (a === b) !== (r.relation === "together")) return { type: "rule", ...r };
  }
  return null;
}

/** Bounded deterministic search. "Limit" deliberately does not mean impossible. Keeps valid existing placements. */
export function suggestSlots(spec: AssignmentSpec, people: Person[], current: Slots):
  { kind: "ok"; value: Slots } | { kind: "impossible" | "incomplete" | "limit" } {
  if (people.length < spec.limit || people.length === 0) return { kind: "incomplete" };
  if (people.length > spec.groups.reduce((sum, group) => sum + group.cap, 0) || validateSlots(spec, current)) return { kind: "impossible" };
  const relevant = new Set(people.map(p => p.id));
  const pending = people.filter(p => !current[p.id]).sort((a, b) => degree(b.id) - degree(a.id));
  const slots = Object.fromEntries(Object.entries(current).filter(([id]) => relevant.has(id)));
  let remaining = 20_000;
  function degree(id: string) { return spec.rules.filter(r => r.a === id || r.b === id).length; }
  function search(index: number): boolean {
    const person = pending[index];
    if (!person) return true;
    if (--remaining < 0) return false;
    for (const group of spec.groups) {
      slots[person.id] = group.id;
      if (!validateSlots(spec, slots) && search(index + 1)) return true;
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
    const previous = slots[from];
    if (previous) next[exchange] = previous;
    else delete next[exchange];
  }
  if (!group) delete next[from];
  return next;
}
