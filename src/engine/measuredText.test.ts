import { describe, expect, it } from "vitest";
import { normalizeMeasuredText, parseMeasuredText, singleConversion } from "./measuredText";
import { convertMeasure, measurementConversion, monetary } from "./measurementUnits";

describe("isolated measurements", () => {
  it.each([
    ["0 mL", 0, "mL"], ["0,025 L", 0.025, "L"], ["12ml", 12, "mL"], ["+2 cL", 2, "cL"],
    ["0.5 litre", 0.5, "L"], ["−1,25 kilogrammes", -1.25, "kg"], ["-40°C", -40, "°C"],
    ["3\u202f500,25 mm", 3500.25, "mm"], ["3\u00a0500.25 ms", 3500.25, "ms"],
    ["−0 s", 0, "s"], ["80 g", 80, "g"], ["10 Δ°C", 10, "Δ°C"],
    ["-12,50 €", -12.5, "EUR"], ["USD 13.25", 13.25, "USD"],
  ] as const)("recognizes %s", (text, value, unit) => {
    expect(parseMeasuredText(text)).toEqual({ value, unit });
  });

  it.each([
    "12 ML", "10 Ms", "80 KG", "-40 °c", "1,234 mL", "1.234 L", "1,234.25 g", "1.234,25 g", "12 34 mm",
    "A-12 mL", "REF 12 kg", "#12 g", "012 h", "lot 8", "12", "12 g + 2 g", "1 h 15 min", "1.2e3 g",
    "12 mL / jour", "10-12 mL", "12 ± 1 mL", "NaN g", "3 mL\n", "$15", "15 ¥",
    "0.0000000000000000000000000000000000000000000000000000000000000 g".replace("0 g", "1 g"),
  ])("does not guess %s", (text) => {
    expect(parseMeasuredText(text)).toBeNull();
  });

  it("compares only after normalization without treating numbers as temperatures or prices", () => {
    const small = normalizeMeasuredText("12 mL");
    const large = normalizeMeasuredText("0,025 L");
    expect(small?.family).toBe(large?.family);
    expect(small?.value).toBeLessThan(large!.value);
    expect(normalizeMeasuredText("12 EUR")?.family).not.toBe(normalizeMeasuredText("12 USD")?.family);
    expect(normalizeMeasuredText("0 °C")?.family).not.toBe(normalizeMeasuredText("0 Δ°C")?.family);
    expect(normalizeMeasuredText("32 °F")?.value).toBeCloseTo(normalizeMeasuredText("0 °C")!.value);
    expect(normalizeMeasuredText("-300 °C")).toBeNull();
    expect(normalizeMeasuredText("1,234 mm")).toBeNull();
  });
});

