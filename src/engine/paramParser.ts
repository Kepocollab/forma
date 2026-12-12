import subscriptionWords from "./programs/subscriptionWords.txt?raw";
import {
  adaptCurrency,
  applyNumbers,
  clamp,
  groupDigits,
  setHeaderBadge,
  setHeaderTitle,
  setStringState,
  type NumberUpdate,
} from "./codeRewrite";
import { parseLooseNumber, parsePromptNumbers, type PromptCurrency, type PromptNumbers } from "./promptNumbers";
import { applyRentHorizon } from "./rentProgram";

export { parsePromptNumbers };
export type { PromptNumbers };
export type { PromptCurrency };

export interface CustomizedProgram {
  title: string;
  code: string;
}

interface StringUpdate {
  name: string;
  value: string;
}

function largestAmount(parsed: PromptNumbers): number | null {
  return parsed.amounts.length > 0 ? Math.max(...parsed.amounts) : null;
}

function savingsUpdates(parsed: PromptNumbers): NumberUpdate[] {
  const updates: NumberUpdate[] = [];
  const income = largestAmount(parsed);
  if (income !== null) updates.push({ name: "income", value: clamp(Math.round(income), 2000, 100000) });
  if (parsed.percent !== null) updates.push({ name: "rate", value: clamp(Math.round(parsed.percent), 5, 60) });
  const months = parsed.months ?? (parsed.years !== null ? Math.round(parsed.years * 12) : null);
  if (months !== null) updates.push({ name: "months", value: clamp(Math.round(months), 6, 600) });
  return updates;
}

function travelUpdates(parsed: PromptNumbers): NumberUpdate[] {
  const updates: NumberUpdate[] = [];
  const budget = parsed.amount;
  if (budget !== null) updates.push({ name: "budget", value: clamp(Math.round(budget), 500, 1000000) });
  if (parsed.days !== null) updates.push({ name: "days", value: clamp(Math.round(parsed.days), 2, 60) });
  if (parsed.people !== null) updates.push({ name: "travelers", value: clamp(Math.round(parsed.people), 1, 12) });
  return updates;
}

function laptopUpdates(prompt: string): NumberUpdate[] {
  const cue = /(most|matter|priority|priorit|focus|important|weigh|préf|prefer)/i.test(prompt);
  if (cue && /(battery|batterie|autonomie)/i.test(prompt)) {
    return [{ name: "wBattery", value: 60 }, { name: "wValue", value: 25 }, { name: "wPortability", value: 15 }];
  }
  if (cue && /(portab|portable|light|léger|leger|weight)/i.test(prompt)) {
    return [{ name: "wBattery", value: 20 }, { name: "wValue", value: 25 }, { name: "wPortability", value: 55 }];
  }
  if (cue && /(value|price|prix|budget|cheap)/i.test(prompt)) {
    return [{ name: "wBattery", value: 20 }, { name: "wValue", value: 55 }, { name: "wPortability", value: 25 }];
  }
  return [];
}

function sprintUpdates(parsed: PromptNumbers): NumberUpdate[] {
  if (parsed.hours === null) return [];
  return [{ name: "focus", value: clamp(Math.round(parsed.hours), 8, 80) }];
}

function rentUpdates(parsed: PromptNumbers): NumberUpdate[] {
  const updates: NumberUpdate[] = [];
  const rent = parsed.amounts.find((amount) => amount >= 200 && amount < 50000);
  const price = parsed.amounts.reduce((max, amount) => Math.max(max, amount), 0);
  const down = parsed.percentValues.find((percent) => percent >= 1 && percent <= 80);
  if (rent !== undefined) updates.push({ name: "rent", value: clamp(Math.round(rent), 300, 20000) });
  if (price >= 50000) updates.push({ name: "price", value: clamp(Math.round(price), 150000, 5000000) });
  if (down !== undefined) updates.push({ name: "downPct", value: clamp(Math.round(down), 5, 40) });
  return updates;
}

/**
 * Requested rent horizon in whole years (explicit years win, else months/12),
 * clamped to the supported 3..40 range shared with the Rust parser.
 */
