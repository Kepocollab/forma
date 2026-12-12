import { describe, expect, it } from "vitest";
import { resolveLocalScenario } from "@/engine/scenarios";
import { universalInstant } from "@/engine/universalInstant";

describe("Unmeasured comparisons", () => {
  it.each([
    ["Compare Nova vs Atlas for video editing", "Nova vs Atlas", "video editing", "en"],
    ["Compare Atlas vs Nova for video editing", "Atlas vs Nova", "video editing", "en"],
    ["Compare Jet Pro and Comet for running", "Jet Pro vs Comet", "running", "en"],
    ["Comparer Nova et Atlas pour le montage vidéo ?", "Nova vs Atlas", "le montage vidéo", "fr"],
    ["Compare Orion contre Véga pour mon studio.", "Orion vs Véga", "mon studio", "fr"],
    ["J’hésite entre A et B pour mon studio.", "A vs B", "mon studio", "fr"],
    ["Nova ou Atlas pour le montage vidéo ?", "Nova vs Atlas", "le montage vidéo", "fr"],
    ["Should I choose Nova or Atlas for video editing?", "Nova vs Atlas", "video editing", "en"],
    ["Peux-tu comparer Nova avec Atlas pour mes vidéos ?", "Nova vs Atlas", "mes vidéos", "fr"],
    ["Compare Nova to Atlas for my team", "Nova vs Atlas", "my team", "en"],
    ["Qui choisir entre Nova et Atlas ?", "Nova vs Atlas", "", "fr"],
    ["Which is better, Nova or Atlas for video editing?", "Nova vs Atlas", "video editing", "en"],
    ["Pour le montage vidéo, Nova ou Atlas ?", "Nova vs Atlas", "le montage vidéo", "fr"],
    ["Compare A, B and C for home use", "A vs B vs C", "home use", "en"],
    ["Compare One vs Two vs Three vs Four vs Five", "One vs Two vs Three vs Four vs Five", "", "en"],
  ])("separates candidates and purpose without making up results for %s", (prompt, title, purpose, lang) => {
    const surface = resolveLocalScenario({ prompt });
    expect(surface.id).toBe("universal-compare");
    expect(surface.title).toBe(title);
    expect(surface.code).not.toMatch(/leads the shortlist|MatrixCandidate\(|\$selected =/);
    const args = [JSON.stringify(title.split(" vs ")).replaceAll('","', '", "'), JSON.stringify(purpose), JSON.stringify(lang), "$evidence"].join(", ");
    expect(surface.code).toContain(`EvidenceGrid(${args})`);
    expect(surface.code).toContain(`@EvidenceSummary(${args})`);
  });

  it("keeps lowercase brand spelling and deduplicates options", () => {
    expect(universalInstant("Compare iPhone vs iPhone vs Pixel")?.title).toBe("iPhone vs Pixel");
  });

  it.each(["Compare renting and buying a home", "Louer ou acheter", "Book Paris and Lisbon for two weeks", "Compare laptops under budget", "Compare cities", "Plan a trip to Paris or Tokyo", "Compare laptops under budget and pick the best fit"])(
    "keeps non-comparison routes for %s", (prompt) => expect(universalInstant(prompt)).toBeNull(),
  );
});
