import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MediaStageCard } from "./MediaStageCard";
import type { ResolvedMediaEntry } from "./mediaModel";

const entry: ResolvedMediaEntry = {
  id: "hero",
  title: "Hero frame",
  kind: "image",
  caption: "Studio lighting pass",
  tags: ["launch", "studio"],
  aspect: "auto",
  note: "",
  isExtra: false,
};

describe("MediaStageCard", () => {
  it("keeps resting card chrome concise without duplicate open buttons", () => {
    const html = renderToStaticMarkup(
      <MediaStageCard
        workspaceId="ws-1"
        entry={entry}
        index={0}
        total={2}
        fr={false}
        locked={false}
        onInspect={() => {}}
        onAttachFile={() => {}}
        onMove={() => {}}
        onRemove={() => {}}
      />,
    );
    expect(html).toContain('data-testid="media-card-hero"');
    expect(html).toContain("Hero frame");
    expect(html).toContain("Studio lighting pass");
    expect(html).toContain("launch · studio");
    expect(html).toContain('aria-label="Inspect Hero frame"');
    expect(html).not.toContain('aria-label="Open Hero frame"');
    expect(html).toContain('aria-label="Remove Hero frame"');
  });
});
