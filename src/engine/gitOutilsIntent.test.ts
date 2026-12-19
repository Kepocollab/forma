import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createParser } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { notebookLibrary } from "@/openui/notebookLibrary";
import { classifyDesktopPrompt, offlineFallbackDesktopIntent } from "@/desktop/companionSpeech";
import {
  ALL_GIT_OUTIL_IDS,
  GIT_OUTIL_META,
  buildGitOutilProgram,
  buildMultiGitOutilProgram,
  isGitHubOrGitTopic,
  routeGitOutilPrompt,
  type GitOutilId,
} from "./gitOutilsIntent";

const formaSchema = formaLibrary.toJSONSchema();
const nbSchema = notebookLibrary.toJSONSchema();

function expectValidGitOpenUi(code: string, expectedComponent?: string): void {
  for (const [label, schema] of [["forma", formaSchema], ["notebook", nbSchema]] as const) {
    const res = createParser(schema, "Surface").parse(code);
    expect(res.meta.errors, `${label}: ${JSON.stringify(res.meta.errors)}`).toEqual([]);
    expect(res.meta.unresolved, `${label} unresolved`).toEqual([]);
    expect(res.meta.orphaned, `${label} orphaned`).toEqual([]);
    expect(res.root?.typeName).toBe("Surface");
  }
  if (expectedComponent) expect(code).toContain(`${expectedComponent}(`);
}

describe("10 Git & GitHub OpenUI instruments — parser & SSR", () => {
  it("generates 0-error OpenUI Lang 1.0 programs in FR & EN for all 10 tools", () => {
    expect(ALL_GIT_OUTIL_IDS).toHaveLength(10);
    for (const id of ALL_GIT_OUTIL_IDS) {
      for (const lang of ["fr", "en"] as const) {
        const code = buildGitOutilProgram(id, lang);
        expectValidGitOpenUi(code, GIT_OUTIL_META[id].component);
        const html = renderToStaticMarkup(createElement(Renderer, { response: code, library: formaLibrary, isStreaming: false }));
        expect(html).toContain('data-openui-source="root"');
      }
    }
  });

  it("composes multi-tool surfaces cleanly (e.g. GitHub overview)", () => {
    const code = buildMultiGitOutilProgram(["gh-depot", "gh-pr"], "fr");
    expectValidGitOpenUi(code, "GitHubRepoShelf");
    expect(code).toContain("GitHubPrGate(");
  });
});

describe("Ambiguous & explicit Git/GitHub prompts (never routed to Chrome web search)", () => {
  const cases: ReadonlyArray<readonly [string, GitOutilId]> = [
    ["Qu'est-ce qui se passe sur GitHub ?", "gh-depot"],
    ["J'ai cassé un truc dans mon code, comment revenir en arrière ?", "git-temps"],
    ["Je veux sauvegarder mes changements en local", "git-commit"],
    ["Je veux tester une idée sans casser le site officiel", "git-branches"],
    ["Mes modifs sont pas sur GitHub", "git-pont"],
    ["Deux personnes ont modifié la même ligne", "git-conflit"],
    ["Est-ce que ma PR est prête ?", "gh-pr"],
    ["Montre-moi ce qui a changé dans le code", "gh-diff"],
    ["Quels bugs il reste à corriger ?", "gh-issues"],
    ["Pourquoi c'est rouge sur GitHub ?", "gh-ci"],
  ];

  it.each(cases)("routes %s -> %s and never opens web search", (prompt, expected) => {
    expect(isGitHubOrGitTopic(prompt)).toBe(true);
    const desktop = classifyDesktopPrompt(prompt, "fr");
    expect(desktop.kind).not.toBe("web");
    const hit = routeGitOutilPrompt(prompt, "fr");
    expect(hit).not.toBeNull();
    expect(hit!.toolIds[0]).toBe(expected);
    expectValidGitOpenUi(hit!.code, GIT_OUTIL_META[expected].component);
  });

  it("delegates all 10 explicit tool titles to AI-first router (never web) and rescues offline", () => {
    const explicit = [
      "Ouvre la boîte à commit", "Ouvre la machine à temps git", "Ouvre le plan d'aiguillage",
      "Ouvre le pont local github", "Ouvre l'arbitre de conflit", "Ouvre le guichet de PR",
      "Ouvre la loupe avant après", "Ouvre le porte-fiches issues", "Ouvre le banc d'essai CI",
      "Ouvre la fiche de dépôt",
    ];
    for (const p of explicit) {
      expect(isGitHubOrGitTopic(p), p).toBe(true);
      expect(classifyDesktopPrompt(p, "fr").kind, p).toBe("chat");
      expect(offlineFallbackDesktopIntent(p, "fr")?.kind, p).toBe("tool");
    }
  });

  it("never triggers Git/GitHub tools on everyday non-code words like 'relecture notes' or 'product review'", () => {
    const nonGitPrompts = [
      "Prépare ma routine du matin : douche 10 min, café 15 min, relecture notes 20 min",
      "Relecture de mon CV avant l'entretien",
      "Product review of Sony headphones",
      "J'ai un conflit d'horaire demain",
      "Do 20 push ups every morning",
    ];
    for (const p of nonGitPrompts) {
      expect(isGitHubOrGitTopic(p), p).toBe(false);
      expect(routeGitOutilPrompt(p, "fr"), p).toBeNull();
      expect(routeGitOutilPrompt(p, "en"), p).toBeNull();
    }
    expect(routeGitOutilPrompt("Relecture de ma PR", "fr")?.toolIds).toEqual(["gh-pr"]);
    expect(routeGitOutilPrompt("Code review on this pull request", "en")?.toolIds).toEqual(["gh-pr"]);
  });
});
