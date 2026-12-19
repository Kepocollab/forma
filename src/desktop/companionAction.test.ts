import { describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { formaLibrary } from "@/openui/library";
import { isGitHubOrGitTopic, routeGitOutilPrompt } from "@/engine/gitOutilsIntent";
import { classifyDesktopPrompt, cleanBubbleReply, offlineFallbackDesktopIntent } from "./companionSpeech";
import { buildOpenUiPromptForAction, dispatchCompanionAiAction, parseCompanionAction } from "./companionAction";
import { buildOverlaySystemAddendum, isActiveOverlaySurface } from "./desktopOpenUiActions";
import { buildLocalFallback } from "./desktopOpenUiHelpers";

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

  it("parses long (>120 char) and truncated [DRAW:...] tags including .csv/.ics attachments and strips raw tags", () => {
    const longBrief =
      "Tableau comparatif pondéré détaillé CDI à 55k€ brut à Paris vs Freelance à 550€/jour en full remote avec critères net mensuel, sécurité, liberté, télétravail et progression";
    expect(longBrief.length).toBeGreaterThan(120);
    const parsedLong = parseCompanionAction(
      `[DRAW:${longBrief}]`,
      "CDI à 55k€ brut à Paris vs Freelance à 550€/jour en full remote",
    );
    expect(parsedLong).toEqual({
      action: { kind: "draw", prompt: longBrief },
      cannot: false,
      text: "",
    });

    const truncated = parseCompanionAction(
      `[DRAW:${longBrief}`,
      "CDI à 55k€ brut à Paris vs Freelance à 550€/jour en full remote",
    );
    expect(truncated.action).toEqual({ kind: "draw", prompt: longBrief });

    const csvLong =
      "[DRAW:Importe les lignes du fichier depenses.csv dans une ventilation budgétaire interactive avec chaque catégorie, montant exact et part du total mensuel]";
    expect(csvLong.length).toBeGreaterThan(120);
    expect(parseCompanionAction(csvLong, "Importe ce fichier csv", true).action?.kind).toBe("draw");

    const icsProseRescue = parseCompanionAction(
      "Voici les événements de ton fichier calendrier.ics prêts à organiser.",
      "Importe ce fichier ics",
      true,
    );
    expect(icsProseRescue.action).toEqual({ kind: "draw", prompt: "Importe ce fichier ics" });

    const explicitCannotWithFile = parseCompanionAction(
      "[CANNOT] Ce fichier binaire est illisible.",
      "Ouvre ce fichier",
      true,
    );
    expect(explicitCannotWithFile).toEqual({ action: null, cannot: true, text: "Ce fichier binaire est illisible." });

    expect(cleanBubbleReply(`[DRAW:${longBrief}]`)).toBe("");
    expect(cleanBubbleReply(`[DRAW:${longBrief}`)).toBe("");
    expect(cleanBubbleReply("[OPEN:clarify] Choisis un outil.")).toBe("Choisis un outil.");
    expect(cleanBubbleReply("[STYLE:preset:chef] Prêt !")).toBe("Prêt !");
    expect(cleanBubbleReply("[CANNOT] Impossible.")).toBe("Impossible.");
  });

  it("routes ambiguous multi-domain prompts like 'Organise ma semaine' to OutilClarify and A vs B to WeightedMatrix", () => {
    const clarify = parseCompanionAction("[OPEN:clarify]", "Organise ma semaine");
    expect(clarify).toEqual({ action: { kind: "clarify" }, cannot: false, text: "" });
    expect(buildOpenUiPromptForAction({ kind: "clarify" }, "Organise ma semaine")).toEqual({
      prompt: "Organise ma semaine",
      mode: "clarify",
    });

    expect(offlineFallbackDesktopIntent("Organise ma semaine", "fr")).toEqual({ kind: "clarify" });
    expect(offlineFallbackDesktopIntent("Organize my week", "en")).toEqual({ kind: "clarify" });

    const clarifyProgram = buildLocalFallback("Organise ma semaine", undefined, "clarify", "fr", [], "");
    expect(clarifyProgram).toContain("OutilClarify(");
    expect(clarifyProgram).not.toContain("WeeklyMenu(");
    expect(isActiveOverlaySurface(clarifyProgram)).toBe(false);

    const clarifyAddendum = buildOverlaySystemAddendum(undefined, "clarify", false, "fr");
    expect(clarifyAddendum).toContain("OutilClarify");
    const pickedAddendum = buildOverlaySystemAddendum(undefined, false, false, "fr", true);
    expect(pickedAddendum).toContain("NEVER emit OutilClarify again");

    const vsPrompt = "CDI à 55k€ brut à Paris vs Freelance à 550€/jour en full remote";
    expect(offlineFallbackDesktopIntent(vsPrompt, "fr")).toEqual({ kind: "draw" });
    const vsProgram = buildLocalFallback(vsPrompt, undefined, "rich", "fr", [], "");
    expect(vsProgram).toContain("WeightedMatrix(");
  });

  it("routes [OPEN:multi] with MorningRoutine + CountdownBlock pre-filled and never injects off-topic GitHubPrGate", () => {
    const prompt = "J'ai un appel important demain à 9h, prépare ma routine du matin : douche 10 min, café 15 min, relecture notes 20 min, et un décompte jusqu'au 20 décembre 2026";
    expect(parseCompanionAction("[OPEN:multi]", prompt)).toEqual({ action: { kind: "multi" }, cannot: false, text: "" });
    expect(parseCompanionAction("[OPEN:routine] [OPEN:rebours]", prompt)).toEqual({ action: { kind: "multi" }, cannot: false, text: "" });
    expect(buildOpenUiPromptForAction({ kind: "multi" }, prompt, "fr")).toEqual({ prompt, mode: "multi" });

    const dispatched: Array<{ mode?: string; targetToolId?: string }> = [];
    dispatchCompanionAiAction({ kind: "multi" }, prompt, "", {
      onOpenExplorer: () => {},
      onOpenChromeSearch: () => {},
      onRunOpenUiPrompt: (_p, _ctx, mode, targetToolId) => { dispatched.push({ mode, targetToolId }); },
    }, "fr");
    expect(dispatched).toEqual([{ mode: "multi", targetToolId: undefined }]);

    const multiAddendum = buildOverlaySystemAddendum(undefined, "multi", false, "fr");
    expect(multiAddendum).toContain("CountdownBlock");
    expect(multiAddendum).toContain("MorningRoutine");
    expect(multiAddendum).toContain("NEVER emit a Git or GitHub tool");

    expect(isGitHubOrGitTopic(prompt)).toBe(false);
    expect(routeGitOutilPrompt(prompt, "en")).toBeNull();
    expect(routeGitOutilPrompt(prompt, "fr")).toBeNull();
    expect(offlineFallbackDesktopIntent(prompt, "en")).toEqual({ kind: "multi" });

    const parser = createParser(formaLibrary.toJSONSchema(), "Surface");
    for (const uiLang of ["fr", "en"] as const) {
      const code = buildLocalFallback(prompt, undefined, "multi", uiLang, [], "");
      expect(code).toContain('MorningRoutine("09:00", ["Douche:10","Café:15","Relecture notes:20"]');
      expect(code).toContain('CountdownBlock(["Échéance:2026-12-20"]');
      expect(code).not.toContain("GitHubPrGate");
      expect(code).not.toContain("Active pull request");
      expect(code).not.toContain('"08:15"');
      const parsed = parser.parse(code);
      expect(parsed.meta.errors).toEqual([]);
      expect(parsed.meta.unresolved).toEqual([]);
      expect(parsed.meta.orphaned).toEqual([]);
    }
  });
});
