import type { LedgerPlan } from "./safeTypes";

const MAX_PLANS = 20;
const MAX_CENTS = 100_000_000_000;
const MAX_LABEL = 60;
const MONTH = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

function text(value: unknown) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function fields(label: unknown, cents: unknown, month: unknown) {
  const name = text(label);
  if (!name || name.length > MAX_LABEL) return null;
  if (typeof cents !== "number" || !Number.isSafeInteger(cents) || cents < 0 || cents > MAX_CENTS) return null;
  if (typeof month !== "string" || !MONTH.test(month)) return null;
  return { label: name, cents, month };
}

function toPlan(value: unknown): LedgerPlan | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || !ID.test(record.id)) return null;
  const valid = fields(record.label, record.cents, record.month);
  return valid ? { id: record.id, ...valid } : null;
}

/** Parse the persisted `$ledgerPlans` strings, dropping malformed items and capping at 20. */
export function readPlans(raw: unknown): LedgerPlan[] {
  if (!Array.isArray(raw)) return [];
  const plans: LedgerPlan[] = [];
  const ids = new Set<string>();
  for (const item of raw) {
    if (plans.length >= MAX_PLANS) break;
    if (typeof item !== "string" || item.length > 4096) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(item); } catch { continue; }
    const plan = toPlan(parsed);
    if (!plan || ids.has(plan.id)) continue;
    ids.add(plan.id);
    plans.push(plan);
  }
  return plans;
}

/** Serialize plans back to `$ledgerPlans`, keeping only valid fields and the first 20 items. */
export function writePlans(plans: LedgerPlan[]): string[] {
  const kept: LedgerPlan[] = [];
  const ids = new Set<string>();
  for (const item of plans) {
    const plan = toPlan(item);
    if (!plan || ids.has(plan.id)) continue;
    ids.add(plan.id);
    kept.push(plan);
    if (kept.length >= MAX_PLANS) break;
  }
  return kept.map((plan) => JSON.stringify(plan));
}

function nextId(plans: readonly LedgerPlan[]) {
  const taken = new Set(plans.map((plan) => plan.id));
  let index = plans.length + 1;
  while (taken.has(`p-${index}`)) index += 1;
  return `p-${index}`;
}

/** Append one planned purchase for a month; invalid input leaves the persisted list untouched. */
export function addPlan(raw: unknown, label: string, cents: number, month: string): string[] {
  const plans = readPlans(raw);
  const draft = fields(label, cents, month);
  if (!draft || plans.length >= MAX_PLANS) return writePlans(plans);
  return writePlans([...plans, { id: nextId(plans), ...draft }]);
}

/** Move a plan to another month, keeping its label, amount and list position. */
export function movePlan(raw: unknown, id: string, month: string): string[] {
  const plans = readPlans(raw);
  if (!MONTH.test(month)) return writePlans(plans);
  return writePlans(plans.map((plan) => plan.id === id ? { ...plan, month } : plan));
}

/** Remove a plan by id; unknown ids leave the persisted list untouched. */
export function removePlan(raw: unknown, id: string): string[] {
  return writePlans(readPlans(raw).filter((plan) => plan.id !== id));
}