function rentHorizonYears(parsed: PromptNumbers): number | null {
  const years = parsed.years ?? (parsed.months !== null ? parsed.months / 12 : null);
  if (years === null) return null;
  return clamp(Math.round(years), 3, 40);
}

// Bind each amount to its adjacent label, not a 20-char window spanning the
// next number. "500, cap 380" and "500, 380 cap" must agree in both engines.
const CAP_PREFIX = /\b(?:cap|plafond|target|limit|limite|objectif|max(?:imum)?|under|sous)(?:\s+(?:of|is|at|to|de|du|est|à|monthly|mensuel)){0,2}[\s:=$€£]*$/iu;
const CAP_SUFFIX = /^[$€£]?\s*(?:cap|plafond|target|limit|limite|objectif|max(?:imum)?)\b/iu;
const SUBSCRIPTION_NUMBER = /((?:\d{1,3}(?:[ ,\u00a0\u202f]\d{3})+(?!\d)|\d+)(?:[.,]\d+)?)([kK]\b)?/gu;

// Shared with Rust. Only the monthly vocabulary and a single known currency
// are accepted. An unknown unit or a duration is not another monthly amount.
const MONTHLY_WORDS = new Set(subscriptionWords.trim().split(/\s+/));
function subscriptionUnit(prompt: string): PromptCurrency | null {
  const lower = prompt.toLowerCase();
  if (/[^\p{L}\d$€£%:;,.=!?()\s/]/u.test(lower) || /\d\s*(?:months?|mois|mo)\b/u.test(lower)) return null;
  if ((lower.match(/\p{L}+/gu) ?? []).some(word => !MONTHLY_WORDS.has(word))) return null;
  // The number scanner only consumes an attached multiplier (1k, not 1 k).
  if (/(?:^|\D)k\b/u.test(lower)) return null;
  const symbols = new Set(prompt.match(/\p{Sc}/gu) ?? []);
  if (/\b(?:eur|euros?)\b/i.test(prompt)) symbols.add("€");
  if (/\b(?:usd|dollars?)\b/i.test(prompt)) symbols.add("$");
  if (/\b(?:gbp|pounds?|livres?)\b/i.test(prompt)) symbols.add("£");
  const unit = [...symbols][0] ?? "$";
  return symbols.size <= 1 && (unit === "€" || unit === "$" || unit === "£") ? unit : null;
}

function subscriptionUpdates(parsed: PromptNumbers, prompt: string): NumberUpdate[] | null {
  const tokens = [...prompt.matchAll(SUBSCRIPTION_NUMBER)];
  const amounts = tokens.flatMap((token, index) => {
    const start = token.index ?? 0;
    const previous = tokens[index - 1];
    const left = prompt.slice(previous ? (previous.index ?? 0) + previous[0].length : 0, start);
    const right = prompt.slice(start + token[0].length, tokens[index + 1]?.index).trimStart();
    if (/^(?:%|(?:months?|mois|years?|ans?|days?|jours?)\b)/i.test(right)) return [];
    const raw = (token[1] ?? "").replace(/,(?=\d{3}(?:[.,]|$))/g, "");
    const cents = Math.round(parseLooseNumber(raw, !!token[2]) * 100);
    const money = /[$€£]\s*$/.test(left) || /^[$€£]/.test(right);
    if (!money && /^(?:subscriptions?|abonnements?)\b/i.test(right)) return [];
    return [{ cents, capBefore: CAP_PREFIX.test(left), capAfter: CAP_SUFFIX.test(right) }];
  });
  // A label shared between two numbers ("500 cap 380") belongs to the next one.
  // Punctuation terminates the prefix: "$380 cap, currently $500" binds to 380.
  const targets = amounts.filter((n, i) => n.capBefore || (n.capAfter && !amounts[i + 1]?.capBefore));
  const candidates = amounts.filter(n => n !== targets[0]);
  if (targets.length > 1 || candidates.length > 1 || amounts.some(n => !Number.isSafeInteger(n.cents))) return null;
  const burn = candidates[0]?.cents;
  const cap = targets[0]?.cents;
  const updates: NumberUpdate[] = [];
  if (burn !== undefined) updates.push({ name: "monthlyBurn", value: burn / 100 });
  if (cap !== undefined) updates.push({ name: "cap", value: cap / 100 });
  else if (burn !== undefined && parsed.percent !== null && parsed.percent >= 0 && parsed.percent <= 100) {
    updates.push({ name: "cap", value: Math.round(burn * (100 - parsed.percent) / 100) / 100 });
  }
  return updates;
}

