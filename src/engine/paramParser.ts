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

const CAP_AFTER = /(?:cap|plafond|target|limit)[^\d]{0,20}(\d[\d.,]*)\s*([kK](?![a-zA-Z]))?/i;
const BURN_AFTER = /(?:burn|spend|spending|subscriptions?|abonnements?)[^\d]{0,20}(\d[\d.,]*)\s*([kK](?![a-zA-Z]))?/i;

function largestAmount(parsed: PromptNumbers): number | null {
  return parsed.amounts.length > 0 ? Math.max(...parsed.amounts) : null;
}

function amountAfter(prompt: string, rx: RegExp): number | null {
  const match = rx.exec(prompt);
  if (!match?.[1]) return null;
  const value = parseLooseNumber(match[1], match[2] !== undefined);
  return value > 0 ? value : null;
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

function subscriptionUpdates(parsed: PromptNumbers, prompt: string): NumberUpdate[] {
  const updates: NumberUpdate[] = [];
  const cap = amountAfter(prompt, CAP_AFTER);
  const burn = amountAfter(prompt, BURN_AFTER) ?? parsed.amount;
  if (burn !== null) updates.push({ name: "monthlyBurn", value: clamp(Math.round(burn), 100, 1000) });
  if (cap !== null) updates.push({ name: "cap", value: clamp(Math.round(cap), 50, 800) });
  else if (burn !== null && parsed.percent !== null) {
    const target = Math.round(burn * (1 - parsed.percent / 100));
    updates.push({ name: "cap", value: clamp(target, 50, 800) });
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
    case "subscriptions":
      updates = subscriptionUpdates(parsed, text);
      break;
    default:
      return { title: baseTitle, code: baseCode };
  }

  code = applyNumbers(code, updates);
  if (rentHorizon !== null) code = applyRentHorizon(code, rentHorizon);
  for (const update of stringUpdates) code = setStringState(code, update.name, update.value);
  if (parsed.currency !== null) code = adaptCurrency(code, parsed.currency);
  return { title, code };
}
