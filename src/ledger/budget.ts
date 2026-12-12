import type { ContextLang } from "@/context/types";
import { currencies, exactCents, onlyCurrency } from "./values";

const budgetLabel = /\b(?:budget|plafond|limite|limit|cap)\b/;
const amountPattern = /^(?:(?:mensuel|monthly|max|de|du|a|mois|est|is|of|at|to|by|now|pour)\s+)*(?:[:=]\s*)?([€£$]|[a-z]{3})?\s*(\d+(?:[.,' ]\d+)*)/;

export function normalizeCommand(prompt: string) {
  return prompt.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim()
    .replace(/\beuros?\b/g, "eur").replace(/\bdollars?\b/g, "usd").replace(/\bpounds?\b/g, "gbp");
}

interface Context { lang: ContextLang; currency: string; budget: number }

function typedCurrency(text: string, known: string) {
  const units = new Set(currencies(text));
  if (units.has("$") && /^(USD|AUD|CAD|NZD|SGD|HKD|MXN)$/.test(known)) units.add(known);
  return onlyCurrency(units);
}

export function budgetInput(text: string, context: Context) {
  if (!text.trim()) return -1;
  const currency = typedCurrency(text, context.currency);
  if (currency === null || (currency && currency !== context.currency)) return null;
  const cents = exactCents(text, context.lang);
  return cents !== null && cents >= 0 ? cents : null;
}

/** Undefined means no amount requested. Null is an ambiguous, unsupported or incompatible request. */
export function requestedBudget(text: string, context: Context) {
  const match = budgetLabel.exec(text);
  if (!match || !/\d/.test(text)) return undefined;
  const raw = text.slice(match.index + match[0].length).trim();
  const amount = amountPattern.exec(raw);
  if (!amount?.[2]) return null;
  const tail = raw.slice(amount[0].length).trim();
  if (/\d/.test(text.slice(0, match.index) + tail)) return null;
  const cents = exactCents(amount[2], context.lang);
  if (cents === null || /[%‰]|(?:\d\s*[kmb]\b)/.test(text)) return null;
  if (amount[1] && !currencies(amount[1]).length) return null;
  const unit = tail.match(/^([a-z]+|\p{Sc})/u)?.[1];
  if (unit && !currencies(unit).length && !/^(?:et|and|par|per|pour|for|sur|max|a|mensuel|monthly|mois|au|en|chaque|every|merci|please)$/.test(unit)) {
    return null;
  }
  const currency = typedCurrency(text, context.currency);
  if (currency === null || (currency && context.currency && currency !== context.currency)) return null;

  const less = /\b(redui\w*|dimin\w*|baiss\w*|decrease|reduce|cut|lower)\b/.test(text);
  const more = /\b(augment\w*|increase|raise|add|relev\w* (?:mon |le )?(?:budget|plafond))\b/.test(text);
  const relative = (less || more) && /\b(de|by)\b/.test(amount[0]);
  if ((less && more) || (relative && context.budget < 0)) return null;
  const budget = relative ? context.budget + (less ? -cents : cents) : cents;
  if (budget < 0 || budget > 100_000_000_000) return null;
  return { amount: budget, currency };
}
