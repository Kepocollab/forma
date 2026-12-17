import { describe, expect, it } from "vitest";
import { classifyDesktopPrompt, offlineFallbackDesktopIntent } from "@/desktop/companionSpeech";
import { ALL_OUTIL_IDS, routeOutilPrompt, type OutilId } from "./outilsIntent";

export const AMBIGUOUS_20_PROMPTS: ReadonlyArray<readonly [OutilId, string]> = [
  ["minuteur", "mes pâtes vont brûler dans 8 min"],
  ["routine", "je dois me préparer demain entre 7h et 8h15"],
  ["partir", "j'ai un train à 14h30, faut que je décolle à quelle heure ?"],
  ["sommeil", "je veux me lever frais à 7h demain"],
  ["rebours", "c'est dans longtemps le 15 août ?"],
  ["enveloppes", "j'ai 60 € à tenir jusqu'à dimanche"],
  ["addition", "on était 4 au resto pour 92 euros"],
  ["abonnements", "je paye trop de trucs tous les mois entre Netflix et Spotify"],
  ["tirelire", "je veux mettre 400 € de côté pour un vélo"],
  ["kilo", "le paquet de 500g est à 3,20€ et celui de 1kg à 5,90€"],
  ["courses", "il me manque des tomates, du lait et des œufs"],
  ["menu", "qu'est-ce qu'on mange cette semaine ?"],
  ["recette", "comment faire des crêpes pour 6 ?"],
  ["corvees", "qui sort les poubelles cette semaine ?"],
  ["prets", "j'ai laissé ma perceuse chez Léo"],
  ["pilulier", "j'oublie toujours mes gélules du soir"],
  ["eau", "j'ai presque rien bu aujourd'hui"],
  ["habitudes", "je veux courir tous les jours sans casser ma série"],
  ["arrosage", "mon ficus a les feuilles qui tombent"],
  ["frigo", "mes yaourts périment demain"],
];

describe("20 genuinely ambiguous natural-language prompts (1 per Outil)", () => {
  it("covers all 20 distinct Outils", () => {
    expect(AMBIGUOUS_20_PROMPTS.length).toBe(20);
    expect(new Set(AMBIGUOUS_20_PROMPTS.map(([id]) => id))).toEqual(new Set(ALL_OUTIL_IDS));
  });

  it.each(AMBIGUOUS_20_PROMPTS)("delegates ambiguous prompt for %s to AI-first router and rescues offline: %s", (expectedId, prompt) => {
    const desktopIntent = classifyDesktopPrompt(prompt, "fr");
    expect(desktopIntent.kind).toBe("chat");
    const offline = offlineFallbackDesktopIntent(prompt, "fr");
    expect(offline).toEqual({ kind: "tool", toolId: expectedId });
    const routed = routeOutilPrompt(prompt, { lang: "fr" });
    expect(routed.kind).toBe("tool");
    if (routed.kind === "tool") {
      expect(routed.toolIds[0]).toBe(expectedId);
    }
  });
});
