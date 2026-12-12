import { decodeLedger, type LedgerData, type LedgerEntry } from "./batches";
import { categories, type Category } from "./classify";
import { distinctKey, possibleDuplicate, removeExpense } from "./manual";

export type GroupKey = Category | "credit";
export type LedgerRow = LedgerEntry & { group: GroupKey; corrected: boolean };
const rowKey = (entry: LedgerEntry) => `${entry.sourceId}.${entry.row}`;
const merchantKey = (entry: LedgerEntry, amount = entry.amount) => entry.merchant ? `${entry.merchant}.${amount > 0 ? "+" : "-"}` : "";

export function setCategory(rules: string[], entry: LedgerEntry, value: GroupKey | "", repeat: boolean): string[] {
  const local = rowKey(entry);
  if (!value) {
    const active = rules.some(rule => rule.startsWith(`${local}=`)) ? local : merchantKey(entry);
    return rules.filter(rule => !rule.startsWith(`${active}=`));
  }
  const target = repeat && entry.merchant ? merchantKey(entry) : local;
  const kept = rules.filter(rule => !rule.startsWith(`${target}=`) && !rule.startsWith(`${local}=`));
  return [...kept, `${target}=${value}`];
}

function readRules(raw: unknown) {
  const overrides = new Map<string, GroupKey>();
  if (Array.isArray(raw)) {
    for (const rule of raw) {
      if (typeof rule !== "string") continue;
      const [id, group] = rule.split("=");
      if (id && group && (group === "credit" || categories.includes(group as Category))) overrides.set(id, group as GroupKey);
    }
  }
  return overrides;
}

function previousMonth(month: string) {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));
  return new Date(Date.UTC(year, index - 2, 1)).toISOString().slice(0, 7);
}

function totals(rows: LedgerEntry[], month: string, rules: Map<string, GroupKey>, direction: unknown) {
  let gross = 0, refunds = 0, credits = 0, excluded = 0, undecided = 0;
  const daily: number[] = [0];
  const byCategory = new Map<GroupKey, { net: number; entries: LedgerRow[] }>();
  for (const entry of rows) {
    if (entry.date.slice(0, 7) !== month) continue;
    const uncertain = entry.kind === "unknown";
    if (uncertain && direction !== "in" && direction !== "out") undecided++;
    const amount = uncertain && direction === "out" ? -entry.amount : entry.amount;
    const calculated = entry.kind === "credit" || (uncertain && amount > 0) ? "credit" : entry.category;
    const rule = rules.get(rowKey(entry)) ?? rules.get(merchantKey(entry, amount));
    const group = rule && !(rule === "credit" && amount < 0) ? rule : calculated;
    if (group === "credit") credits += amount;
    else if (group === "transfer") excluded -= amount;
    else if (amount < 0) gross -= amount;
    else refunds += amount;
    if (group !== "credit" && group !== "transfer") {
      const day = Number(entry.date.slice(-2));
      while (daily.length <= day) daily.push(0);
      daily[day] = (daily[day] ?? 0) - amount;
    }
    const bucket = byCategory.get(group) ?? { net: 0, entries: [] };
    bucket.net -= amount;
    bucket.entries.push({ ...entry, amount, group, corrected: !!rule });
    byCategory.set(group, bucket);
  }
  for (let day = 1; day < daily.length; day++) daily[day] = daily[day]! + daily[day - 1]!;
  return { byCategory, gross, refunds, credits, excluded, net: undecided ? null : gross - refunds, undecided, daily };
}

export function ledgerView(state: Record<string, unknown>, decoded?: LedgerData | null) {
  const data = decoded === undefined ? decodeLedger(state.$ledger) : decoded;
  if (!data) return null;
  const months = [...new Set(data.rows.map(row => row.date.slice(0, 7)))].sort().reverse();
  const selected = state.$ledgerMonth;
  if (data.personal && typeof selected === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(selected) && !months.includes(selected)) {
    months.push(selected);
    months.sort().reverse();
  }
  if (!months.length) return null;
  const month = months.find(period => period === state.$ledgerMonth) ?? months[0]!;
  const prior = previousMonth(month);
  const rules = readRules(state.$ledgerRules);
  const pending = possibleDuplicate(data, Array.isArray(state.$ledgerRules) ? state.$ledgerRules : [], state.$ledgerDirection);
  const now = totals(data.rows, month, rules, state.$ledgerDirection);
  const empty = now.byCategory.size === 0;
  const prev = !empty && months.includes(prior) ? totals(data.rows, prior, rules, state.$ledgerDirection) : null;
  const budget = typeof state.$ledgerBudget === "number" && Number.isSafeInteger(state.$ledgerBudget) && state.$ledgerBudget >= 0
    ? state.$ledgerBudget : -1;
  const currency = data.currency || (typeof state.$ledgerCurrency === "string" && /^[A-Z]{3}$/.test(state.$ledgerCurrency)
    ? state.$ledgerCurrency : data.personal && !data.rows.length ? data.lang === "fr" ? "EUR" : "USD" : "");
  const keys = new Set([...now.byCategory.keys(), ...(prev?.byCategory.keys() ?? [])]);
  const groups = [...keys].map(category => {
    const curr = now.byCategory.get(category);
    const net = curr?.net ?? 0;
    const delta = now.net !== null && prev && prev.net !== null ? net - (prev.byCategory.get(category)?.net ?? 0) : null;
    const entries = (curr?.entries ?? []).sort((a, b) => b.date.localeCompare(a.date) || b.row - a.row);
    return { category, net, delta, entries };
  }).sort((a, b) => b.net - a.net || a.category.localeCompare(b.category));
  const inBudget = ({ category }: { category: GroupKey }) => category !== "credit" && category !== "transfer";
  return {
    months, month, lang: data.lang, currency, budget, empty, personal: data.personal,
    gross: now.gross, refunds: now.refunds, credits: now.credits, excluded: now.excluded, net: pending ? null : now.net, pending,
    needsDirection: now.undecided > 0, hasUnknown: data.rows.some(row => row.kind === "unknown"),
    left: !pending && budget >= 0 && now.net !== null ? budget - now.net : null,
    previousMonth: prev && prev.net !== null ? prior : null, previousNet: prev?.net ?? null,
    daily: now.daily, previousDaily: prev && prev.net !== null ? prev.daily : null,
    delta: !pending && now.net !== null && prev && prev.net !== null ? now.net - prev.net : null,
    groups: groups.filter(inBudget), excludedGroups: groups.filter(g => !inBudget(g) && g.entries.length > 0),
  };
}
export type LedgerView = NonNullable<ReturnType<typeof ledgerView>>;

export function resolveDuplicate(state: Record<string, unknown>, same: boolean) {
  const pending = ledgerView(state)?.pending;
  if (!pending || !Array.isArray(state.$ledger)) return null;
  const { manual, imported } = pending;
  const rules: string[] = Array.isArray(state.$ledgerRules) ? state.$ledgerRules : [];
  const next = !same ? [...rules, distinctKey(manual, imported)]
    : manual.category === "other" ? rules : setCategory(rules, imported, manual.category, false);
  return { ...state, $ledger: same ? removeExpense(state.$ledger, manual.row) : state.$ledger, $ledgerRules: next };
}
