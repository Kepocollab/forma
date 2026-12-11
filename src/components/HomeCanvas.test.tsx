import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HOME_STARTERS, HomeCanvas } from "./HomeCanvas";

describe("HomeCanvas (LOT 21)", () => {
  const markup = renderToStaticMarkup(<HomeCanvas onSubmitPrompt={() => {}} onSelectStarter={() => {}} />);

  it("asks What are you deciding? with the factual subline", () => {
    expect(markup).toContain("What are you deciding?");
    expect(markup).toContain("Type any trade-off, budget, plan, or comparison");
    expect(markup).toContain("Or try a live workspace");
  });

  it("opens a focused Liquid Glass prompt with a detached send orb", () => {
    expect(markup).toContain('data-testid="forma-home-input"');
    expect(markup).toContain("forma-home-prompt-wrap");
    expect(markup).toContain('data-testid="forma-home-send-orb"');
    expect(markup).toContain('aria-label="Send prompt"');
  });

  it("offers exactly the six quiet starters and no preset ribbon", () => {
    expect(HOME_STARTERS.map((starter) => starter.id)).toEqual([
      "rent-vs-buy",
      "laptop",
      "subscriptions",
      "travel",
      "sprint",
      "savings",
    ]);
    for (const starter of HOME_STARTERS) {
      expect(markup).toContain(`data-testid="forma-home-starter-${starter.id}"`);
      expect(markup).toContain(starter.label);
    }
    expect(markup).not.toContain("Quick scenarios");
    expect(markup).not.toContain("forma-dock-ribbon");
  });
});
