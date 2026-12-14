import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BlueprintGhost, StreamTailGhost, inferBlueprintArchetype } from "./BlueprintGhost";

const css = readFileSync(new URL("../../styles/affect.css", import.meta.url), "utf8");

describe("Spatial ghost blueprint", () => {
  it("recognises all seven silhouettes from French and English requests", () => {
    expect(inferBlueprintArchetype("Organise le lancement de mon film")).toBe("plan");
    expect(inferBlueprintArchetype("Plan the launch roadmap for spring")).toBe("plan");
    expect(inferBlueprintArchetype("Compare trois devis de rénovation")).toBe("matrix");
    expect(inferBlueprintArchetype("Répartition de mon budget mensuel")).toBe("budget");
    expect(inferBlueprintArchetype("Moodboard photo et vidéo du shooting")).toBe("media");
    expect(inferBlueprintArchetype("Carte des villes de mon voyage au Japon")).toBe("map");
    expect(inferBlueprintArchetype("Aménage mon salon avec un canapé")).toBe("spatial");
    expect(inferBlueprintArchetype("Un tableau de bord pour mes habitudes")).toBe("cockpit");
  });

  it("lets partial OpenUI statements choose the exact incoming layout", () => {
    const code: Array<[string, string]> = [
      ["ProjectPlan([...])", "plan"],
      ["WeightedMatrix([...])", "matrix"],
      ["BudgetSplit([...])", "budget"],
      ["MediaBoard([...])", "media"],
      ["PlaceBoard([...])", "map"],
      ["SpatialBoard([...])", "spatial"],
      ['SectionGrid("2", [...])', "cockpit"],
    ];
    for (const [source, kind] of code) expect(inferBlueprintArchetype("budget", source)).toBe(kind);
  });

  it("reserves a decorative, control-free silhouette with the warm shimmer sweep", () => {
    const html = renderToStaticMarkup(<BlueprintGhost prompt="Carte des villes" />);
    expect(html).toContain('data-testid="blueprint-ghost"');
    expect(html).toContain('data-archetype="map"');
    expect(html).toContain("forma-blueprint-shimmer");
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toMatch(/<svg|role="slider"|progressbar|<input/);
    expect(renderToStaticMarkup(<BlueprintGhost prompt="Moodboard photo" />)).toContain('data-cols="3"');
    expect(renderToStaticMarkup(<BlueprintGhost partialCode="m = WeightedMatrix([])" />)).toContain("#1");
    expect(renderToStaticMarkup(<BlueprintGhost prompt="Mon salon" />)).toContain("forma-ghost-footprint");
  });

  it("opens the runway only while streaming and keeps its archetype when folded", () => {
    const open = renderToStaticMarkup(<StreamTailGhost active code="s = SpatialBoard([])" />);
    expect(open).toContain('data-open="true"');
    expect(open).toContain('data-archetype="spatial"');
    const closed = renderToStaticMarkup(<StreamTailGhost active={false} prompt="Moodboard photo" />);
    expect(closed).toContain('data-open="false"');
    expect(closed).toContain('data-archetype="media"');
    expect(closed).toContain("forma-stream-tail-clip");
  });

  it("caps the single-shot cascade and snaps the shimmer calm under reduced motion", () => {
    expect(css).toMatch(/\.forma-blueprint-shimmer \{[^}]*animation: forma-blueprint-sweep 1\.8s linear infinite/);
    expect(css).toContain("360ms cubic-bezier(0.22, 1, 0.36, 1) calc(min(var(--slot-index, 0), 5) * 32ms)");
    expect(css).toContain(":root .forma-tool-block .forma-reveal:not([data-forma-patched]) { animation: none; }");
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*\.forma-blueprint-shimmer \{ animation: none;/);
    expect(css).toContain("[data-refining=\"true\"]::before { animation: none; transform: none; opacity: .55; }");
    expect(css).not.toMatch(/forma-blueprint[^}]*background-position/);
  });
});
