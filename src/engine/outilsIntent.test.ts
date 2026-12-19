import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createParser } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { notebookLibrary } from "@/openui/notebookLibrary";
import { clearAllSavedToolStates, loadLastToolState, resetOutilBudgetForTests, saveLastToolState } from "@/openui/components/outils/cadre/outilBudgetStore";
import {
  ALL_OUTIL_IDS,
  OUTIL_META,
  buildMultiOutilProgram,
  buildOutilProgram,
  patchOpenOutilProgram,
  repairOrFallbackOpenUi,
  routeOutilPrompt,
  type OutilId,
} from "./outilsIntent";

const formaSchema = formaLibrary.toJSONSchema();
const nbSchema = notebookLibrary.toJSONSchema();

function expectValidOpenUi(code: string, expectedComponent?: string): void {
  for (const [label, schema] of [["forma", formaSchema], ["notebook", nbSchema]] as const) {
    const res = createParser(schema, "Surface").parse(code);
    expect(res.meta.errors, `${label}: ${JSON.stringify(res.meta.errors)}`).toEqual([]);
    expect(res.meta.unresolved, `${label} unresolved`).toEqual([]);
    expect(res.meta.orphaned, `${label} orphaned`).toEqual([]);
    expect(res.root?.typeName).toBe("Surface");
  }
  if (expectedComponent) expect(code).toContain(`${expectedComponent}(`);
}

describe("20 Outils OpenUI schema & prompt coverage", () => {
  it("generates 0-error OpenUI Lang 1.0 programs in FR and EN for all 20 tools", () => {
    expect(ALL_OUTIL_IDS).toHaveLength(20);
    for (const id of ALL_OUTIL_IDS) {
      for (const lang of ["fr", "en"] as const) {
        const code = buildOutilProgram(id, lang);
        expectValidOpenUi(code, OUTIL_META[id].component);
        const html = renderToStaticMarkup(createElement(Renderer, { response: code, library: formaLibrary, isStreaming: false }));
        expect(html).toContain('data-openui-source="root"');
      }
    }
  });

  it("routes direct FR prompts for every one of the 20 tools", () => {
    const cases: ReadonlyArray<readonly [string, OutilId]> = [
      ["Mets un minuteur de 12 min pour les pâtes", "minuteur"],
      ["Ma routine du matin avec départ à 08:15", "routine"],
      ["Quand partir pour mon rdv dentiste à 14:30 en bus", "partir"],
      ["Mes cycles de sommeil pour me lever à 07:00", "sommeil"],
      ["Compte à rebours vacances 2026-12-26", "rebours"],
      ["Ouvre mes enveloppes budget de la semaine", "enveloppes"],
      ["Partager l'addition du restaurant avec 10%", "addition"],
      ["Gérer mes abonnements mensuels", "abonnements"],
      ["Une tirelire de 600 € pour un vélo", "tirelire"],
      ["Comparer prix au kilo entre deux paquets", "kilo"],
      ["Liste de courses avec pommes et lait", "courses"],
      ["Menu de la semaine", "menu"],
      ["Fiche recette crêpes pour 6 personnes", "recette"],
      ["Roue des corvées de la maison", "corvees"],
      ["Suivre mes prêts et emprunts", "prets"],
      ["Mon pilulier matin et soir", "pilulier"],
      ["Suivi d'hydratation 2 L par jour", "eau"],
      ["Grille d'habitudes quotidiennes", "habitudes"],
      ["Calendrier d'arrosage de mes plantes", "arrosage"],
      ["Quoi faire avec ce qui reste au frigo", "frigo"],
    ];
    expect(cases).toHaveLength(20);
    for (const [prompt, expected] of cases) {
      const r = routeOutilPrompt(prompt, { lang: "fr" });
      expect(r.kind, prompt).toBe("tool");
      if (r.kind !== "tool") continue;
      expect(r.toolIds).toEqual([expected]);
      expect(r.reply).not.toContain("\n");
      expectValidOpenUi(r.code, OUTIL_META[expected].component);
    }
  });

  it("handles typos, slang, and English prompts reliably", () => {
    const samples: ReadonlyArray<readonly [string, OutilId, "fr" | "en"]> = [
      ["minutuer oeufs 9 min", "minuteur", "fr"],
      ["split l'addition vite fait", "addition", "fr"],
      ["c'est quand les vacs 2026-12-26", "rebours", "fr"],
      ["combien d'eau je dois boire", "eau", "fr"],
      ["quoi cuisiner frigo", "frigo", "fr"],
      ["set a 12 min pasta timer", "minuteur", "en"],
      ["Kitchen timer for pasta 10 minutes", "minuteur", "en"],
      ["weekly meal plan", "menu", "en"],
      ["plant watering schedule", "arrosage", "en"],
    ];
    for (const [prompt, expected, lang] of samples) {
      const r = routeOutilPrompt(prompt);
      expect(r.kind).toBe("tool");
      if (r.kind !== "tool") continue;
      expect(r.toolIds).toEqual([expected]);
      expect(r.code).toContain(JSON.stringify(lang));
      if (prompt === "Kitchen timer for pasta 10 minutes") {
        expect(r.code).toContain('KitchenTimer("Pasta", 10, $stMinuteur, "en")');
        expectValidOpenUi(r.code, "KitchenTimer");
      }
    }
  });
});

