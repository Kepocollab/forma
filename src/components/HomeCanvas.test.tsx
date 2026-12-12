import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HOME_STARTERS, HomeCanvas } from "./HomeCanvas";

describe("HomeCanvas · everyday tools before the example catalog", () => {
  const markup = renderToStaticMarkup(<HomeCanvas onSubmitPrompt={() => {}} onSelectStarter={() => {}} />);

  it("opens on a direct invitation to work", () => {
    expect(markup).toContain("What do you need to do?");
    for (const id of ["day", "ledger", "project", "quotes"]) {
      expect(markup).toContain(`data-testid="start-${id}"`);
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

  it("renders no Recent row by default", () => {
    expect(markup).not.toContain(">Recent<");
    expect(markup).not.toContain("forma-home-recent-");
  });

  it("recognizes every saved space, including the fourth, above the example disclosure", () => {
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
    expect(recentMarkup.indexOf("Extra Workspace")).toBeLessThan(recentMarkup.indexOf("forma-home-starter-running"));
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
