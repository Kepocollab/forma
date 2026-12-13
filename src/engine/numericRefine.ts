import { walkAST, type ASTNode } from "@openuidev/lang-core";
import { readRefineProgram } from "./refineLists";
import { convertMeasure, displayedMeasure, unitKey } from "./measurementUnits";

type Slider = Extract<ASTNode, { k: "Comp" }>;
const literalNumber = (node?: ASTNode): number | undefined => node?.k === "Num" ? node.v :
  node?.k === "UnaryOp" && node.op === "-" && node.operand.k === "Num" ? -node.operand.v : undefined;
interface Target { key: string; sliders: Slider[] }

/** Match by the actual binding. The display name, field key and $variable can all differ. */
function targetsFor(code: string): Target[] {
  const statements = readRefineProgram(code);
  const targets = new Map<string, Target>();
  for (const [key, { node }] of statements) {
    if (key.startsWith("$") && literalNumber(node) !== undefined) targets.set(key, { key, sliders: [] });
  }
  for (const { node } of statements.values()) {
    walkAST(node, part => {
      if (part.k !== "Comp" || part.name !== "SliderControl") return;
      const binding = part.args[2];
      if (binding?.k === "StateRef") targets.get(binding.n)?.sliders.push(part);
    });
  }
  return [...targets.values()];
}

function words(text: string): string[] {
  return text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z]{2,}/g) ?? [];
}

function findTarget(targets: Target[], instruction: string): Target | undefined {
  const named = instruction.match(/\$[a-z_]\w*/gi);
  if (named) return named.length === 1 ? targets.find(t => t.key.toLowerCase() === named[0]?.toLowerCase()) : undefined;
  const terms = new Set(words(instruction));
  const labels = targets.filter(({ sliders }) => sliders.some(({ args }) =>
    args[1]?.k === "Str" && args[1].v && instruction.toLowerCase().includes(args[1].v.toLowerCase())));
  if (labels.length) return labels.length === 1 ? labels[0] : undefined;
  const matches = targets.filter(t => words(t.key).some(word => terms.has(word)));
  if (matches.length) return matches.length === 1 ? matches[0] : undefined;
  return undefined;
}



/** Only an explicit absolute edit can write to a stored measurement. */
export function isExactMeasurementSetter(instruction: string): boolean {
  const text = instruction.trim();
  if (/^(?:(?:please|stp)\s+)?(?:change|update|fix|modifie|corrige)\s+(?:(?:the|la|le)\s+)?(?:formula|formule|calculation|calcul)\b/iu.test(text)) return false;
  return /^(?:(?:please|stp|peux-tu|could you)\s+)?(?:set|change|adjust|mets|fixe|règle|regle|passe)\s+.+?\s+(?:to|à)\s+(?:(?:[$€£¥]|EUR|USD|GBP|JPY|CHF|CAD)\s*)?[-+]?\d/iu.test(text);
}

function requestedUnit(text: string, amount: string, index: number): string | undefined {
  const prefix = /(?:[$€£¥]|\b(?:EUR|USD|GBP|JPY|CHF|CAD))\s*$/iu.exec(text.slice(0, index))?.[0]?.trim();
  const suffix = text.slice(index + amount.length).trim().replace(/[.!?]$/u, "").trim();
  const first = prefix ? unitKey(prefix) : "";
  const last = suffix ? unitKey(suffix) : "";
  if (first && last && first !== last) return first + " " + last;
  return first || last || undefined;
}

function sliderValue(slider: Slider, value: number, requested?: string): number | string {
  const [, label, , min, max, step, prefix, unit] = slider.args;
  const name = label?.k === "Str" ? label.v : "This slider";
  const display = displayedMeasure(prefix?.k === "Str" ? prefix.v : "", unit?.k === "Str" ? unit.v : "");
  const incompatible = "Use the displayed unit" + (display.unit ? " (" + display.unit + ")" : "") + " for " + name + ".";
  if (requested) {
    const ambiguousTemperature = /\b(?:difference|delta|variation|écart|offset)\b/iu.test(name) && /^(?:°C|°F|K)$/u.test(display.unit);
    const converted = ambiguousTemperature && requested !== display.unit ? undefined : convertMeasure(value, requested, display.unit);
    if (converted === undefined || !display.unit) return incompatible;
    value = converted;
  }
  const lower = literalNumber(min), upper = literalNumber(max), interval = literalNumber(step);
  if (lower === undefined || upper === undefined || interval === undefined || interval <= 0) return `Adjust ${name} with its slider.`;
  const ticks = (value - lower) / interval;
  const tolerance = 8 * Number.EPSILON * Math.max(1, Math.abs(ticks));
  if (value < lower || value > upper || Math.abs(ticks - Math.round(ticks)) > tolerance) {
    return `${name} accepts ${lower} to ${upper} in steps of ${interval}.`;
  }
  return value;
}

/** An Instant edit is one explicit measurement. Never ignore units, round or clamp it. */
export function numericRefine(code: string, instruction: string): Record<string, number> | string | null {
  if (!isExactMeasurementSetter(instruction)) return null;
  const text = instruction.replace(/\$[a-z_]\w*/gi, "");
  const amounts = [...text.matchAll(/[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:[.,]\d+)?/g)];
  const amount = amounts[0];
  if (amounts.length !== 1 || !amount?.[0] || amount.index === undefined) return null;
  const target = findTarget(targetsFor(code), instruction);
  if (!target) return null;
  const value = Number(amount[0].replace(/,(?=\d{3}(?:,|\.|$))/g, "").replace(",", "."));
  if (!Number.isFinite(value)) return null;
  const unit = requestedUnit(text, amount[0], amount.index);
  if (unit && target.sliders.length === 0) return null;
  let converted: number | undefined;
  for (const slider of target.sliders) {
    const next = sliderValue(slider, value, unit);
    if (typeof next === "string") return next;
    if (converted !== undefined && converted !== next) return "These controls share a value but use different units.";
    converted = next;
  }
  return { [target.key]: converted ?? value };
}
