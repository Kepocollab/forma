import { describe, expect, it } from "vitest";
import { homeDialChips } from "./homeChips";
import { dialQuantity, turnQuantity } from "@/components/studio/dialQuantity";
import type { ContextLang } from "@/context/types";

const LANGS: readonly ContextLang[] = ["en", "fr"];
const CURRENCIES = ["USD", "EUR", "GBP"] as const;

describe("homeDialChips", () => {
  it("keeps one currency per screen, formatted by Intl", () => {
    expect(homeDialChips("en", "USD")).toEqual(["$2,500 emergency fund", "$4,500 Japan trip", "45 min focus"]);
    expect(homeDialChips("en", "EUR")).toEqual(["€2,500 emergency fund", "€4,500 Japan trip", "45 min focus"]);
    expect(homeDialChips("en", "GBP")).toEqual(["£2,500 emergency fund", "£4,500 Japan trip", "45 min focus"]);
    expect(homeDialChips("fr", "EUR")).toEqual([
      "2\u202F500\u202F€ fonds d’urgence", "4\u202F500\u202F€ voyage Japon", "45 min concentration",
    ]);
    expect(homeDialChips("fr", "GBP")).toEqual([
      "2\u202F500\u202F£ fonds d’urgence", "4\u202F500\u202F£ voyage Japon", "45 min concentration",
    ]);
    expect(homeDialChips("fr", "USD")[0]).toBe("2\u202F500\u202F$ fonds d’urgence");
  });

  it("never mixes two currencies in the same three chips", () => {
    const mark = (chip: string) => chip.replace(/[\d\u202F,.]/g, "").split(" ").find((part) => /^[$€£¥]$|^[A-Z]{3}$/.test(part));
    for (const lang of LANGS) {
      for (const currency of CURRENCIES) {
        const [first, second] = homeDialChips(lang, currency);
        expect(mark(first!)).toBeTruthy();
        expect(mark(first!)).toBe(mark(second!));
      }
    }
  });

  it("keeps every number turnable by the workshop dial", () => {
    for (const lang of LANGS) {
      for (const currency of CURRENCIES) {
        const chips = homeDialChips(lang, currency);
        const amounts = [2500, 4500, 45];
        chips.forEach((chip, index) => {
          const quantity = dialQuantity(chip);
          expect(quantity?.units).toBe(amounts[index]);
          const turned = turnQuantity(chip, quantity, 1);
          expect(turned).not.toBe(chip);
          expect(dialQuantity(turned)?.units).toBe(amounts[index]! + 1);
        });
      }
    }
  });
});
