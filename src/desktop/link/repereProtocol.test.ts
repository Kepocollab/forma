import { describe, expect, it } from "vitest";
import { clip, MAX_MARKS, parseReperes, PROACTIVE_MAX_MARKS, replyForHistory } from "./repereProtocol";

const known = (id: string) => ["b1", "b4", "b12"].includes(id);

describe("parseReperes", () => {
  it("reads a verdict, marks, a fix action and facts", () => {
    const text = [
      "VERDICT|err|2 erreurs",
      "MARK|b4|faire|err|Date invalide|lumen.md:3 attend une date ISO||Corriger|fix:./src/content/lumen.md",
      "MARK|b12|chiffre|ok|Sous le prix|Vu entre 139 et 165 €|−19 %||",
      "MARK|win|reponse|info|Un loueur de vans|Basé à Annecy.|||",
      "FACT|89 €|par nuit",
      "FACT|4,7|note",
      "",
    ].join("\n");
    const r = parseReperes(text, known, true);
    expect(r.verdict).toEqual({ tone: "err", label: "2 erreurs" });
    expect(r.marks).toHaveLength(3);
    expect(r.marks[0]?.action).toEqual({ kind: "fix", label: "Corriger", path: "src/content/lumen.md" });
    expect(r.marks[1]?.big).toBe("−19 %");
    expect(r.marks[2]?.facts).toEqual([["89 €", "par nuit"], ["4,7", "note"]]);
  });

  it("leaves an unfinished line for later while streaming", () => {
    const r = parseReperes("VERDICT|ok|Bien\nMARK|b1|point|point|Onde et part", known, false);
    expect(r.verdict?.label).toBe("Bien");
    expect(r.marks).toHaveLength(0);
    expect(parseReperes("MARK|b1|point|point|Onde et particule|deux natures|||", known, true).marks).toHaveLength(1);
  });

  it("sends unknown anchors to the whole window and fixes bad forms and tones", () => {
    const r = parseReperes("MARK|b99|wat|purple|Titre|Corps|||\n", known, false);
    expect(r.marks[0]).toMatchObject({ anchor: "win", form: "point", tone: "point" });
  });

  it("never gives a private mark an action and ignores unknown action kinds", () => {
    const r = parseReperes("MARK|b1|prive|err|Mot de passe|Je ne le lis pas||Lire|go\nMARK|b4|faire|warn|X|Y||Faire|hack\n", known, false);
    expect(r.marks[0]?.action).toBeUndefined();
    expect(r.marks[0]?.tone).toBe("point");
    expect(r.marks[1]?.action).toBeUndefined();
  });

  it("turns a prose reply into one answer card", () => {
    const r = parseReperes("Tu es sur l'accueil. Il y a 9 éléments, dont deux budgets.", known, true);
    expect(r.marks).toEqual([{ anchor: "win", form: "reponse", tone: "info", title: "Tu es sur l'accueil.", body: "Il y a 9 éléments, dont deux budgets." }]);
  });

  it("ignores patch blocks and caps the number of marks", () => {
    const many = Array.from({ length: 9 }, (_, i) => `MARK|b1|point|point|Point ${i}|corps|||`).join("\n");
    const r = parseReperes(`${many}\n<<<PATCH a.md\n<<<FIND\nx\n<<<REPLACE\ny\n>>>`, known, true);
    expect(MAX_MARKS).toBe(5);
    expect(r.marks).toHaveLength(5);
  });

  it("clips long fields on a word and keeps history compact", () => {
    expect(clip("un deux trois quatre cinq six sept huit", 20)).toBe("un deux trois…");
    const r = parseReperes("VERDICT|ok|Oui\nMARK|b1|point|ok|T|B|||\n", known, true);
    expect(replyForHistory(r)).toBe("VERDICT|ok|Oui\nMARK|b1|point|ok|T|B|||");
  });

  it("parses draw actions, clips briefs and keeps them in history", () => {
    const brief = `Créer une checklist pour comparer les offres ${"avec beaucoup de détails ".repeat(20)}`;
    const r = parseReperes(`MARK|b4|faire|info|Comparer|Trois offres||Ouvrir|draw:${brief}`, known, true);
    const action = r.marks[0]?.action;
    expect(action?.kind).toBe("draw");
    if (action?.kind === "draw") {
      expect(action.label).toBe("Ouvrir");
      expect(action.brief.length).toBeLessThanOrEqual(160);
      expect(action.brief).toContain("Créer une checklist");
    }
    expect(replyForHistory(r)).toContain("|Ouvrir|draw:");
    expect(parseReperes("MARK|b1|point|ok|T|B||Ouvrir|draw:   ", known, true).marks[0]?.action).toBeUndefined();
  });

  it("caps proactive glance marks at 3 even when the model sends 5", () => {
    const five = Array.from({ length: 5 }, (_, i) => `MARK|b1|point|point|Point ${i}|corps|||`).join("\n");
    expect(PROACTIVE_MAX_MARKS).toBe(3);
    expect(parseReperes(five, known, true, PROACTIVE_MAX_MARKS).marks).toHaveLength(3);
  });

  it("keeps a quiet verdict silent without manufacturing a prose card", () => {
    const fr = parseReperes("VERDICT|ok|Rien à signaler", known, true);
    expect(fr).toEqual({ verdict: { tone: "ok", label: "Rien à signaler" }, marks: [] });
    const enWithProse = parseReperes("VERDICT|ok|Nothing to flag\nThere is nothing to report on this page right now.", known, true);
    expect(enWithProse).toEqual({ verdict: { tone: "ok", label: "Nothing to flag" }, marks: [] });
  });

  it("hides the incomplete last line while streaming", () => {
    const full = [
      "VERDICT|ok|2 points",
      "MARK|b1|point|point|Titre un|Corps||||",
      "MARK|b4|point|ok|Titre deux|Corps deux||Ouvrir|draw:comparer les offres",
    ].join("\n");
    expect(parseReperes(full, known, false).marks).toHaveLength(1);
    const final = parseReperes(full, known, true);
    expect(final.marks).toHaveLength(2);
    expect(final.marks[1]?.action?.kind).toBe("draw");
  });
});
