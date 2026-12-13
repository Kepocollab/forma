import { describe, expect, it } from "vitest";
import { pickupValue, type PickupResult } from "./pickupValue";

const copy = (value: string): PickupResult => ({ ok: true, value, converted: false });
const conversion = (value: string): PickupResult => ({ ok: true, value, converted: true });
const refusal = (reason: "incompatible" | "unclear" | "same"): PickupResult => ({ ok: false, reason });

describe("local value transfer", () => {
  it.each([
    ["Indigo", "Bleu", "fr", copy("Indigo")],
    ["  Bleu outremer  ", " Gris ", "fr", copy("  Bleu outremer  ")],
    ["Indigo", "", "fr", copy("Indigo")],
    ["12,5", "20", "fr", copy("12,5")],
    ["−0,5", "20", "fr", copy("−0,5")],
    ["25", " ", "en", copy("25")],
    ["25 mL", "", "fr", copy("25 mL")],
    ["25ml", "12 mL", "en", copy("25ml")],
    [" 25 kilogrammes ", "12 kg", "fr", copy(" 25 kilogrammes ")],
    ["15 €", "12 EUR", "fr", copy("15 €")],
    ["Indigo", "Indigo", "fr", refusal("same")],
    ["25 mL", "0,025 L", "fr", refusal("same")],
    ["", "Bleu", "fr", refusal("unclear")],
    ["  ", "", "en", refusal("unclear")],
  ] as const)("keeps literal text and identical-unit values: %s → %s (%s)", (source, target, lang, result) => {
    expect(pickupValue(source, target, lang)).toEqual(result);
  });

  it.each([
    ["25 mL", "0,2 L", "fr", conversion("0,025 L")],
    ["25 mL", "0.2 L", "en", conversion("0.025 L")],
    ["1234 mL", "0,2 L", "fr", conversion("1,2340 L")],
    ["−250 mL", "0.2 L", "en", conversion("-0.25 L")],
    ["0 kg", "5 g", "fr", conversion("0 g")],
    ["1,25 kg", "90 g", "fr", conversion("1250 g")],
    ["0.7 L", "60 cL", "en", conversion("70 cL")],
    ["3,1 mL", "0,2 L", "fr", conversion("0,0031 L")],
    ["90 s", "2 min", "en", conversion("1.5 min")],
    ["0.0015 s", "22 ms", "en", conversion("1.5 ms")],
    ["32,09 °F", "10 °C", "fr", conversion("0,05 °C")],
    ["10 Δ°C", "1 Δ°F", "en", conversion("18 Δ°F")],
    ["-40 °C", "50 °F", "en", conversion("-40 °F")],
    ["10 min", "1 h", "en", refusal("unclear")],
    ["0 °C", "10 Δ°F", "en", refusal("incompatible")],
    ["-300 °C", "10 °F", "en", refusal("unclear")],
    ["5 kg", "25 mL", "fr", refusal("incompatible")],
    ["12 EUR", "20 USD", "en", refusal("unclear")],
    ["$20", "25 USD", "en", refusal("unclear")],
  ] as const)("only converts exact quantities in the known dimension: %s → %s", (source, target, lang, result) => {
    expect(pickupValue(source, target, lang)).toEqual(result);
  });

  it.each([
    ["25", "25 mL", "fr", refusal("unclear")],
    ["25 mL", "25", "en", refusal("unclear")],
    ["Indigo", "25 mL", "fr", refusal("incompatible")],
    ["25 mL", "Indigo", "fr", refusal("incompatible")],
    ["1,234", "2", "en", refusal("unclear")],
    ["1.234 L", "0.5 L", "fr", refusal("unclear")],
    ["12 ML", "12 mL", "fr", refusal("unclear")],
    ["10-12 mL", "25 mL", "fr", refusal("unclear")],
    ["12 mL + 3 mL", "25 mL", "fr", refusal("unclear")],
    ["12", "1 200,99", "fr", copy("12")],
    ["2026-12-13", "", "en", refusal("unclear")],
    ["13/12/2026", "14/12/2026", "fr", refusal("unclear")],
    ["03:12", "07:00", "en", refusal("unclear")],
    ["13 décembre 2026", "", "fr", refusal("unclear")],
    ["December 13, 2026", "", "en", refusal("unclear")],
    ["Sun, Dec 13 2026", "", "en", refusal("unclear")],
    ["AB-0125", "CD-0199", "fr", refusal("unclear")],
    ["#123", "Bleu", "fr", refusal("unclear")],
    ["012", "", "en", refusal("unclear")],
    ["ABC123", "Bleu", "en", refusal("unclear")],
    ["SKU AB-12", "Bleu", "en", refusal("unclear")],
    ["=SUM(10,20)", "", "en", refusal("unclear")],
    ["+SUM(10,20)", "", "en", refusal("unclear")],
    ["@Round(12, 2)", "", "en", refusal("unclear")],
    ["SUM(12, 2)", "", "en", refusal("unclear")],
    ["Indigo (poudre)", "Bleu", "fr", copy("Indigo (poudre)")],
    ["2+2", "4", "en", refusal("unclear")],
    ["Indigo\nvert", "", "fr", refusal("unclear")],
    ["Pigment Indigo 12", "Bleu pastel", "fr", copy("Pigment Indigo 12")],
  ] as const)("does not guess units, identifiers, formulae, or numeric punctuation: %s → %s", (source, target, lang, result) => {
    expect(pickupValue(source, target, lang)).toEqual(result);
  });
});
