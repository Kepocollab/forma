import { describe, expect, it } from "vitest";
import { supportsLocalPrompt } from "./scenarios";

describe("the free-text entrance never substitutes a demo on a shared word", () => {
  it.each([
    "Concentration de sucre : observe la réaction des levures.",
    "Dans cette plantation, compte les insectes chaque semaine.",
    "How often should I save a sketch of my pottery?",
    "The battery of a hearing aid is not a laptop.",
    "Je veux comparer des médias, pas économiser pour un voyage.",
    "My old cinema ticket has a date and a trip number.",
    "Mark the portrait as finished today.",
    "Annoter les cartes sonores d'un spectacle",
    "J’ai un planning pour la semaine. Jouons de la musique.",
    "Record the room temperature for 8 days.",
  ])("does not answer %s with fabricated settings", prompt => {
    expect(supportsLocalPrompt(prompt)).toBe(false);
  });
  it.each([
    "Map London and Paris", "Compare Kaolin vs Porcelain",
    "Poste un repère sur une image.", "Plan a half marathon",
    "Storyboard de 6 secondes", "Compare renting and buying a home over ten years",
    "Plan a 10-week piano course",
  ])("keeps the unambiguous local path: %s", prompt => {
    expect(supportsLocalPrompt(prompt)).toBe(true);
  });
});
