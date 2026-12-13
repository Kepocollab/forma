import { describe, expect, it, vi } from "vitest";
import { validateOpenUiProgram, guardDestructivePatch } from "@/engine/liveRepair";
import { validateGestures, requestedGestures } from "@/engine/gestureIntent";
import { asksForVerticalDays } from "@/engine/verticalIntent";
import { resolveLocalScenario, supportsLocalPrompt } from "@/engine/scenarios";
import { streamOpenUiProgram } from "@/engine/streamClient";
import { buildMarkdownExport } from "@/engine/exportSurface";
import { streamLiveOpenUi } from "@/engine/liveClient";
import { commitPinnedDay, homeDayEdit } from "@/hooks/sessionHomeDay";
import { instrumentRequest } from "./instruments";

const request = "Espace « Atelier des estampes » avec trois vues. Plan 8 × 6 m, entrée sud, deux cimaises, une zone de projection et une table ; six œuvres fictives déplaçables à la souris ou au clavier, collision et compteur. Budget de 900 € : Tirages 280 €, Cadres 180 €, Éclairage 140 €, Signalétique 70 €, Transport 90 € ; passe ces dépenses de Prévu à Payé sans changer le reste, modifie les montants. Il reste 7 jours, je veux faire glisser verticalement pour les réduire ; réception J−4, montage J−2, exposition J0 ; à 3 jours signaler la réception en retard si elle n’est pas finie.";

