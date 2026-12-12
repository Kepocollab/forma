import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HomeCanvas } from "./HomeCanvas";

describe("The home is for free creation and the person's real work", () => {
  const work = (fr = false, offline = false) => renderToStaticMarkup(<HomeCanvas lang={fr ? "fr" : "en"} offline={offline} onSubmitPrompt={() => {}} />);
  it("offers a useful blank canvas without mode labels, examples, or template recommendations", () => {
    const markup = work();
    expect(markup).toContain("Build your own tool.");
    expect(markup).toContain("fs-workshop-mark");
    expect(markup).toContain('data-testid="forma-home-input"');
    expect(markup).toContain('data-testid="forma-home-send-orb"');
    expect(markup).not.toMatch(/show-examples|Create without typing|On this device|forma-home-starter|create-tools|forma-home-recent-/);
  });
  it("reveals offline only after deliberate selection", () => {
    expect(work(true)).toContain("Crée ton outil.");
    expect(work(true)).not.toMatch(/Sur cet appareil|Créer sans écrire|Hors ligne/);
    expect(work(true,true)).toContain("Reprendre avec l’IA");
  });
  it("renders a saved workspace and its visual for the actual data", () => {
    const markup = renderToStaticMarkup(<HomeCanvas onSubmitPrompt={() => {}} recentWorkspaces={[
      { id:"fixture",title:"Déjà à moi",primary:"7 j",chart:{type:"column",ratio:7/30} },
      { id:"old",title:"Ancien espace" },
    ]}/>);
    expect(markup).toContain("My spaces");
    expect(markup).toContain("fs-card-art");
    expect(markup).toContain("7 j");
    expect(markup).toContain('aria-label="Open Ancien espace"');
    expect(markup).not.toMatch(/Reprendre|Continue|fs-workshop-mark/);
  });
});
