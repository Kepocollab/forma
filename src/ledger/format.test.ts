import { describe, expect, it } from "vitest";
import { currencySymbol } from "./format";

describe("currencySymbol", () => {
  it("renders the symbol used by money() instead of the ISO code", () => {
    expect(currencySymbol({ lang: "fr", currency: "EUR" })).toBe("€");
    expect(currencySymbol({ lang: "en", currency: "USD" })).toBe("$");
    expect(currencySymbol({ lang: "en", currency: "GBP" })).toBe("£");
  });

  it("falls back to the code when no currency is set", () => {
    expect(currencySymbol({ lang: "fr", currency: "" })).toBe("");
  });
});
