import { describe, expect, it } from "vitest";
import { createParser } from "@openuidev/lang-core";
import { formaLibrary } from "@/openui/library";
import { buildLogProgram, readLogRequest } from "./logsIntent";
import { routeHomePrompt } from "./homeRouter";

const ALL = ["git", "github", "forma"];

describe("readLogRequest — direct asks", () => {
  it.each([
    ["Trace-moi les logs de git", ["git"], "all"],
    ["montre moi les logs", ALL, "all"],
    ["git log", ["git"], "all"],
    ["les logs de la CI", ["github"], "all"],
    ["show me the logs", ALL, "all"],
    ["logs forma", ["forma"], "all"],
    ["les logs d'erreur", ALL, "err"],
  ])("%s", (prompt, sources, level) => {
    expect(readLogRequest(prompt)).toEqual({ sources, level });
  });
});

describe("readLogRequest — vague or very human asks", () => {
  it.each([
    ["qu'est-ce qui s'est passé ?", ALL, "all"],
    ["Bon, qu’est-ce qui s’est passé cette nuit ?", ALL, "all"],
    ["quoi de neuf sur le repo", ALL, "all"],
    ["j'ai poussé quoi hier ?", ["git"], "all"],
    ["c'était quoi mes derniers commits déjà", ["git"], "all"],
    ["mes dernières modifs", ["git"], "all"],
    ["ça a planté ou quoi ??", ALL, "err"],
    ["pourquoi la CI est rouge", ["github"], "err"],
    ["why did the build fail", ALL, "err"],
    ["what did I push yesterday", ["git"], "all"],
    ["l'historique de mon code stp", ALL, "all"],
    ["y a des erreurs dans l'app ?", ["forma"], "err"],
    ["what's going on with github", ["github"], "all"],
  ])("%s", (prompt, sources, level) => {
    expect(readLogRequest(prompt)).toEqual({ sources, level });
  });
});

describe("readLogRequest — not a log request", () => {
  it.each([
    "je n'arrive pas à me log in",
    "aide-moi à me loguer sur Netflix",
    "l'historique de mes dépenses",
    "j'ai fait des erreurs dans mon budget ce mois-ci",
    "mon journal intime de la semaine",
    "ma plante a des feuilles qui tombent",
    "trace un plan de lancement",
    "liste de courses pour ce soir",
    "le logement à Lyon ou Bordeaux",
    "un blog de cuisine",
    "qu'est-ce qui s'est passé avec Paul hier soir",
  ])("%s", (prompt) => {
    expect(readLogRequest(prompt)).toBeNull();
  });
});

describe("buildLogProgram", () => {
  it("parses with zero errors through the real OpenUI parser", () => {
    const req = readLogRequest("ça a planté ?");
    expect(req).not.toBeNull();
    const code = buildLogProgram(req!, "fr");
    const result = createParser(formaLibrary.toJSONSchema(), formaLibrary.root).parse(code);
    expect(result.meta).toMatchObject({ errors: [], unresolved: [], orphaned: [], incomplete: false });
    expect(code).toContain('LogStream("Logs", ["git", "github", "forma"], "err", "fr")');
  });
});

describe("Home routing", () => {
  it("opens a log surface before any other route", () => {
    const route = routeHomePrompt({ prompt: "trace moi les logs de git", workspaces: [], lang: "fr" });
    expect(route?.kind).toBe("logs");
    expect(route?.code).toContain('LogStream("Logs Git", ["git"], "all", "fr")');
  });
  it("leaves life requests to their tools", () => {
    expect(routeHomePrompt({ prompt: "minuteur 10 min", workspaces: [], lang: "fr" })?.kind).toBe("outil");
  });
});
