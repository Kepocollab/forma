/* Exact net-advance settlement math & clipboard formatting for BillSplit (EN-01). */
import { clamp, formatMoney, type CurrencyCode } from "../cadre/outilKit";
import type { BillItemData, Lang } from "./argentLogic";

const round2 = (n: number): number => Math.round(n * 100) / 100;
const SELF_EN_RE = /^(?:you|me)$/i;
const SELF_FR_RE = /^(?:toi|moi|vous)$/i;

export interface BillTransfer {
  readonly from: number;
  readonly to: number;
  readonly amount: number;
}

export interface BillSettlementResult {
  readonly paid: readonly number[];
  readonly net: readonly number[];
  readonly totalPaid: number;
  readonly remaining: number;
  readonly transfers: readonly BillTransfer[];
  readonly hasAdvances: boolean;
}

export interface BillSummaryInput {
  readonly place: string;
  readonly people: readonly string[];
  readonly items: readonly BillItemData[];
  readonly tip: number;
  readonly payer: number;
  readonly share: readonly number[];
  readonly total: number;
  readonly lang: Lang;
  readonly currency?: CurrencyCode;
  readonly paid?: readonly number[];
}

export function stripPaidField<T extends { readonly paid?: readonly number[] }>(state: T): Omit<T, "paid"> {
  const { paid: _, ...rest } = state;
  void _;
  return rest;
}

/** Normalizes per-person advance payments aligned to `count` participants. */
export function normalizePaidAmounts(raw: readonly number[] | undefined, count: number): number[] {
  const n = Math.max(1, count);
  return Array.from({ length: n }, (_, i) => {
    const v = raw?.[i];
    return typeof v === "number" && Number.isFinite(v) && v > 0 ? round2(v) : 0;
  });
}

export function hasPositiveAdvances(paid: readonly number[] | undefined): boolean {
  return Boolean(paid && paid.some((v) => typeof v === "number" && Number.isFinite(v) && v > 0.004));
}

/** Computes net per-person balances (`paid - share`), remaining balance, and minimal transfers. */
export function computeBillSettlement(
  share: readonly number[],
  total: number,
  rawPaid: readonly number[] | undefined,
): BillSettlementResult {
  const count = Math.max(1, share.length);
  const paid = normalizePaidAmounts(rawPaid, count);
  const hasAdvances = hasPositiveAdvances(paid);
  const totalPaid = round2(paid.reduce((acc, v) => acc + v, 0));
  const remaining = round2(Math.max(0, total - totalPaid));
  const net = Array.from({ length: count }, (_, i) => round2((paid[i] ?? 0) - (share[i] ?? 0)));
  const transfers: BillTransfer[] = [];

  if (hasAdvances && remaining <= 0.004) {
    const debtors = net
      .map((v, idx) => ({ idx, rem: v < -0.004 ? round2(-v) : 0 }))
      .filter((x) => x.rem > 0.004);
    const creditors = net
      .map((v, idx) => ({ idx, rem: v > 0.004 ? round2(v) : 0 }))
      .filter((x) => x.rem > 0.004);
    let d = 0;
    let c = 0;
    while (d < debtors.length && c < creditors.length) {
      const deb = debtors[d]!;
      const cred = creditors[c]!;
      const amt = round2(Math.min(deb.rem, cred.rem));
      if (amt > 0.004) transfers.push({ from: deb.idx, to: cred.idx, amount: amt });
      deb.rem = round2(deb.rem - amt);
      cred.rem = round2(cred.rem - amt);
      if (deb.rem <= 0.004) d += 1;
      if (cred.rem <= 0.004) c += 1;
    }
  }

  return { paid, net, totalPaid, remaining, transfers, hasAdvances };
}

/** Formats one settlement clause using "you"/"te" only when payer is the user. */
export function formatOweClause(debtor: string, payerName: string, amount: string, lang: Lang): string {
  const self = (lang === "fr" ? SELF_FR_RE : SELF_EN_RE).test(payerName.trim());
  if (lang === "fr") return self ? `${debtor} te doit ${amount}` : `${debtor} doit ${amount} à ${payerName}`;
  return self ? `${debtor} owes you ${amount}` : `${debtor} owes ${payerName} ${amount}`;
}

export interface BillOweClause {
  readonly key: string;
  readonly label: string;
  readonly before: string;
  readonly amount: string;
  readonly after: string;
}

function makeClause(key: string, label: string, amount: string): BillOweClause {
  const idx = amount ? label.indexOf(amount) : -1;
  return {
    key,
    label,
    before: idx >= 0 ? label.slice(0, idx) : label,
    amount: idx >= 0 ? amount : "",
    after: idx >= 0 ? label.slice(idx + amount.length) : "",
  };
}

