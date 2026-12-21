import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DesktopGenerationSkeleton, GENERATION_STEPS } from "./DesktopGenerationSkeleton";

const noop = () => undefined;

describe("DesktopGenerationSkeleton", () => {
  it("renders prompt, active step copy, 3-bar progress, and Cancel button without status dots", () => {
    const routing = renderToStaticMarkup(
      <DesktopGenerationSkeleton
        active
        phase="routing"
        prompt="Split a $78.10 dinner between 4 friends"
        lang="en"
        onCancel={noop}
      />,
    );
    expect(routing).toContain('data-testid="desktop-generation-skeleton"');
    expect(routing).toContain('data-native-hit=""');
    expect(routing).not.toContain("inert");
    expect(routing).toContain("Split a $78.10 dinner between 4 friends");
    expect(routing).toContain(GENERATION_STEPS.en[0]);
    expect(routing).toContain('data-testid="desktop-generation-cancel"');
    expect(routing).toContain(">Cancel</button>");
    expect(routing).toContain('class="dg-bars"');
    expect(routing).not.toContain("●");

    const designing = renderToStaticMarkup(
      <DesktopGenerationSkeleton active phase="designing" prompt="Habit tracker" lang="en" onCancel={noop} />,
    );
    expect(designing).toContain(GENERATION_STEPS.en[1]);

    const wiring = renderToStaticMarkup(
      <DesktopGenerationSkeleton active phase="wiring" prompt="Habit tracker" lang="en" onCancel={noop} />,
    );
    expect(wiring).toContain(GENERATION_STEPS.en[2]);
  });

  it("renders nothing when inactive on initial mount", () => {
    const html = renderToStaticMarkup(
      <DesktopGenerationSkeleton active={false} phase="routing" prompt="" lang="en" onCancel={noop} />,
    );
    expect(html).toBe("");
  });
});
