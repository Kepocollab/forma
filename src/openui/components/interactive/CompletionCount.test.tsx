import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CheckGlyph } from "./CheckGlyph";
import { CompletionCount } from "./CompletionCount";

describe("Board completion", () => {
  it.each([[0, 0, 1], [0, 5, 1], [2, 5, 0.6], [5, 5, 0]])(
    "keeps %i of %i readable while the ring fills",
    (done, total, offset) => {
      const html = renderToStaticMarkup(<CompletionCount done={done} total={total} />);
      expect(html.replace(/<[^>]+>/g, "")).toBe(`${done} / ${total} done`);
      expect(html).toContain('role="status"');
      expect(html).toMatch(/<svg [^>]*aria-hidden="true"/);
      expect(html).toContain(`stroke-dashoffset="${offset}"`);
      expect(html).not.toContain("transition-[stroke-dashoffset]");
      expect(html).not.toContain("--positive");
    },
  );

  it("shows a compact exact count with a French live reading",()=>{
    const html=renderToStaticMarkup(<CompletionCount done={3} total={4} lang="fr"/>);
    expect(html).toContain('aria-hidden="true"><span class="text-[var(--fg)]">3</span> / 4</span>');
    expect(html).toContain('class="sr-only">3 sur 4 terminés</span>');
    expect(html).not.toContain("done");
  });

  it("uses shape and contrast for completed items", () => {
    const checked = renderToStaticMarkup(<CheckGlyph checked shape="circle" />);
    expect(checked).toContain("forma-tick-draw");
    expect(checked).not.toContain("--positive");
    expect(renderToStaticMarkup(<CheckGlyph checked={false} />)).not.toContain("forma-tick-draw");
  });
});
