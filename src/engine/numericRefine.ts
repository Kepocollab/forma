import { walkAST, type ASTNode } from "@openuidev/lang-core";
import { readRefineProgram } from "./refineLists";

type Slider = Extract<ASTNode, { k: "Comp" }>;
interface Target { key: string; sliders: Slider[] }

/** Match by the actual binding. The display name, field key and $variable can all differ. */
function targetsFor(code: string): Target[] {
  const statements = readRefineProgram(code);
  const targets = new Map<string, Target>();
  for (const [key, { node }] of statements) {
    if (key.startsWith("$") && node.k === "Num") targets.set(key, { key, sliders: [] });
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
  return targets.length === 1 ? targets[0] : undefined;
}

function requestedCurrency(instruction: string): string | undefined {
  if (/€|\b(?:euros?|eur)\b/i.test(instruction)) return "€";
  if (/£|\b(?:pounds?|gbp)\b/i.test(instruction)) return "£";
  if (/\$(?![a-z_])|\b(?:dollars?|usd)\b/i.test(instruction)) return "$";
  return undefined;
}

function sliderError(slider: Slider, value: number, currency: string | undefined): string | null {
  const [, label, , min, max, step, prefix] = slider.args;
  const name = label?.k === "Str" ? label.v : "This slider";
  if (currency && (prefix?.k !== "Str" || prefix.v !== currency)) return `Use the displayed currency for ${name}.`;
  if (min?.k !== "Num" || max?.k !== "Num" || step?.k !== "Num" || step.v <= 0) return `Adjust ${name} with its slider.`;
  const ticks = (value - min.v) / step.v;
  const tolerance = 8 * Number.EPSILON * Math.max(1, Math.abs(ticks));
  if (value < min.v || value > max.v || Math.abs(ticks - Math.round(ticks)) > tolerance) {
    return `${name} accepts ${min.v} to ${max.v} in steps of ${step.v}.`;
  }
  return null;
}

/** An Instant edit is one explicit value. Never silently round or clamp a requested amount. */
export function numericRefine(code: string, instruction: string): Record<string, number> | string | null {
  const text = instruction.replace(/\$[a-z_]\w*/gi, "");
  if (/\d\s*(?:k|m|b|bn|thousand|million|billion)\b/i.test(text)) return null;
  const amounts = text.match(/-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:[.,]\d+)?/g);
  if (amounts?.length !== 1 || !amounts[0]) return null;
  const target = findTarget(targetsFor(code), instruction);
  if (!target) return null;
  const amount = amounts[0].replace(/,(?=\d{3}(?:,|\.|$))/g, "").replace(",", ".");
  const value = Number(amount);
  if (!Number.isFinite(value)) return null;
  const currency = requestedCurrency(instruction);
  if (currency && target.sliders.length === 0) return null;
  for (const slider of target.sliders) {
    const error = sliderError(slider, value, currency);
    if (error) return error;
  }
  return { [target.key]: value };
}
