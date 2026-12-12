import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HOME_STARTERS, HomeCanvas } from "./HomeCanvas";

describe("HomeCanvas · free intent first, optional tools and examples", () => {
  const markup = renderToStaticMarkup(<HomeCanvas onSubmitPrompt={() => {}} onSelectStarter={() => {}} />);

  it("opens on a direct invitation to work", () => {
    expect(markup).toContain("What tool would you like to create?");
    expect(markup).toContain("Create without typing");
    expect(markup.match(/<details\b/g)).toHaveLength(1);
    expect(markup.indexOf("forma-home-input")).toBeLessThan(markup.indexOf("show-examples"));
    const shortcuts = markup.match(/<details[^>]*>.*?<\/details>/s)?.[0] ?? "";
    expect(shortcuts).not.toContain("<details open");
    expect(shortcuts).not.toContain(" open=");
    for (const id of ["day", "ledger", "project", "quotes"]) {
      expect(shortcuts).toContain(`data-testid="start-${id}"`);
    }
    expect(markup.indexOf("start-quotes")).toBeLessThan(markup.indexOf("forma-home-starter-running"));
    expect(markup).toContain("On this device");
    expect(markup).toContain("<details");
    expect(markup).not.toContain("Type any trade-off, budget, plan, or comparison");
    expect(markup).not.toContain("Or try a live workspace");
  });

  it("opens a focused Liquid Glass prompt with a detached send orb", () => {
    expect(markup).toContain('data-testid="forma-home-input"');
    expect(markup).toContain("forma-home-prompt-wrap");
    expect(markup).toContain('data-testid="forma-home-send-orb"');
    expect(markup).toContain('aria-label="Send prompt"');
  });

  it("offers exactly the four quiet starters in order and no preset ribbon", () => {
    expect(HOME_STARTERS.map((starter) => starter.id)).toEqual([
      "running", "cities", "sprint", "income",
    ]);
    expect(HOME_STARTERS.map((starter) => starter.label)).toEqual([
      "Plan a half marathon", "Compare cities", "Plan my week", "Simulate income",
    ]);
    let lastIndex = -1;
    for (const starter of HOME_STARTERS) {
      expect(markup).toContain(`data-testid="forma-home-starter-${starter.id}"`);
      const index = markup.indexOf(starter.label);
      expect(index).toBeGreaterThan(lastIndex);
      lastIndex = index;
    }
    expect(markup).not.toContain("forma-home-starter-laptop");
    expect(markup).not.toContain("forma-home-starter-savings");
    expect(markup).not.toContain("Quick scenarios");
    expect(markup).not.toContain("forma-dock-ribbon");
  });

  it("offers a direct French invitation with the local mode and no template list at rest", () => {
    const fr = renderToStaticMarkup(<HomeCanvas lang="fr" onSelectStarter={() => {}} onSubmitPrompt={() => {}} />);
    expect(fr).toContain("Quel outil veux-tu créer ?");
    expect(fr).toContain("Créer sans écrire");
    expect(fr).toContain("Sur cet appareil");
    expect(fr).not.toContain("Par où commencer");
    expect(fr.replace(/<details\b.*?<\/details>/gs, "")).not.toContain("start-day");
  });

  it("renders no Recent row by default", () => {
    expect(markup).not.toContain(">Recent<");
    expect(markup).not.toContain("forma-home-recent-");
  });

  it("keeps all saved spaces directly accessible outside the shortcuts", () => {
    const recentMarkup = renderToStaticMarkup(
      <HomeCanvas
        onSubmitPrompt={() => {}}
        onSelectStarter={() => {}}
        recentWorkspaces={[
          { id: "ws-1", title: "Lisbon Move" },
          { id: "ws-2", title: "Tokyo Trip" },
          { id: "ws-3", title: "Car Lease" },
          { id: "ws-4", title: "Extra Workspace", primary: "Orbe · 231 €" },
        ]}
        onSelectRecent={() => {}}
      />,
    );
    expect(recentMarkup).toContain("My spaces");
    expect(recentMarkup).toContain("Orbe · 231 €");
    expect(recentMarkup.replace(/<details\b.*?<\/details>/gs, "")).toContain("Extra Workspace");
    expect(recentMarkup).not.toContain("Reprendre la saisie");
    expect(recentMarkup).toContain('data-testid="forma-home-recent-ws-1"');
    expect(recentMarkup).toContain('data-testid="forma-home-recent-ws-2"');
    expect(recentMarkup).toContain('data-testid="forma-home-recent-ws-3"');
    expect(recentMarkup).toContain("forma-home-recent-ws-4");
    expect(recentMarkup).toContain("Lisbon Move");
    expect(recentMarkup).toContain("Tokyo Trip");
    expect(recentMarkup).toContain("Car Lease");
    expect(recentMarkup).toContain('aria-label="Open Lisbon Move"');
    expect(recentMarkup).toContain('aria-label="Open Tokyo Trip"');
    expect(recentMarkup).toContain('aria-label="Open Car Lease"');
  });

  it("renders no Recent row when the workspace list is empty", () => {
    const emptyMarkup = renderToStaticMarkup(
      <HomeCanvas
        onSubmitPrompt={() => {}}
        onSelectStarter={() => {}}
        recentWorkspaces={[]}
        onSelectRecent={() => {}}
      />,
    );
    expect(emptyMarkup).not.toContain(">Recent<");
    expect(emptyMarkup).not.toContain("forma-home-recent-");
  });
});
