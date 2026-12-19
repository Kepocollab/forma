import { describe, expect, it } from "vitest";
import { resolveDesktopToolContext } from "./desktopTools";
import { createInitialFs } from "./explorerFs";

const DECIMAL_AND_VERSION_PROMPTS = [
  "Budget $400.50 for groceries",
  "Split $78.10 dinner between Alex and Maya",
  "Répartis 12.50€ pour Paris",
  "Plan release v2.10 for Paris launch",
  "Compare 1.25 vs 2.50 budget",
] as const;

describe("resolveDesktopToolContext decimal and version filtering", () => {
  it("returns null for decimal amounts and version numbers in English and French", () => {
    const cases: readonly (readonly ["en" | "fr", ReturnType<typeof createInitialFs>])[] = [
      ["en", createInitialFs("en")],
      ["fr", createInitialFs("fr")],
    ];

    for (const [lang, desk] of cases) {
      for (const prompt of DECIMAL_AND_VERSION_PROMPTS) {
        expect(resolveDesktopToolContext(prompt, desk, lang), `${lang}: ${prompt}`).toBeNull();
      }
    }
  });

  it("still resolves genuine file references with alphabetic extensions", () => {
    const deskEn = createInitialFs("en");
    expect(resolveDesktopToolContext("Read Budget_Q4.csv", deskEn, "en")?.matchedNames).toContain("Budget_Q4.csv");
    expect(resolveDesktopToolContext("Open Paris_Map.url", deskEn, "en")?.matchedNames).toContain("Paris_Map.url");
    expect(resolveDesktopToolContext("Check \"Budget_Q4.csv\" totals", deskEn, "en")?.matchedNames).toContain("Budget_Q4.csv");
    expect(resolveDesktopToolContext("Summarize my budget file", deskEn, "en")?.matchedNames).toContain("Budget_Q4.csv");

    const deskFr = createInitialFs("fr");
    expect(resolveDesktopToolContext("Lis Budget_Q4.csv", deskFr, "fr")?.matchedNames).toContain("Budget_Q4.csv");
    expect(resolveDesktopToolContext("Ouvre Carte_Paris.url", deskFr, "fr")?.matchedNames).toContain("Carte_Paris.url");
  });
});
