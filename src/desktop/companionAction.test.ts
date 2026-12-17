import { describe, expect, it } from "vitest";
import { classifyDesktopPrompt, offlineFallbackDesktopIntent } from "./companionSpeech";
import { buildOpenUiPromptForAction, parseCompanionAction } from "./companionAction";

describe("Broad writing requests & real-AI [OPEN:...] action dispatch", () => {
  it("delegates broad FR/EN writing requests to AI-first router and falls back to notebook offline", () => {
    const prompts = [
      "j'ai besoin d'un endroit pour écrire",
      "j'ai besoin de quelque chose pour écrire",
      "j'ai besoin d'écrire quelque part",
      "j'ai besoin d'un truc pour noter",
      "de quoi écrire stp",
      "I need somewhere to write",
      "something to write on",
    ];
    for (const p of prompts) {
      expect(classifyDesktopPrompt(p, "fr").kind, p).toBe("chat");
      expect(offlineFallbackDesktopIntent(p, "fr")?.kind, p).toBe("notebook");
    }
  });

  it("parses explicit [OPEN:...], [DRAW:...], [STYLE:...], and [STYLE_SVG:...] tags from real LLM replies", () => {
    expect(parseCompanionAction("[OPEN:notebook] Je te prépare un carnet !", "un espace"))
      .toEqual({ action: { kind: "notebook" }, cannot: false, text: "Je te prépare un carnet !" });
    expect(parseCompanionAction("[OPEN:minuteur] C'est parti.", "compte 5 min"))
      .toEqual({ action: { kind: "tool", toolId: "minuteur" }, cannot: false, text: "C'est parti." });
    expect(parseCompanionAction("[OPEN:files] J'ouvre tes dossiers.", "mes docs"))
      .toEqual({ action: { kind: "files" }, cannot: false, text: "J'ouvre tes dossiers." });
    expect(parseCompanionAction("[OPEN:web:météo Paris] Je regarde ça.", "météo"))
      .toEqual({ action: { kind: "web", query: "météo Paris" }, cannot: false, text: "Je regarde ça." });
    expect(parseCompanionAction("[DRAW:Tableau comparatif des offres]", "compare mes offres"))
      .toEqual({ action: { kind: "draw", prompt: "Tableau comparatif des offres" }, cannot: false, text: "" });
    expect(parseCompanionAction("[STYLE:preset:tiara-princess,wand-magic]", "mets-toi en princesse").action)
      .toEqual({ kind: "style", action: { kind: "equip", items: ["tiara-princess", "wand-magic"], selfChosen: false, clearOthers: true } });
    expect(buildOpenUiPromptForAction({ kind: "tool", toolId: "minuteur" }, "cuisson 5 min"))
      .toEqual({ prompt: "cuisson 5 min", mode: "auto", targetToolId: "minuteur" });
  });

  it("rescues broken draw/roleplay replies into real visual actions, and speaks only on [CANNOT]", () => {
    const rescued = parseCompanionAction("Je te dessine tout de suite un truc !", "j'ai besoin d'écrire quelque part");
    expect(rescued.action).toEqual({ kind: "notebook" });

    const rescuedPrincess = parseCompanionAction("Je suis ta princesse !", "mets-toi en princesse");
    expect(rescuedPrincess.action?.kind).toBe("style");

    const cannotRes = parseCompanionAction("[CANNOT] Je ne peux pas envoyer de virement.", "fais un virement");
    expect(cannotRes).toEqual({ action: null, cannot: true, text: "Je ne peux pas envoyer de virement." });
  });
});
