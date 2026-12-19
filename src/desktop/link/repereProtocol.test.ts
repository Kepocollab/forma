import { describe, expect, it } from "vitest";
import { clip, fallbackReplyMark, MAX_MARKS, parseReperes, PROACTIVE_MAX_MARKS, replyForHistory } from "./repereProtocol";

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

  it("normalizes uppercase forms and tones", () => {
    const r = parseReperes("VERDICT|OK|Bien\nMARK|b1|CHIFFRE|WARN|Prix|Haut|+12 %|||\n", known, true);
    expect(r.verdict).toEqual({ tone: "ok", label: "Bien" });
    expect(r.marks[0]).toMatchObject({ form: "chiffre", tone: "warn", big: "+12 %" });
  });

  it("never gives a private mark an action and ignores unknown or unsafe fix paths", () => {
    const text = [
      "MARK|b1|prive|err|Mot de passe|Je ne le lis pas||Lire|go",
      "MARK|b4|faire|warn|X|Y||Faire|hack",
      "MARK|b4|faire|err|Env|Secret||Fix|fix:../../.env",
      "MARK|b4|faire|err|Abs|Etc||Fix|fix:/etc/passwd",
      "MARK|b4|faire|err|DotEnv|Local||Fix|fix:src/.env.local",
      "",
    ].join("\n");
    const r = parseReperes(text, known, false);
    expect(r.marks[0]?.action).toBeUndefined();
    expect(r.marks[0]?.tone).toBe("point");
    for (let i = 1; i < 5; i += 1) expect(r.marks[i]?.action).toBeUndefined();
  });

  it("turns a prose reply into one answer card", () => {
    const r = parseReperes("Tu es sur l'accueil. Il y a 9 éléments, dont deux budgets.", known, true);
    expect(r.marks).toEqual([{ anchor: "win", form: "reponse", tone: "info", title: "Tu es sur l'accueil.", body: "Il y a 9 éléments, dont deux budgets." }]);
  });

  it("splits long prose without punctuation cleanly on word boundaries", () => {
    const text = "Voici un résumé très complet de la fenêtre courante avec beaucoup de détails importants sur les trois fichiers ouverts aujourd'hui";
    const r = parseReperes(text, known, true);
    expect(r.marks).toHaveLength(1);
    const m = r.marks[0]!;
    expect(m.title.endsWith("…")).toBe(true);
    expect(m.body.startsWith("coup")).toBe(false);
    expect(m.body.startsWith("beaucoup")).toBe(true);
  });

  it("ignores prose lines that are bulleted or spaced malformed protocol lines", () => {
    const r = parseReperes("- MARK|b1|point|ok|||\nMARK | b1 | point | ok | | \nVraie réponse.", known, true);
    expect(r.marks).toEqual([{ anchor: "win", form: "reponse", tone: "info", title: "Vraie réponse.", body: "" }]);
  });

  it("ignores patch blocks, OpenUI preambles and caps marks", () => {
    const many = Array.from({ length: 9 }, (_, i) => `MARK|b1|point|point|Point ${i}|corps|||`).join("\n");
    const r = parseReperes(`${many}\n<<<PATCH a.md\n<<<FIND\nx\n<<<REPLACE\ny\n>>>`, known, true);
    expect(MAX_MARKS).toBe(5);
    expect(r.marks).toHaveLength(5);
    const withUi = parseReperes("VERDICT|ok|Bien\nMARK|b1|point|ok|T|B|||\nhead = SurfaceHeader(\"X\")\nroot = Surface(head)", known, true);
    expect(withUi.marks).toHaveLength(1);
    const gluedPatch = parseReperes("VERDICT|ok|Bien\nMARK|b1|point|ok|Titre<<<PATCH a.md", known, false);
    expect(gluedPatch.marks).toHaveLength(0);
    const proseMention = parseReperes("VERDICT|ok|Bien\nMARK|b1|point|ok|Astuce|Utilise <<<PATCH pour éditer|||", known, true);
    expect(proseMention.marks).toHaveLength(1);
  });

  it("handles pipes inside fields, escaped pipes, omitted big, and escapes history", () => {
    const lines = [
      "VERDICT|ok|Bien | 2 pts",
      "MARK|b1|chiffre|ok|Note|A | B|−19 %||",
      "MARK|b4|faire|info|Comparer|Offre A | Offre B||Ouvrir|draw:A | B",
      "MARK|b12|faire|warn|Corriger|Champ vide|Aller|go",
      "MARK|b1|point|ok|Prix A \\| B|Texte C \\| D|||",
      "",
    ].join("\n");
    const r = parseReperes(lines, known, true);
    expect(r.verdict?.label).toBe("Bien | 2 pts");
    expect(r.marks[0]).toMatchObject({ body: "A | B", big: "−19 %" });
    expect(r.marks[1]).toMatchObject({ body: "Offre A | Offre B" });
    expect(r.marks[1]?.action).toEqual({ kind: "draw", label: "Ouvrir", brief: "A | B" });
    expect(r.marks[2]?.action).toEqual({ kind: "go", label: "Aller" });
    expect(r.marks[3]).toMatchObject({ title: "Prix A | B", body: "Texte C | D" });
    const hist = replyForHistory({
      verdict: { tone: "ok", label: "A|B\nC" },
      marks: [{ anchor: "b1", form: "faire", tone: "warn", title: "T|1", body: "B\n2", action: { kind: "fix", label: "Fix|1", path: "a.md\nMARK|b1|point|err|X|Y|||" } }],
    });
    expect(hist.split("\n")).toHaveLength(2);
    expect(hist).not.toContain("a.md\nMARK");
  });

  it("strips Gateway ]]>openui: markers and CDATA without losing glued lines or flashing partial marks", () => {
    const glued = "]]>openui:content?thesys=true&libraryVersion=forma\n<![CDATA[VERDICT|ok|Oui]]>openui:endMARK|b1|point|ok|Titre|Corps|||\n]]>";
    const r = parseReperes(glued, known, true);
    expect(r.verdict).toEqual({ tone: "ok", label: "Oui" });
    expect(r.marks).toHaveLength(1);
    const streaming = "VERDICT|ok|Oui\nMARK|b1|point|ok|Titre]]>openui:end";
    expect(parseReperes(streaming, known, false).marks).toHaveLength(0);
    expect(parseReperes(streaming, known, true).marks).toHaveLength(1);
  });

  it("strips uppercase, hyphenated, and 4-backtick markdown fences", () => {
    const r = parseReperes("```Markdown\nVERDICT|ok|Bien\n````\n```openui-lang\nMARK|b1|point|ok|Titre|Corps|||\n```", known, true);
    expect(r.verdict).toEqual({ tone: "ok", label: "Bien" });
    expect(r.marks).toHaveLength(1);
    const prose = parseReperes("```openui-lang\nRésumé propre.\n```", known, true);
    expect(prose.marks[0]?.title).toBe("Résumé propre.");
  });

  it("prevents unknown anchors from consuming maxMarks slots", () => {
    const mixed = [
      "MARK|b99|point|ok|Ghost 1|x|||",
      "MARK|b98|point|ok|Ghost 2|x|||",
      "MARK|b1|point|ok|Real 1|x|||",
      "MARK|b4|point|ok|Real 2|x|||",
      "MARK|b12|point|ok|Real 3|x|||",
      "MARK|b1|point|ok|Real 4|x|||",
    ].join("\n");
    const r = parseReperes(mixed, known, true, 5);
    expect(r.marks.map((m) => m.title)).toEqual(["Real 1", "Real 2", "Real 3", "Real 4"]);
    expect(replyForHistory(r)).not.toContain("Ghost");
  });

  it("rejects URL values in FACT entries", () => {
    const r = parseReperes("MARK|win|reponse|info|T|B|||\nFACT|https://x.com|lien\nFACT|89 €|prix\n", known, true);
    expect(r.marks[0]?.facts).toEqual([["89 €", "prix"]]);
  });

  it("clips long fields on a word and keeps history compact", () => {
    expect(clip("un deux trois quatre cinq six sept huit", 20)).toBe("un deux trois…");
    expect(clip("[Voir](https://example.com) **ok**", 20)).toBe("Voir ok");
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

  it("keeps a quiet verdict silent and turns a non-quiet verdict-only reply into a card", () => {
    expect(parseReperes("VERDICT|ok|Rien à signaler", known, true)).toEqual({ verdict: { tone: "ok", label: "Rien à signaler" }, marks: [] });
    expect(parseReperes("VERDICT|ok|Nothing to flag\nThere is nothing to report on this page right now.", known, true))
      .toEqual({ verdict: { tone: "ok", label: "Nothing to flag" }, marks: [] });
    const warnOnly = parseReperes("VERDICT|warn|2 à faire\nVérifie le champ email.", known, true);
    expect(warnOnly.marks).toEqual([{ anchor: "win", form: "reponse", tone: "warn", title: "2 à faire", body: "Vérifie le champ email." }]);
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

  it("recovers readable fallback cards from broken protocol replies and rejects unusable output", () => {
    const broken = "]]>openui:content?thesys=true\n```markdown\nMARK|b1|ok|Voici un résumé lisible.\n```";
    expect(parseReperes(broken, known, true)).toEqual({ verdict: null, marks: [] });
    expect(fallbackReplyMark(broken)).toEqual({
      anchor: "win", form: "reponse", tone: "info", title: "Voici un résumé lisible.", body: "",
    });
    const orphanFact = "FACT|89 €|par nuit";
    expect(fallbackReplyMark(orphanFact)?.title).toContain("89 €");
    expect(fallbackReplyMark("   \n```\n]]>openui:end\n```")).toBeNull();
    expect(fallbackReplyMark("MARK|b1|point|ok|||")).toBeNull();
    expect(fallbackReplyMark("VERDICT|ok|")).toBeNull();
    expect(fallbackReplyMark("head = SurfaceHeader(\"X\")\nroot = Surface(head)")).toBeNull();
    expect(fallbackReplyMark("<<<PATCH a.md\n<<<FIND\nx\n<<<REPLACE\ny\n>>>")).toBeNull();
  });
});
