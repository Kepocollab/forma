import { describe, expect, it } from "vitest";
import { currencySign, localeCurrency } from "./localeCurrency";

describe("localeCurrency", () => {
  it("reads the region, not the interface language", () => {
    expect(localeCurrency(["en-FR"], "UTC")).toBe("EUR");
    expect(localeCurrency(["fr-CA"], "UTC")).toBe("CAD");
    expect(localeCurrency(["en-GB"], "UTC")).toBe("GBP");
    expect(localeCurrency(["de-CH"], "UTC")).toBe("CHF");
    expect(localeCurrency(["zh-Hant-TW", "en-US"], "UTC")).toBe("USD");
  });
  it("falls back on the time zone when no region is given", () => {
    expect(localeCurrency(["en"], "Europe/Paris")).toBe("EUR");
    expect(localeCurrency(["en"], "Europe/London")).toBe("GBP");
    expect(localeCurrency(["fr"], "Europe/Zurich")).toBe("CHF");
    expect(localeCurrency(["en"], "Europe/Istanbul")).toBe("USD");
    expect(localeCurrency(["en"], "Australia/Sydney")).toBe("AUD");
    expect(localeCurrency([], "")).toBe("USD");
  });
  it("gives short signs", () => {
    expect(currencySign("EUR", "fr")).toBe("€");
    expect(currencySign("USD", "en")).toBe("$");
    expect(currencySign("GBP", "en")).toBe("£");
  });
});
