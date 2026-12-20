import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SavedCreation } from "@/storage/savedCreations";
import { SavedFolderButton, SavedFolderIcon } from "./SavedFolderIcon";

function makeCreation(id: string, kind: SavedCreation["kind"], ink: SavedCreation["ink"]): SavedCreation {
  return {
    v: 1,
    id,
    kind,
    title: `Item ${id}`,
    ink,
    code: "root = Surface()",
    state: {},
    preview: { kind, lines: [] },
    createdAt: 1,
    updatedAt: 1,
  };
}

describe("SavedFolderIcon (Verre Optique Dépoli)", () => {
  it("renders optical folder button with discreet Créations / Saved label and without legacy folder front", () => {
    const html = renderToStaticMarkup(<SavedFolderButton lang="fr" />);
    expect(html).toContain('data-testid="home-saved-folder"');
    expect(html).toContain('data-creations-target="active"');
    expect(html).toContain('aria-label="Ouvrir mes créations enregistrées (0)"');
    expect(html).toContain("sf-glass-pane");
    expect(html).toContain('class="sf-home-label"');
    expect(html).not.toContain("sf-folder-front");
    const visibleText = html.replace(/<[^>]+>/g, "").trim();
    expect(visibleText).toBe("Créations");

    const enHtml = renderToStaticMarkup(<SavedFolderButton lang="en" />);
    expect(enHtml.replace(/<[^>]+>/g, "").trim()).toBe("Saved");
  });

  it("renders 0, 1, 2, or 3 sheets and accurate badge count", () => {
    const emptyHtml = renderToStaticMarkup(<SavedFolderIcon items={[]} />);
    expect(emptyHtml).not.toContain("sf-sheet ");
    expect(emptyHtml).not.toContain("saved-folder-count");

    const badgeText = (html: string): string => {
      const idx = html.indexOf('data-testid="saved-folder-count"');
      if (idx < 0) return "";
      const slice = html.slice(idx);
      return slice.match(/aria-label="([^"]+)"/)?.[1] ?? "";
    };
    const oneHtml = renderToStaticMarkup(
      <SavedFolderIcon items={[makeCreation("1", "notebook", "amber")]} />,
    );
    expect(oneHtml.match(/class="sf-sheet sf-s\d"/g)).toEqual(['class="sf-sheet sf-s2"']);
    expect(oneHtml).toContain('data-testid="saved-folder-count"');
    expect(badgeText(oneHtml)).toBe("1");

    const twoHtml = renderToStaticMarkup(
      <SavedFolderIcon items={[makeCreation("1", "notebook", "amber"), makeCreation("2", "outil", "prussian")]} />,
    );
    expect(twoHtml.match(/class="sf-sheet sf-s\d"/g)).toEqual(['class="sf-sheet sf-s1"', 'class="sf-sheet sf-s2"']);
    expect(badgeText(twoHtml)).toBe("2");

    const fourHtml = renderToStaticMarkup(
      <SavedFolderIcon
        items={[
          makeCreation("1", "notebook", "amber"),
          makeCreation("2", "outil", "prussian"),
          makeCreation("3", "dev", "forest"),
          makeCreation("4", "workspace", "terra"),
        ]}
      />,
    );
    expect(fourHtml.match(/class="sf-sheet sf-s\d"/g)).toEqual([
      'class="sf-sheet sf-s1"',
      'class="sf-sheet sf-s3"',
      'class="sf-sheet sf-s2"',
    ]);
    expect(badgeText(fourHtml)).toBe("4");
  });

  it("prefixes SVG IDs uniquely across sibling instances", () => {
    const html = renderToStaticMarkup(
      <div>
        <SavedFolderIcon items={[makeCreation("a", "notebook", "amber")]} />
        <SavedFolderIcon items={[makeCreation("b", "outil", "prussian")]} />
      </div>,
    );
    const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), (m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
