import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormaHostContext } from "../../hostContext";
import { localEditors } from "@/components/localEditors";
import { formaLibrary } from "../../library";

const cards = [
  { question: "Le papier ?", answer: "La fibre" },
  { question: "Le motif ?", answer: "Le calque" },
  { question: "La couleur ?", answer: "Le pigment" },
];
const host = { readOnly: false, run: null, progress: null, workspaceId: "test", stop() {}, regenerate() {} };
function render(state: object = {}, lang: "fr" | "en" = "fr", readOnly = false, owner:"bound"|"literal"|"detached"="literal") {
  // Literal snapshots keep their face during server rendering. Editing requires a declared
  // state field and the same write witness the live host supplies, never just !readOnly.
  const encoded = JSON.stringify(JSON.stringify(state));
  const code = [
    "root = Surface([deck])",
    ...(owner==="literal" ? [] : ["$cards = " + encoded]),
    'deck = ReviewDeck("Atelier", ' + JSON.stringify(cards) + ", " + (owner==="literal" ? encoded : "$cards") + ', "' + lang + '")',
  ].join("\n");
  const editors = owner==="detached" ? {} : localEditors({code,commitLocalPatch:()=>true},host.workspaceId,lang);
  return renderToStaticMarkup(
    <FormaHostContext.Provider value={{ ...host, ...editors, readOnly }}>
      <Renderer response={code} library={formaLibrary} publishObservability={false}/>
    </FormaHostContext.Provider>,
  );
}

describe("ReviewDeck in the real OpenUI renderer", () => {
  it("makes the first flip discoverable and only exposes the question to assistive technology", () => {
    const html = render();
    expect(html).toMatch(/<button[^>]+data-testid="deck-flip"/);
    expect(html).toContain(">Retourner<");
    expect(html).toMatch(/<span[^>]+data-face="question"[^>]+aria-hidden="false"[^>]*>Le papier/);
    expect(html).toMatch(/<span[^>]+data-face="answer"[^>]+aria-hidden="true"[^>]*>La fibre/);
    expect(html).toMatch(/data-testid="deck-known"[^>]+disabled/);
  });

  it("resumes the missed-only pass on the right question", () => {
    const html = render({ i: 2, back: false, known: [0], missed: [2], review: true });
    expect(html).toContain(">La couleur ?<");
    expect(html).not.toContain("Le papier ?");
    expect(html).toContain(">Toutes les cartes<");
  });

  it("shows a durable completion state instead of silently restarting a deck", () => {
    const html = render({ i: 1, back: false, known: [0, 1], missed: [], review: true });
    expect(html).toContain("Révision terminée");
    expect(html).toContain(">Toutes les cartes<");
    expect(html).not.toContain("Le motif ?");
    expect(render({ i: 1, back: false, known: [0, 1], missed: [], review: true }, "en")).toContain("Review complete");
  });

  it("offers a local edit of the current pair only when writes are allowed", () => {
    expect(render({}, "fr", false, "bound")).toContain('aria-label="Modifier cette carte"');
    expect(render({}, "en", false, "bound")).toContain('aria-label="Edit this card"');
    expect(render({}, "fr", true, "bound")).not.toContain("Modifier cette carte");
    expect(render({}, "fr", false, "detached")).not.toContain("Modifier cette carte");
    expect(render({}, "fr", false, "literal")).not.toContain("Modifier cette carte");
  });
});