describe("one requested conversion", () => {
  it.each([
    ["12 mL", "Convert this to L", "0.012 L", "equivalent"],
    ["0,025 L", "Convertis en mL", "25 mL", "equivalent"],
    ["-2,5 kg", "Mets cette valeur en grammes", "−2500 g", "equivalent"],
    ["0 h", "Convert to seconds", "0 s", "equivalent"],
    ["1 min", "Convert minutes to milliseconds", "60 000 ms", "equivalent"],
    ["120 s", "en min", "2 min", "equivalent"],
    ["2 cm", "Convert 2 cm to mm", "20 mm", "equivalent"],
    ["-40 °C", "Convert from °C to °F", "-40 °F", "equivalent"],
    ["0 °C", "Convert to Fahrenheit", "32 °F", "equivalent"],
    ["10 Δ°C", "Convert to Δ°F", "18 Δ°F", "equivalent"],
    ["0 K", "Convert to °C", "−273,15 °C", "equivalent"],
    ["1 min", "Convert to hours", "0.016666666666666666 h", "equivalent"],
    ["10 EUR", "Convert from EUR to USD at 1 EUR = 1.25 USD", "12.5 USD", "equivalent"],
    ["0,025 L", "Convertis en mL", "250 mL", "wrong"],
    ["0.025 L", "Convert to mL", "25 cL", "wrong"],
    ["20 °C", "Convert to °F", "36 °F", "wrong"],
    ["10 Δ°C", "Convert to Δ°F", "50 Δ°F", "wrong"],
    ["-40 °C", "Convert to °F", "40 °F", "wrong"],
    ["0 mL", "Convert to L", "0.00000001 L", "wrong"],
    ["12 mL", "Convert to L", "0.0120000001 L", "wrong"],
    ["12 mL", "Convert to grams", "12 g", "unverified"],
    ["12 mL", "Convert to ML", "0.012 ML", "unverified"],
    ["12 mL", "Convert 13 mL to L", "0.013 L", "unverified"],
    ["0,025 L", "Convert from cL to mL", "0.25 mL", "unverified"],
    ["12 mL", "Convert to L", "0.012 L (done)", "unverified"],
    ["12 mL", "Convert to L", "0.012 L and 12 mL", "unverified"],
    ["1.234 kg", "Convert to g", "1234 g", "unverified"],
    ["-300 °C", "Convert to °F", "−508 °F", "unverified"],
    ["10 °C", "Convert this temperature difference to °F", "18 °F", "unverified"],
    ["10 Δ°C", "Convert to °F", "50 °F", "unverified"],
    ["10 EUR", "Convert to USD", "10.9 USD", "unverified"],
    ["10 EUR", "Convert from EUR to USD at 1 USD = 1.25 EUR", "12.5 USD", "unverified"],
    ["10 EUR", "Convert from EUR to USD at 1 EUR = 0 USD", "0 USD", "unverified"],
    ["12 mL", "Set to 30 mL", "30 mL", "other"],
    ["12 mL", "Rename to Bleu profond", "Bleu profond", "other"],
    ["A short paragraph", "Convert this text into a headline", "A headline", "other"],
    ["12 mL", "Do not convert to L; mark as pending", "Pending", "other"],
  ])("%s / %s / %s → %s", (text, request, response, status) => {
    expect(singleConversion(text, request, response)).toBe(status);
  });

  it.each([
    ["12 mL", "En litres stp", "0.021 L", "wrong"],
    ["12 mL", "Peux-tu le mettre en litres ?", "0.021 L", "wrong"],
    ["12 mL", "Convert this 13 mL to L", "0.013 L", "unverified"],
    ["12 mL", "Mets cette valeur en ML", "12 ML", "unverified"],
    ["32.09 °F", "Convert to °C", "0.05 °C", "equivalent"],
    ["32.09 °F", "Convert to °C", "0.0500000000001 °C", "wrong"],
    ["10 °C", "Convert the interval to °F", "50 °F", "unverified"],
    ["10 °C", "Convertis l’écart thermique en °F", "50 °F", "unverified"],
    ["10 Δ°C", "Convert the temperature interval to °F", "18 Δ°F", "equivalent"],
    ["10 Δ°C", "Convert the temperature interval to °F", "18 °F", "wrong"],
    ["10 EUR", "Convert from EUR to USD at 1 EUR = 1.25 USD at 1 EUR = 4.5 USD", "12.5 USD", "unverified"],
    ["12 mL", "Convert this text into a headline", "A headline", "other"],
    ["12 mL", "Réécris ce libellé en français", "12 millilitres", "other"],
    ["12 mL", "Show this in red", "rouge", "other"],
    ["12 mL", "Change label to GBP", "GBP", "other"],
  ])("handles incomplete or ambiguous language: %s / %s", (value, instruction, answer, expected) => {
    expect(singleConversion(value, instruction, answer)).toBe(expected);
  });

  it("preserves the existing named-field and currencies contract while adding volume", () => {
    expect(measurementConversion("Convert the weight from kilograms to grams")).toEqual({ label: "weight", from: "kg", to: "g", rate: undefined });
    expect(measurementConversion("Convert volume from mL to L")).toMatchObject({ label: "volume", from: "mL", to: "L" });
    expect(convertMeasure(25, "mL", "L")).toBeCloseTo(0.025);
    expect(monetary("$")).toBe(true);
  });
});