function riskStringUpdates(prompt: string): StringUpdate[] {
  if (/(conservative|conservateur|prudent)/i.test(prompt)) return [{ name: "risk", value: "Conservative" }];
  if (/(aggressive|dynamique|offensif)/i.test(prompt)) return [{ name: "risk", value: "Aggressive" }];
  return [];
}

function modeStringUpdates(prompt: string): StringUpdate[] {
  if (/(manager|management)/i.test(prompt)) return [{ name: "mode", value: "Manager" }];
  if (/(hybrid|mixte)/i.test(prompt)) return [{ name: "mode", value: "Hybrid" }];
  if (/(maker|deep work|deep-work)/i.test(prompt)) return [{ name: "mode", value: "Maker" }];
  return [];
}

/**
 * Rewrites a bundled OpenUI program with numbers, currency and a destination
 * parsed from a free-form prompt. Unknown scenarios return their base program.
 */
export function customizeProgramWithPrompt(
  scenarioId: string,
  baseTitle: string,
  baseCode: string,
  prompt: string,
): CustomizedProgram {
  const text = prompt.trim();
  if (text.length === 0) return { title: baseTitle, code: baseCode };
  const parsed = parsePromptNumbers(text);
  let title = baseTitle;
  let code = baseCode;
  let updates: NumberUpdate[] = [];
  let stringUpdates: StringUpdate[] = [];
  let rentHorizon: number | null = null;

  switch (scenarioId) {
    case "savings":
      updates = savingsUpdates(parsed);
      stringUpdates = riskStringUpdates(text);
      break;
    case "laptop":
      updates = laptopUpdates(text);
      if (parsed.amount !== null) {
        const symbol = parsed.currency ?? "$";
        code = setHeaderBadge(code, `Under ${symbol}${groupDigits(Math.round(parsed.amount))}`);
      }
      break;
    case "sprint":
      updates = sprintUpdates(parsed);
      stringUpdates = modeStringUpdates(text);
      break;
    case "travel":
      updates = travelUpdates(parsed);
      if (parsed.destination !== null) {
        title = `${parsed.destination} Trip Budget`;
        code = setHeaderTitle(code, title);
      }
      break;
    case "rent-vs-buy":
      updates = rentUpdates(parsed);
      if (updates.some(({ name, value }) => name === "rent" && value < 800)) {
        code = code.replace("$rent, 800,", "$rent, 300,");
      }
      rentHorizon = rentHorizonYears(parsed);
      if (parsed.destination !== null) {
        title = `Rent vs Buy in ${parsed.destination}`;
        code = setHeaderTitle(code, title);
      }
      break;
    case "subscriptions": {
      const amounts = subscriptionUpdates(parsed, text);
      const unit = subscriptionUnit(text);
      if (!unit || !amounts) {
        const question = /abonnement|plafond/i.test(text)
          ? "Précise la dépense et le plafond par mois dans une seule devise."
          : "Specify the monthly spend and cap in one currency.";
        return { title: question, code: 'root = Surface([header])\nheader = SurfaceHeader(' + JSON.stringify(question) + ')\n' };
      }
      parsed.currency = unit;
      updates = amounts;
      break;
    }
    default:
      return { title: baseTitle, code: baseCode };
  }

  code = applyNumbers(code, updates);
  if (rentHorizon !== null) code = applyRentHorizon(code, rentHorizon);
  for (const update of stringUpdates) code = setStringState(code, update.name, update.value);
  if (parsed.currency !== null) code = adaptCurrency(code, parsed.currency);
  return { title, code };
}