describe("several gestures, one revisitable OpenUI surface", () => {
  it("weighs a gesture after the first 900 characters, without manufacturing a different duration", () => {
    expect(asksForVerticalDays("Autre contexte. ".repeat(85) + "7 jours : fais glisser ma jauge verticalement.")).toBe(true);
    expect(asksForVerticalDays("Let me move 4 prints up and down in a gallery. The opening is in 7 days.")).toBe(false);
  });

  it("keeps the area first, original sums, typed day binding and relative milestones", () => {
    const { code, title } = resolveLocalScenario({ prompt: request });
    expect(title).toBe("Atelier des estampes");
    expect(code).toContain("root = Surface([spatial, budget, measure])");
    expect(code).toContain("door-south");
    expect(code.match(/kind: "object"/g)).toHaveLength(6);
    expect(code.match(/kind: "wall"/g)).toHaveLength(2);
    expect(code).toContain('w: null, h: null');
    expect(code).toContain('label: "Signalétique", amount: 70');
    expect(code).toContain('$envelopeMoves, "fr", 900)');
    expect(code).toContain('$days = 7');
    expect(code).toContain('label: "Réception", daysBefore: 4');
    expect(code).toContain('label: "Exposition", daysBefore: 0');
    expect(validateOpenUiProgram(code).errors).toEqual([]);
    expect(validateGestures(requestedGestures(request), code)).toEqual([]);
  });

  it.each([
    ["Arrange 4 crates in a 3.8 by 2.5 m workshop, north door. Each crate measures 60 x 40 cm.", "door-north"],
    ["Place 3 boîtes de 40 × 20 cm sur une étagère de 2 m × 50 cm.", "0.5"],
    ["Dans un atelier de 5 x 4 m, déplacer 3 établis sans chevauchement.", "SpatialBoard"],
    ["Drag a vertical graph to adjust 9 days; arrival D-3, performance D0.", "DayMeasure"],
    ["Budget £650: Materials £120.50, Labour £180. Move from Planned to Paid.", "EnvelopeBoard"],
    ["Budget de 1 200 € : Papier 70,50 €, Livraison 40 € ; déplacer du prévu au payé.", "1200"],
    ["Fais-moi un jeu de cartes de révision : énergie = energy ; moule = mould.", "ReviewDeck"],
    ["Add pins and annotate a photo.", "MarkupBoard"],
  ])("composes %s", (prompt, expected) => {
    expect(supportsLocalPrompt(prompt)).toBe(true);
    const { code } = resolveLocalScenario({ prompt });
    expect(code).toContain(expected);
    expect(validateOpenUiProgram(code).errors).toEqual([]);
  });

  it("does not mistake a small box for the shelf or guess furniture dimensions", () => {
    const prompt = "Place 3 boîtes de 40 × 20 cm sur une étagère de 2 m × 50 cm.";
    const { code } = resolveLocalScenario({ prompt });
    expect(code).toContain(", 2, 0.5, [");
    expect(code).toContain("w: 0.4, h: 0.2");
    expect(instrumentRequest("Place trois œuvres dans une salle, avec un plan à l’échelle.")).toHaveProperty("issue");
    expect(instrumentRequest("Budget de 100 € : films 15 €, papier $20 ; déplace de Prévu à Payé.")).toHaveProperty("issue");
    expect(instrumentRequest("Déplace mes chaises sur le plan de la salle de 4 x 6 m.")).toHaveProperty("issue");
    expect(instrumentRequest("Fais des cartes de révision de mon cours de géologie.")).toHaveProperty("issue");
  });

  it("leaves other domains and incomplete guesses alone", () => {
    for (const prompt of ["Compare cities", "Plan my week", "Budget du voyage 900 €", "Montre-moi Paris et Rome sur la carte",
      "Plan a 5-day holiday", "On est quatre. Deux tables de deux. Participants : Ana, Bob, Cal et Dan."]) {
      expect(instrumentRequest(prompt)).toBeNull();
    }
  });

  it("rejects orphaned, inert and incomplete lookalikes", () => {
    const { code } = resolveLocalScenario({ prompt: request });
    const needs = requestedGestures(request);
    expect(validateGestures(needs, code.replace("[spatial, budget, measure]", "[budget, measure]")).length).toBeGreaterThan(0);
    expect(validateGestures(needs, code.replace("$layout,", '"{}",')).length).toBeGreaterThan(0);
    expect(validateGestures(needs, code.replace("daysBefore: 4", "daysBefore: 1")).length).toBeGreaterThan(0);
    expect(validateGestures(needs, code.replace("amount: 280", "amount: 380")).length).toBeGreaterThan(0);
    expect(validateGestures(needs, code.replace("w: null", "w: 0.5")).length).toBeGreaterThan(0);
    expect(validateGestures(needs, 'root = Surface([annotations])\n$marks = ""\nannotations = MarkupBoard("Plan", $marks, "fr")').length).toBeGreaterThan(0);
  });

  it("lets a pin change only the bounded field of a reachable measure", () => {
    const { code } = resolveLocalScenario({ prompt: request });
    const ws = { id:"x", code, title:"T", state:{ $layout:"{}" }, patchCount:0, scenarioId:"custom", updatedAt:1 };
    expect(homeDayEdit(ws, "$days", 3)?.state).toEqual({ $layout:"{}", $days:3 });
    expect(homeDayEdit({ ...ws, status:"locked" }, "$days", 4)).toBeNull();
    expect(homeDayEdit(ws, "$days", 400)).toBeNull();
    expect(homeDayEdit(ws, "$layout", 4)).toBeNull();
    expect(homeDayEdit(ws, "$days", 4.2)).toBeNull();
  });

  it("does not detach a selected object when the AI rewrites its binding", () => {
    const { code } = resolveLocalScenario({ prompt: request });
    const patchCode = '$fresh = "{}"\n' + code.split("\n").find(s => s.startsWith("spatial = "))?.replace("$layout", "$fresh");
    expect(guardDestructivePatch({ currentCode: code, patchCode, instruction: "rename a frame" }).shouldRepair).toBe(true);
  });

  it("resolves the explicitly offline option without proxy or template substitution", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    try {
      const result = await streamOpenUiProgram({ prompt: request, signal: new AbortController().signal, onChunk: () => undefined });
      expect(result.code).toContain("SpatialBoard(");
      expect(fetch).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
  it("checks the supplied pairs, not just the number of cards", () => {
    const prompt = "Flashcards: Sun = Soleil; Moon = Lune.";
    const { code } = resolveLocalScenario({prompt});
    const needs = requestedGestures(prompt);
    expect(validateGestures(needs, code)).toEqual([]);
    expect(validateGestures(needs, code.replace("Soleil","Étoile")).length).toBeGreaterThan(0);
  });

  it("refuses ambiguous, negative or partial input rather than omitting a line", () => {
    for (const prompt of [
      "Budget 180 € : Papier 70 €, Colle à confirmer, Expédition 40 €.",
      "Budget £250: Wood £60, labour -£30.",
      "Budget £250: Wood £60, nails £2 glue £5.",
      "Drag a vertical bar to adjust 3.5 days.",
      "Drag a vertical bar to adjust -4 days.",
      "Place trois boîtes de 40 x 20 cm sur une étagère.",
    ]) expect(instrumentRequest(prompt),prompt).toHaveProperty("issue");
    const { code } = resolveLocalScenario({prompt:"Drag a vertical bar to add one day. Start at seven days."});
    expect(code).toContain("$days = 7");
  });

  it("does not commit a stale or unsaved miniature into the user's history", () => {
    const { code } = resolveLocalScenario({ prompt: request });
    const ws = { id:"x", code, title:"T", state:{ $days:4 }, patchCount:0, scenarioId:"custom", updatedAt:1 };
    const save = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const before = vi.fn();
    const commit = commitPinnedDay({showHome:true, current:()=>ws, busy:()=>false, save, before});
    expect(commit({...ws},"$days",3)).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(commit(ws,"$days",3)).toBe(false);
    expect(before).not.toHaveBeenCalled();
    expect(commit(ws,"$days",3)).toBe(true);
    expect(save).toHaveBeenLastCalledWith({...ws,state:{$days:3}},true);
    expect(before).toHaveBeenCalledWith("x", expect.objectContaining({state:{$days:4}}));
    expect(ws.state.$days).toBe(4);
  });

  it("repairs a formally valid but unrelated result once, preserving a late instruction (mock SSE only)", async () => {
    const prompt = "Ce sont des données de test. ".repeat(40) + request;
    const {code} = resolveLocalScenario({prompt});
    const response = (delta:string) => new Response("event: delta\ndata: "+JSON.stringify({delta})+
      '\n\nevent: done\ndata: {"ok":true}\n\n',{headers:{"Content-Type":"text/event-stream"}});
    const fetch = vi.fn().mockResolvedValueOnce(response('root = Surface([head])\nhead = SurfaceHeader("Simple", "Plan")'))
      .mockResolvedValueOnce(response(code));
    const onRepair = vi.fn();
    vi.stubGlobal("fetch",fetch);
    try {
      const result = await streamLiveOpenUi({prompt, signal:new AbortController().signal,onRepair,onChunk:()=>undefined});
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(onRepair).toHaveBeenCalledOnce();
      expect(fetch.mock.calls[1]?.[1].body).toContain("réception J−4");
      expect(result.code).toBe(code);
    } finally { vi.unstubAllGlobals(); }
  });
  it("summarises the actual displayed state without the storage or hidden source fields", () => {
    const { code } = resolveLocalScenario({prompt:request});
    const md = buildMarkdownExport({ id:"workspace",code,title:"Atelier",state:{
      $days:3,$envelopeMoves:JSON.stringify({moves:{"line-2":"Payé"},amounts:{"line-1":310}}),
      $layout:'{"pieces":{}}', $secret:"Private content from another task"
    },patchCount:0,scenarioId:"custom",updatedAt:1,note:"Confirmer la livraison." }).replace(/\s+/g," ");
    for (const word of ["8 × 6 m", "110 € disponibles", "Payé", "310 €", "3 j", "1 j de retard", "Confirmer la livraison."])
      expect(md).toContain(word);
    expect(md).not.toMatch(/pieces|envelopeMoves|Private content|live patches|Live assumptions/);
  });

  it("keeps measured batches distinct while ignoring later references to a single item", () => {
    const prompt = "Place 2 boîtes de 40 × 20 cm et 3 boîtes de 18 × 15 cm sur une étagère de 2 m × 50 cm. Déplacer une boîte au clavier.";
    const {code} = resolveLocalScenario({prompt});
    expect(code.match(/kind: "object"/g)).toHaveLength(5);
    expect(code.match(/w: 0.4, h: 0.2/g)).toHaveLength(2);
    expect(code.match(/w: 0.18, h: 0.15/g)).toHaveLength(3);
    expect(code).toContain('id: "boite-5"');
    expect(validateGestures(requestedGestures(prompt),code)).toEqual([]);
  });

  it("keeps composed tools as directly addressable views, not controls buried inside a panel", () => {
    const {code} = resolveLocalScenario({prompt:request});
    const hidden=code.replace("[spatial, budget, measure]","[spatial, budget, panel]")+
      '\npanel = ControlPanel("Autres", [measure])';
    expect(validateGestures(requestedGestures(request),hidden).length).toBeGreaterThan(0);
    expect(validateGestures(requestedGestures(request),code.replaceAll("w: null, h: null, ",""))).toEqual([]);
  });
});