describe("18 contract edge cases: multi-tool, mergeStatements patch, clarify, plugin, scope, repair", () => {
  it("Case #2: patches an already-open tool via mergeStatements without duplicating it", () => {
    const initial = buildOutilProgram("minuteur", "fr", { title: "Pâtes", minutes: 10 });
    const r = routeOutilPrompt("Mets 15 minutes", { openToolIds: ["minuteur"], currentCode: initial });
    expect(r.kind).toBe("tool");
    if (r.kind !== "tool") return;
    expect(r.mode).toBe("patch");
    expectValidOpenUi(r.code, "KitchenTimer");
    expect(r.code.match(/KitchenTimer\(/g)).toHaveLength(1);
    expect(r.code).toContain("15");

    const listInit = buildOutilProgram("courses", "fr", { items: ["Lait"] });
    const listPatched = patchOpenOutilProgram(listInit, "courses", "Ajoute des avocats et du pain", "fr");
    expectValidOpenUi(listPatched, "ShoppingList");
    expect(listPatched.match(/ShoppingList\(/g)).toHaveLength(1);
    expect(listPatched).toContain("Lait");
  });

  it("Case #3 & #5: supports reopen mode and leaves missing data editable without inventing", () => {
    const reopen = routeOutilPrompt("Rouvre le minuteur", { openToolIds: [] });
    expect(reopen.kind).toBe("tool");
    if (reopen.kind === "tool") expect(reopen.mode).toBe("reopen");

    const missing = routeOutilPrompt("Fais une addition", { lang: "fr" });
    expect(missing.kind).toBe("tool");
    if (missing.kind === "tool") {
      expectValidOpenUi(missing.code, "BillSplit");
      expect(missing.code).toContain("[]");
    }
  });

  it("Case #6: preserves multi-tool order and caps at 5 tools", () => {
    const r1 = routeOutilPrompt("Menu de la semaine et liste de courses");
    expect(r1.kind).toBe("tool");
    if (r1.kind === "tool") {
      expect(r1.toolIds).toEqual(["menu", "courses"]);
      expectValidOpenUi(r1.code);
    }
    const r2 = routeOutilPrompt("Fiche recette crêpes et minuteur 10 min");
    expect(r2.kind).toBe("tool");
    if (r2.kind === "tool") expect(r2.toolIds).toEqual(["recette", "minuteur"]);

    const capped = buildMultiOutilProgram(["minuteur", "courses", "eau", "arrosage", "frigo", "habitudes"], "fr");
    expectValidOpenUi(capped);
    expect(capped).not.toContain("HabitGrid(");
  });

  it("Case #4: emits clickable OutilClarify on ambiguous prompts", () => {
    for (const p of ["Aide-moi pour ce soir", "Organise ma journée", "Gère mon budget"]) {
      const r = routeOutilPrompt(p);
      expect(r.kind, p).toBe("clarify");
      if (r.kind !== "clarify") continue;
      expect(r.choices.length).toBeGreaterThanOrEqual(3);
      expectValidOpenUi(r.code, "OutilClarify");
      const html = renderToStaticMarkup(createElement(Renderer, { response: r.code, library: formaLibrary, isStreaming: false }));
      expect(html).toContain(r.choices[0]!);
    }
  });

  it("Case #16: emits OutilPluginPrompt when required plugin is missing, bypasses when connected", () => {
    const disconnected = routeOutilPrompt("Regarde mes mails Gmail", { connectedPlugins: [] });
    expect(disconnected.kind).toBe("plugin");
    if (disconnected.kind === "plugin") {
      expect(disconnected.plugin).toBe("Gmail");
      expectValidOpenUi(disconnected.code, "OutilPluginPrompt");
      const html = renderToStaticMarkup(createElement(Renderer, { response: disconnected.code, library: formaLibrary, isStreaming: false }));
      expect(html).toContain("Connecter Gmail");
    }
    const connected = routeOutilPrompt("Regarde mes mails Gmail", { connectedPlugins: ["gmail"] });
    expect(connected.kind).not.toBe("plugin");
  });

  it("Case #7: returns 1-line refusal without drawing on out-of-scope prompts", () => {
    for (const p of ["Quelle est la capitale du Pérou ?", "Écris un poème sur l'automne", "Fais un virement de 200 €"]) {
      const r = routeOutilPrompt(p);
      expect(r.kind, p).toBe("out_of_scope");
      if (r.kind === "out_of_scope") expect(r.reply).not.toContain("\n");
    }
    expect(routeOutilPrompt("Ouvre un carnet quadrillé").kind).toBe("none");
  });

  it("Case #8, #9, #12, #17: extracts fileContext cleanly and repairs or falls back safely", () => {
    const csvRoute = routeOutilPrompt("Analyse mes abonnements", {
      fileContext: "Salle de sport;1;29,90\nStreaming;4;13,49",
    });
    expect(csvRoute.kind).toBe("tool");
    if (csvRoute.kind === "tool") expect(csvRoute.code).toContain("Salle de sport:1:29.90");

    const fileErr = routeOutilPrompt("Ouvre ce fichier", { fileError: "corrupted" });
    expect(fileErr.kind).toBe("tool");
    if (fileErr.kind === "tool") expectValidOpenUi(fileErr.code, "OutilFallback");

    const repaired = repairOrFallbackOpenUi('```openui\nroot = Surface([t1, bad])\nt1 = KitchenTimer("Thé", 4, $st, "fr")\nbad = AlienWidget("x")\n```', "fr");
    expect(repaired.repaired).toBe(true);
    expectValidOpenUi(repaired.code, "KitchenTimer");

    const fallbackOnly = repairOrFallbackOpenUi('root = Surface([x])\nx = AlienWidget("x")', "fr");
    expect(fallbackOnly.usedFallback).toBe(true);
    expectValidOpenUi(fallbackOnly.code, "OutilFallback");

    const invalidSyntax = repairOrFallbackOpenUi("root = Surface([bad])\nbad = <<<invalid>>>", "fr");
    expect(invalidSyntax.usedFallback).toBe(true);
    expectValidOpenUi(invalidSyntax.code, "OutilFallback");
  });

  it("Error #16: routes all 12 Phase 4 slang, typo, and PDF prompts accurately without breaking T08-03", () => {
    const cases: ReadonlyArray<readonly [string, readonly OutilId[]]> = [
      ["rutine du matin pr 07h30", ["routine"]],
      ["Trajet rendez-vous médecin à 16:00 en voiture", ["partir"]],
      ["depart gare 18h20 velo", ["partir"]],
      ["je doi partir a kel heur pour le train 17h45", ["partir"]],
      ["cpte a rebours noel 2026-12-25", ["rebours"]],
      ["economizer pr mes vacs 800 €", ["tirelire"]],
      ["pri o kilo 2 paquets", ["kilo"]],
      ["Compare les prix du PDF", ["kilo"]],
      ["adapter pour 6 pers", ["recette"]],
      ["corve menage colloc", ["corvees"]],
      ["pillulier pr mes medocs", ["pilulier"]],
      ["recete crepes facile", ["recette"]],
      ["Quels abonnements résilier pour économiser", ["abonnements"]],
    ];
    for (const [prompt, expected] of cases) {
      const r = routeOutilPrompt(prompt);
      expect(r.kind, prompt).toBe("tool");
      if (r.kind !== "tool") continue;
      expect(r.toolIds, prompt).toEqual(expected);
      expectValidOpenUi(r.code, OUTIL_META[expected[0]!].component);
    }
  });

  it("Error #12: clearAllSavedToolStates purges saved tool states cleanly", () => {
    resetOutilBudgetForTests();
    saveLastToolState("tirelire", { saved: 25 });
    saveLastToolState("minuteur", { activeId: "t-1" });
    expect(loadLastToolState("tirelire")).toEqual({ saved: 25 });
    clearAllSavedToolStates();
    expect(loadLastToolState("tirelire")).toBeNull();
    expect(loadLastToolState("minuteur")).toBeNull();
  });
});

describe("offline-only regex routing (mode: 'live' bypass)", () => {
  it("returns { kind: 'none' } in live mode for tools, ambiguous, out-of-scope, plugin, and follow-up prompts", () => {
    const openBill = buildOutilProgram("addition", "fr");
    const openTimer = buildOutilProgram("minuteur", "fr", { title: "Pâtes", minutes: 10 });
    const liveCases: ReadonlyArray<readonly [string, Parameters<typeof routeOutilPrompt>[1]]> = [
      ["Mets un minuteur de 12 min pour les pâtes", { mode: "live", lang: "fr" }],
      ["Kitchen timer for pasta 10 minutes", { mode: "live", lang: "en" }],
      ["Aide-moi pour ce soir", { mode: "live", lang: "fr" }],
      ["Organise ma journée", { mode: "live", lang: "fr" }],
      ["Quelle est la capitale du Pérou ?", { mode: "live", lang: "fr" }],
      ["Write a poem about autumn", { mode: "live", lang: "en" }],
      ["Regarde mes mails Gmail", { mode: "live", lang: "fr", connectedPlugins: [] }],
      ["Ouvre mon Google Calendar", { mode: "live", lang: "fr", connectedPlugins: [] }],
      ["Ajoute aussi mon boss et décale à 22h30", { mode: "live", lang: "fr", openToolIds: ["addition"], currentCode: openBill }],
      ["Mets 15 minutes", { mode: "live", lang: "fr", openToolIds: ["minuteur"], currentCode: openTimer }],
    ];
    for (const [prompt, opts] of liveCases) {
      expect(routeOutilPrompt(prompt, opts), prompt).toEqual({ kind: "none" });
    }
  });

  it("still returns OutilFallback for local fileError in live mode and routes normally in explicit offline mode", () => {
    for (const fileError of ["empty", "too_large", "corrupted", "unreadable"] as const) {
      const r = routeOutilPrompt("Analyse ce fichier", { mode: "live", lang: "fr", fileError });
      expect(r.kind, fileError).toBe("tool");
      if (r.kind === "tool") expectValidOpenUi(r.code, "OutilFallback");
    }
    const off = routeOutilPrompt("Mets un minuteur de 12 min", { mode: "offline", lang: "fr" });
    expect(off.kind).toBe("tool");
    if (off.kind === "tool") expect(off.toolIds).toEqual(["minuteur"]);
  });
});
