import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HomeCanvas } from "./HomeCanvas";

describe("The home is for free creation and the person's real work", () => {
  const work = (fr = false, offline = false) => renderToStaticMarkup(<HomeCanvas lang={fr ? "fr" : "en"} offline={offline} onSubmitPrompt={() => {}} />);
  it("offers a useful blank canvas without mode labels, examples, or template recommendations", () => {
    const markup = work();
    expect(markup).toContain("What are you working out?");
    expect(markup).toContain("fs-workshop-mark");
    expect(markup).toContain('data-testid="forma-home-input"');
    expect(markup).toContain('data-testid="forma-home-send-orb"');
    expect(markup).not.toMatch(/show-examples|Create without typing|On this device|forma-home-starter|create-tools|forma-home-recent-/);
  });
  it("keeps the blank tools behind an explicit action and the starter usable without motion", () => {
    const html = renderToStaticMarkup(<HomeCanvas lang="fr" onSubmitPrompt={() => {}}
      onCreate={()=>{}} onCompareManual={()=>{}}/>);
    expect(html).toContain('data-testid="workshop-object"');
    expect(html).toContain("Outils prêts");
    expect(html).not.toContain("start-day");
    expect(html).not.toContain("start-ledger");
  });
  it("keeps a pinned adjustment separate from navigation and a flashcard answer private until flipped", () => {
    const html = renderToStaticMarkup(<HomeCanvas lang="fr" onSubmitPrompt={()=>{}} recentWorkspaces={[
      { id:"adj",title:"Délai",pin:"lead",primary:"3 j",dayEdit:{field:"$days",value:3,max:30},onDayChange:()=>true },
      { id:"rev",title:"Révision",primary:"1 à revoir",review:{front:"Question",back:"Solution"} },
    ]}/>);
    expect(html).toContain('data-testid="home-day-controls"');
    expect(html).toContain('aria-label="Ajouter un jour"');
    expect(html).toContain('data-testid="home-review-card"');
    expect(html).toContain("Question");
    expect(html).not.toContain("Solution");
  });
  it("orders the prompt before the sculpture and features only one pinned space", () => {
    const first = work(true);
    expect(first.indexOf('data-testid="forma-home-input"')).toBeLessThan(first.indexOf('data-testid="workshop-object"'));
    const html = renderToStaticMarkup(<HomeCanvas lang="fr" onSubmitPrompt={()=>{}} recentWorkspaces={[
      { id:"plain",title:"Autre outil" }, { id:"a",title:"Retard",pin:"measure",primary:"3 j" },
      { id:"b",title:"Devis",pin:"budget",primary:"90 €" },
    ]}/>);
    expect(html.match(/class="fs-work-item" data-featured="true"/g)).toHaveLength(1);
    expect(html.indexOf("forma-home-recent-a")).toBeLessThan(html.indexOf("forma-home-recent-plain"));
    expect(html).toContain("forma-home-recent-b");
  });
  it("keeps owned spaces and blank tools visible with an attached source", () => {
    const noop = () => {};
    const html = renderToStaticMarkup(<HomeCanvas lang="fr" onSubmitPrompt={noop}
      onCreate={noop} onCompareManual={noop} recentWorkspaces={[{id:"saved",title:"Mon outil"}]}
      sourceSlot={{
        composer:{lang:"fr",sources:[{
          id:"src-a",ownerWorkspaceId:"home",version:1,kind:"text",title:"Notes",
          availability:"ready",retention:"memory",fingerprint:"fixture-a",sizeBytes:12,addedAt:1,
        }],excerpts:[],onAddFiles:noop,onPasteTextAsSource:noop,onOpenPasteModal:noop,
          onOpenWorkspaceMention:noop,onRemoveSource:noop,onInspectSource:noop,
          mentionOpen:false,mentionWorkspaces:[],onSelectMention:noop,onCloseMention:noop},
        onPasteImageBytes:noop,onOfferPlainText:noop,onOpenMention:noop,
      }}/>);
    expect(html).toContain('data-has-sources="true"');
    expect(html).toContain('data-testid="forma-home-recent-saved"');
    expect(html).toContain('data-testid="open-blank-tools"');
  });
  it("reveals offline only after deliberate selection", () => {
    expect(work(true)).toContain("Qu’est-ce que tu cherches à savoir\u202F?");
    expect(work(true)).toContain("Écris-le comme tu le dirais. L’outil prend forme pendant que tu tapes.");
    expect(work(true)).not.toMatch(/Sur cet appareil|Créer sans écrire|Hors ligne/);
    expect(work(true,true)).toContain("Revenir en ligne");
  });
  it("promises a shape rather than a machine before the first touch",()=>{
    expect(work(true)).toMatch(/<p>[^<]+prend forme/i);
    expect(work()).toMatch(/<p>[^<]+takes shape/i);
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
  it("keeps the living desk at three cards and silently hides yesterday's helper", () => {
    const markup = renderToStaticMarkup(<HomeCanvas lang="en" onSubmitPrompt={() => {}} recentWorkspaces={[
      { id:"forma-sample-today",title:"Today",primary:"Fin 17:40" },
      { id:"forma-sample-yesterday",title:"Yesterday",primary:"2 tâches restantes" },
      { id:"forma-sample-ledger",title:"Monthly spending",primary:"348,50 €" },
      { id:"forma-sample-project",title:"Product launch",primary:"11 février" },
    ]}/>);
    expect(markup.match(/class="fs-work-item"/gu)).toHaveLength(3);
    expect(markup).not.toContain("forma-home-recent-forma-sample-yesterday");
    expect(markup).toContain("Monthly spending");
    expect(markup).toContain("Product launch");
  });
  it("invites a natural update on the living desk and keeps the blank prompt for a first run", () => {
    const returningEn = renderToStaticMarkup(<HomeCanvas lang="en" onSubmitPrompt={() => {}}
      recentWorkspaces={[{ id:"saved",title:"Mon outil" }]} />);
    expect(returningEn).toContain("Update a space or create a new tool…");
    const returningFr = renderToStaticMarkup(<HomeCanvas lang="fr" onSubmitPrompt={() => {}}
      recentWorkspaces={[{ id:"saved",title:"Mon outil" }]} />);
    expect(returningFr).toContain("Mettre à jour un espace ou créer un outil…");
    expect(work()).toContain("Write your request…");
    expect(work(true)).toContain("Écris ta demande…");
  });
});
