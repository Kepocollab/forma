import { describe, expect, it, beforeEach } from "vitest";
import { classifyDesktopPrompt } from "@/desktop/companionSpeech";
import { runDesktopAccessoryAction } from "@/desktop/companionAccessory";
import { classifyAccessoryIntent } from "./accessoryIntent";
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

  it("never triggers costumes on FR/EN business, comparison, shortDirect, or common-noun 'porte' traps", () => {
    const bare = { eyes: null, head: null, hand: null };
    const frTraps = [
      "fais un comparatif entre ChatGPT et le chat Mistral",
      "fais un plan pour un dev senior",
      "fais le point sur mon espace client",
      "fais un brief pour un designer freelance",
      "fais un suivi pour mon docteur",
      "chat IA",
      "espace client",
      "une porte",
      "porte ouverte",
      "la porte d'entrée",
      "roi marketing",
      "mon prof de maths",
      "architecte logiciel",
    ];
    const enTraps = [
      "dev tools",
      "5 star hotel",
      "make a plan for a senior dev",
      "compare ChatGPT and Mistral chat",
      "client space overview",
      "brief for a freelance designer",
      "follow-up for my doctor",
      "ceo dashboard",
      "french press coffee",
      "cool startup ideas",
      "coach schedule",
      "will it be sunny tomorrow",
      "what should I wear for a wedding",
    ];
    for (const p of frTraps) {
      expect(classifyAccessoryIntent(p, bare), `FR trap "${p}"`).toBeNull();
      expect(classifyDesktopPrompt(p, "fr").kind, `FR desktop "${p}"`).toBe("chat");
    }
    for (const p of enTraps) {
      expect(classifyAccessoryIntent(p, bare), `EN trap "${p}"`).toBeNull();
      expect(classifyDesktopPrompt(p, "en").kind, `EN desktop "${p}"`).toBe("chat");
    }
  });

  it("never hijacks FR/EN product, review, price, or trend queries mentioning accessory nouns", () => {
    const frQueries = [
      "meilleur casque bluetooth 2026",
      "prix café arabica 1kg",
      "avis lunettes Ray-Ban",
      "tendances tiktok bonnet",
      "meilleur micro 2026",
      "casque sony wh-1000xm5",
      "matrice budget lunettes",
      "top 5 chapeau été",
    ];
    const enQueries = [
      "best headphones 2026",
      "Best bluetooth headphones 2026",
      "arabica coffee price 1kg",
      "Ray-Ban glasses review",
      "tiktok beanie trends",
      "best microphone 2026",
      "compare headphones vs earbuds",
      "top 10 hats matrix",
    ];
    for (const p of frQueries) {
      expect(classifyDesktopPrompt(p, "fr").kind, `FR query "${p}"`).toBe("chat");
    }
    for (const p of enQueries) {
      expect(classifyDesktopPrompt(p, "en").kind, `EN query "${p}"`).toBe("chat");
    }
  });

  it("preserves explicit FR/EN costumes, equipment requests, custom styles, and removals", () => {
    const equipCases: ReadonlyArray<readonly [string, "fr" | "en", string]> = [
      ["déguise-toi en astronaute", "fr", "helmet-astro"],
      ["mets des oreilles de chat", "fr", "ears-cat"],
      ["mets un casque", "fr", "hardhat-build"],
      ["dress as a pirate", "en", "hat-pirate"],
      ["be a wizard", "en", "hat-wizard"],
      ["put on sunglasses", "en", "sunglasses-day"],
      ["put on a top hat", "en", "hat-fedora"],
    ];
    for (const [prompt, lang, expectedItem] of equipCases) {
      const intent = classifyDesktopPrompt(prompt, lang);
      expect(intent.kind, prompt).toBe("accessory");
      if (intent.kind === "accessory" && intent.action.kind === "equip") {
        expect(intent.action.items, prompt).toContain(expectedItem);
      } else {
        throw new Error(`Expected equip action for "${prompt}"`);
      }
    }
    expect(classifyDesktopPrompt("enlève tes lunettes", "fr")).toEqual({
      kind: "accessory",
      action: { kind: "remove", categories: ["eyes"] },
    });
    expect(classifyDesktopPrompt("take off your glasses", "en")).toEqual({
      kind: "accessory",
      action: { kind: "remove", categories: ["eyes"] },
    });
    expect(classifyDesktopPrompt("porte un sombrero", "fr")).toEqual({
      kind: "accessory",
      action: { kind: "custom_style", subject: "sombrero" },
    });
  });
});
