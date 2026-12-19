import { describe, expect, it, beforeEach } from "vitest";
import { classifyDesktopPrompt } from "@/desktop/companionSpeech";
import { runDesktopAccessoryAction } from "@/desktop/companionAccessory";
import { applyTraitAccessoryAction, getTraitOutfit, resetTraitOutfit, subscribeTraitOutfit } from "./traitOutfitStore";
import { buildAccessoryMarkup, ACCESSORY_BY_ID } from "./catalog";

const SELF_STYLE_PROMPTS_FR = [
  "donne-toi un style",
  "donne toi un style",
  "donne-toi du style",
  "donne toi du style",
  "tu peux te donner un style",
  "peux-tu te donner un nouveau style ?",
  "donne-toi un look",
  "donne-toi un autre style",
  "trouve-toi un style",
  "crée-toi un style",
  "invente-toi un look",
  "choisis-toi un style",
  "offre-toi un style",
  "stylise-toi",
  "change de style",
] as const;

const SELF_STYLE_PROMPTS_EN = [
  "give yourself a style",
  "give yourself a new look",
  "give yourself a makeover",
  "style yourself",
  "change your style",
] as const;

const NON_ACCESSORY_TOOL_PROMPTS = [
  "minuteur 10 min pâtes",
  "routine du matin départ 8h",
  "quand partir pour 14h30",
  "cycles de sommeil réveil 7h",
  "compte à rebours vacances",
  "enveloppes de la semaine",
  "addition partagée 84 euros à 4",
  "mes abonnements du mois",
  "tirelire objectif 500 euros",
  "prix au kilo comparateur",
  "liste de courses tomates pâtes",
  "menu de la semaine",
  "fiche recette crêpes",
  "roue des corvées",
  "prêts et emprunts",
  "pilulier de la semaine",
  "hydratation objectif 2 litres",
  "mes habitudes de la semaine",
  "arrosage des plantes",
  "contenu du frigo",
] as const;

describe("Trait self-styling regression guard (donne-toi un style & 20-tool coexistence)", () => {
  beforeEach(() => {
    resetTraitOutfit();
  });

  it("routes all FR/EN self-styling phrasings to accessory (never chat hallucination)", () => {
    for (const prompt of SELF_STYLE_PROMPTS_FR) {
      const intent = classifyDesktopPrompt(prompt, "fr");
      expect(intent.kind, `FR prompt "${prompt}" must route to accessory`).toBe("accessory");
    }
    for (const prompt of SELF_STYLE_PROMPTS_EN) {
      const intent = classifyDesktopPrompt(prompt, "en");
      expect(intent.kind, `EN prompt "${prompt}" must route to accessory`).toBe("accessory");
    }
  });

  it("never lets non-reflexive 'donne-moi' prompts hijack accessory styling", () => {
    expect(classifyDesktopPrompt("donne-moi un minuteur de 5 min", "fr").kind).toBe("chat");
    expect(classifyDesktopPrompt("donne-moi la recette des crêpes", "fr").kind).toBe("chat");
  });

  it("never lets any of the 20 everyday tool prompts accidentally trigger accessory", () => {
    for (const prompt of NON_ACCESSORY_TOOL_PROMPTS) {
      const intent = classifyDesktopPrompt(prompt, "fr");
      expect(intent.kind, `Tool prompt "${prompt}" must not route to accessory`).not.toBe("accessory");
    }
    for (const prompt of [
      "Kitchen timer for pasta 10 minutes",
      "timer 5 min",
      "10-minute pasta timer",
      "chrono 5 min",
      "lance un chrono 8 min",
      "mets un chrono de 3 minutes",
      "stopwatch 10 min",
      "chrono",
      "stopwatch",
      "timer",
    ]) {
      expect(classifyDesktopPrompt(prompt, "en").kind, `Timer prompt "${prompt}" must not route to accessory`).not.toBe("accessory");
    }
    expect(classifyDesktopPrompt("Tiens un chronomètre", "fr").kind).toBe("accessory");
    expect(classifyDesktopPrompt("mode chrono", "fr").kind).toBe("accessory");
  });

  it("actually mutates outfit and notifies subscriber when running 'donne-toi un style' repeatedly", () => {
    const events: string[] = [];
    const off = subscribeTraitOutfit((action) => {
      events.push(action.kind);
    });
    try {
      const firstIntent = classifyDesktopPrompt("donne-toi un style", "fr");
      expect(firstIntent.kind).toBe("accessory");
      if (firstIntent.kind !== "accessory") return;

      const cues: string[] = [];
      runDesktopAccessoryAction({
        action: firstIntent.action,
        after: (_ms, fn) => fn(),
        isCurrent: () => true,
        setBase: () => {},
        fireCue: (k) => { cues.push(k); },
      });

      const firstOutfit = { ...getTraitOutfit() };
      expect(firstOutfit.head || firstOutfit.eyes || firstOutfit.hand).toBeTruthy();
      expect(cues).toContain("done");

      for (const id of [firstOutfit.head, firstOutfit.eyes, firstOutfit.hand].filter(Boolean)) {
        const def = ACCESSORY_BY_ID.get(id!);
        expect(def).toBeDefined();
        expect(buildAccessoryMarkup(def!, true)).toContain("data-stroke-idx");
      }

      const secondIntent = classifyDesktopPrompt("donne-toi un style", "fr");
      expect(secondIntent.kind).toBe("accessory");
      if (secondIntent.kind !== "accessory") return;
      const secondOutfit = applyTraitAccessoryAction(secondIntent.action);
      expect(JSON.stringify(secondOutfit)).not.toBe(JSON.stringify(firstOutfit));
      expect(events.length).toBe(2);
    } finally {
      off();
    }
  });
});
