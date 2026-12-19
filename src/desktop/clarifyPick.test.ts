import { describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { formaLibrary } from "@/openui/library";
import { buildOutilProgram } from "@/engine/outilsCatalog";
import { buildClarifyPickReplay, resolveClarifyTargetTool } from "./clarifyPick";
import { buildLocalFallback } from "./desktopOpenUiHelpers";
import { buildOverlaySystemAddendum } from "./desktopOpenUiActions";

const formaSchema = formaLibrary.toJSONSchema();

describe("clarifyPick (OutilClarify choice resolution & prompt preservation)", () => {
  it("maps single-tool FR and EN OutilClarify choices to exact catalog toolIds", () => {
    const cases: ReadonlyArray<readonly [string, "fr" | "en", string | undefined]> = [
      ["Tâches & planning", "fr", undefined],
      ["Tasks & weekly plan", "en", undefined],
      ["Repas de la semaine", "fr", "menu"],
      ["Weekly meal plan", "en", "menu"],
      ["Budget de la semaine", "fr", "enveloppes"],
      ["Weekly budget envelopes", "en", "enveloppes"],
      ["Enveloppes semaine", "fr", "enveloppes"],
      ["Weekly envelopes", "en", "enveloppes"],
      ["Agenda Google Calendar", "fr", "calendar"],
      ["Google Calendar schedule", "en", "calendar"],
      ["Agenda", "fr", "calendar"],
      ["Calendrier", "fr", "calendar"],
      ["Calendrier d'arrosage", "fr", "arrosage"],
      ["Menu de la semaine", "fr", "menu"],
      ["Weekly menu", "en", "menu"],
      ["Recette du soir", "fr", "recette"],
      ["Evening recipe", "en", "recette"],
      ["Contenu du frigo", "fr", "frigo"],
      ["Fridge check", "en", "frigo"],
      ["Routine du matin", "fr", "routine"],
      ["Morning routine", "en", "routine"],
      ["Quand partir", "fr", "partir"],
      ["When to leave", "en", "partir"],
      ["Grille d'habitudes", "fr", "habitudes"],
      ["Habit grid", "en", "habitudes"],
      ["Mes abonnements", "fr", "abonnements"],
      ["Subscriptions", "en", "abonnements"],
      ["Ma tirelire", "fr", "tirelire"],
      ["Savings jar", "en", "tirelire"],
      ["Liste de courses", "fr", "courses"],
      ["Shopping list", "en", "courses"],
      ["Minuteur", "fr", "minuteur"],
      ["Kitchen timer", "en", "minuteur"],
      ["Mes emails", "fr", "gmail"],
      ["Google Drive", "en", "drive"],
      ["Pull request", "en", "gh-pr"],
      ["Monid · Tendances", "fr", "monid-trend"],
      ["enveloppes", "fr", "enveloppes"],
      ["Courses et minuteur", "fr", undefined],
      ["Agenda et emails", "fr", undefined],
    ];
    for (const [label, lang, expected] of cases) {
      expect(resolveClarifyTargetTool(label, lang), `${lang}: ${label}`).toBe(expected);
    }
  });

  it("preserves original prompt data and passes resolved targetToolId for OutilClarify clicks", () => {
    const original = "Gère mon budget : 200€ courses, 50€ sorties avec Léa";
    const pick = buildClarifyPickReplay({
      choice: "Enveloppes semaine",
      originalPrompt: original,
      fromClarify: true,
      lang: "fr",
    });
    expect(pick).toEqual({
      prompt: `Enveloppes semaine (${original})`,
      targetToolId: "enveloppes",
      baseCode: "",
      fromClarify: true,
    });
    const addendum = buildOverlaySystemAddendum(pick.targetToolId, "auto", false, "fr", pick.fromClarify);
    expect(addendum).toContain("WeeklyEnvelopes");
    expect(addendum).toContain("NEVER emit OutilClarify again");

    const broad = buildClarifyPickReplay({
      choice: "Tâches & planning",
      originalPrompt: "Organise ma semaine : rapport lundi, dentiste mardi",
      fromClarify: true,
      lang: "fr",
    });
    expect(broad).toEqual({
      prompt: "Tâches & planning (Organise ma semaine : rapport lundi, dentiste mardi)",
      targetToolId: undefined,
      baseCode: "",
      fromClarify: true,
    });
  });

  it("respects explicit toolId, deduplicates matching prompt, and scopes non-clarify picks", () => {
    expect(buildClarifyPickReplay({
      choice: "Budget custom",
      originalPrompt: "200€",
      fromClarify: true,
      lang: "fr",
      explicitToolId: "enveloppes",
    }).targetToolId).toBe("enveloppes");

    expect(buildClarifyPickReplay({
      choice: "Budget 200€",
      originalPrompt: "budget 200€",
      fromClarify: true,
      lang: "fr",
      explicitToolId: "not-a-tool",
    })).toEqual({
      prompt: "Budget 200€",
      targetToolId: undefined,
      baseCode: "",
      fromClarify: true,
    });

    expect(buildClarifyPickReplay({
      choice: "Minuteur 5 min",
      originalPrompt: "Gère ma soirée",
      fromClarify: false,
      lang: "fr",
    })).toEqual({
      prompt: "Minuteur 5 min",
      targetToolId: undefined,
      baseCode: undefined,
      fromClarify: false,
    });
  });

  it("keeps buildLocalFallback locked to targetToolId even when combined original prompt mentions other tools", () => {
    const combined = "Enveloppes semaine (Organise ma semaine : Courses 120€, Sorties 80€, dentiste mardi 14:00, pâtes 10 min)";
    const code = buildLocalFallback(combined, "enveloppes", "auto", "fr", [], "");
    expect(code).toContain("WeeklyEnvelopes(");
    expect(code).not.toContain("LeaveWhen(");
    expect(code).not.toContain("KitchenTimer(");
    const parsed = createParser(formaSchema, "Surface").parse(code);
    expect(parsed.meta.errors).toEqual([]);
    expect(parsed.meta.unresolved).toEqual([]);

    const open = buildOutilProgram("enveloppes", "fr", { envelopes: ["Courses:80:40"] });
    const patched = buildLocalFallback(combined, "enveloppes", "auto", "fr", [], open);
    expect(patched.match(/\bWeeklyEnvelopes\s*\(/g)).toHaveLength(1);
    const patchedParsed = createParser(formaSchema, "Surface").parse(patched);
    expect(patchedParsed.meta.errors).toEqual([]);
  });
});
