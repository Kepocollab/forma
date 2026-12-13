export type BudgetState = { moves: Record<string, string>; amounts: Record<string, number | null> };
export interface Milestone { id: string; label: string; daysBefore: number }
const safeId = (id: string) => /^[\w-]{1,64}$/.test(id) && !Object.hasOwn(Object.prototype, id);

function record(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
}
function read(raw: string | undefined) {
  try { return record(JSON.parse(raw || "{}")); } catch { return {}; }
}
export const cents = (n: unknown) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1e9
  ? Math.round((n + Math.sign(n)*Number.EPSILON) * 100) : null;

export function parseMoney(input: string): number | undefined {
  const clean = input.trim();
  if (!/^-?(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[,.]\d{1,2})?$/.test(clean)) return;
  const amount = Number(clean.replace(/\s/g, "").replace(",", "."));
  if (cents(amount) !== null) return amount;
}

export function readBudget(raw: string): BudgetState {
  const data = read(raw);
  const old = typeof data.moves !== "object" && typeof data.amounts !== "object";
  const state: BudgetState = { moves:{}, amounts:{} };
  for (const [id, value] of Object.entries(old ? data : record(data.moves))) {
    if (safeId(id) && typeof value === "string") state.moves[id] = value;
  }
  for (const [id, value] of Object.entries(record(data.amounts))) {
    if (safeId(id) && (value === null || typeof value === "number" && cents(value) !== null)) state.amounts[id] = value;
  }
  return state;
}
export function budgetStatus(rows: { id: string; amount: number|null }[], limit: number|undefined, state: BudgetState) {
  const amount = (row: typeof rows[number]) => cents(Object.hasOwn(state.amounts, row.id) ? state.amounts[row.id] : row.amount);
  const values = rows.map(amount);
  const total = values.includes(null) ? null : values.reduce<number>((sum,n) => sum + (n ?? 0), 0);
  const cap = cents(limit);
  return { total, remaining:cap !== null && total !== null ? cap - total : null, cap, amount };
}
export function dayStatus(steps: Milestone[], days: number, raw?: string) {
  const flags = read(raw);
  return steps.slice(0,24).filter((entry,i,all) => safeId(entry.id) && Number.isInteger(entry.daysBefore) &&
    entry.daysBefore >= 0 && all.findIndex(m => m.id === entry.id) === i).map(entry => {
    const done = flags[entry.id] === true;
    return { ...entry, done, late:done ? 0 : Math.max(0,entry.daysBefore-days) };
  });
}