/** Builds structured header & settlement clauses for both single-payer and advance-paid bills. */
export function buildBillSettlementDisplay(
  people: readonly string[],
  share: readonly number[],
  total: number,
  payer: number,
  paid: readonly number[] | undefined,
  lang: Lang,
  fmt: (n: number) => string,
): { readonly header: string; readonly clauses: readonly BillOweClause[]; readonly settlement: BillSettlementResult } {
  const fr = lang === "fr";
  const settlement = computeBillSettlement(share, total, paid);

  if (settlement.hasAdvances) {
    const header = settlement.remaining > 0.004
      ? (fr
        ? `Avancé ${fmt(settlement.totalPaid)} · reste ${fmt(settlement.remaining)}`
        : `Paid ${fmt(settlement.totalPaid)} · ${fmt(settlement.remaining)} left`)
      : (fr ? `Avancé ${fmt(settlement.totalPaid)}` : `Paid ${fmt(settlement.totalPaid)}`);

    if (settlement.remaining <= 0.004) {
      const clauses = settlement.transfers.map((tr, idx) => {
        const fromName = people[tr.from] ?? "";
        const toName = people[tr.to] ?? "";
        const amt = fmt(tr.amount);
        return makeClause(`tr-${idx}-${tr.from}-${tr.to}`, formatOweClause(fromName, toName, amt, lang), amt);
      });
      return { header, clauses, settlement };
    }

    const clauses = people.flatMap((person, i) => {
      const netVal = settlement.net[i] ?? 0;
      if (netVal > 0.004) {
        const amt = fmt(netVal);
        const label = fr ? `${person} +${amt} crédit` : `${person} +${amt} credit`;
        return [makeClause(`net-${i}`, label, amt)];
      }
      if (netVal < -0.004) {
        const amt = fmt(-netVal);
        const label = fr ? `${person} doit ${amt}` : `${person} owes ${amt}`;
        return [makeClause(`net-${i}`, label, amt)];
      }
      return [];
    });
    return { header, clauses, settlement };
  }

  if (total <= 0.004) return { header: "", clauses: [], settlement };
  const payerIdx = clamp(Math.trunc(payer), 0, Math.max(0, people.length - 1));
  const payerName = people[payerIdx] ?? people[0] ?? "";
  const header = `${payerName} ${fr ? "a payé" : "paid"}`;
  const clauses = people.flatMap((p, i) => {
    if (i === payerIdx) return [];
    const amount = fmt(share[i] ?? 0);
    return [makeClause(`${p}-${i}`, formatOweClause(p, payerName, amount, lang), amount)];
  });
  return { header, clauses, settlement };
}

/** Formats a clean plain-text receipt summary for clipboard export. */
export function formatBillSummary({ place, people, items, tip, payer, share, total, lang, currency, paid }: BillSummaryInput): string {
  const fr = lang === "fr";
  const fmt = (n: number) => formatMoney(n, currency ?? (fr ? "EUR" : "USD"), lang);
  const tipSuffix = tip > 0 ? ` (${fr ? "pourboire" : "tip"} ${tip}%)` : "";
  const lines: string[] = [`${place} — ${fmt(total)}${tipSuffix}`];
  for (const it of items) {
    const who = people.filter((_, i) => it.who[i]).join(", ");
    lines.push(`- ${it.name}: ${fmt(it.price)}${who ? ` (${who})` : ""}`);
  }
  const { header, clauses, settlement } = buildBillSettlementDisplay(people, share, total, payer, paid, lang, fmt);
  lines.push("");
  if (settlement.hasAdvances) {
    people.forEach((p, i) => {
      const pPaid = settlement.paid[i] ?? 0;
      const pNet = settlement.net[i] ?? 0;
      const paidNote = pPaid > 0.004 ? ` (${fr ? "avancé" : "paid"} ${fmt(pPaid)})` : "";
      const netNote = pNet > 0.004 ? ` -> +${fmt(pNet)}` : pNet < -0.004 ? ` -> -${fmt(-pNet)}` : "";
      lines.push(`${p}: ${fmt(share[i] ?? 0)}${paidNote}${netNote}`);
    });
    if (header) lines.push(header);
  } else {
    const payerIdx = clamp(Math.trunc(payer), 0, Math.max(0, people.length - 1));
    people.forEach((p, i) => lines.push(`${p}: ${fmt(share[i] ?? 0)}${i === payerIdx ? (fr ? " (a payé)" : " (paid)") : ""}`));
  }
  const owes = clauses.map((c) => c.label).join(" · ");
  if (owes) lines.push(owes);
  return lines.join("\n");
}
