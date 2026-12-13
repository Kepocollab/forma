import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Atlas } from "@/geography/cityAtlas";
import { readPlaces } from "@/geography/places";
import { PlaceThumbnail } from "./PlaceThumbnail";

const atlas: Atlas = {
  atlas: true, file: "Fictional atlas test", opened: 0, lines: [],
  land: [[[-8, 41], [4, 41], [4, 53], [-8, 53], [-8, 41]]],
  points: [
    { id: "a", index: 1, name: "Alpha", address: "Alpha", city: "", country: "A", xy: [-3, 43], origin: "Test", precision: "approximate" },
    { id: "b", index: 2, name: "Beta", address: "Beta", city: "Beta Region", country: "B", xy: [2, 49], origin: "Test", precision: "approximate" },
    { id: "c", index: 3, name: "Alpha", address: "Alpha", city: "", country: "C", xy: [-1, 45], origin: "Test", precision: "approximate" },
  ],
};

describe("map thumbnail", () => {
  it("projects supplied city centres and never connects those marks as a route", () => {
    const places = readPlaces(["Alpha, A", "Beta", "Rue des Tests"], "");
    const html = renderToStaticMarkup(<PlaceThumbnail places={places} atlas={atlas} fr />);
    expect(html).toContain('data-testid="place-thumb-map"');
    expect(html).toContain("<path");
    expect(html.match(/<circle\b/g)).toHaveLength(2);
    expect(html).toContain("Centres indicatifs");
    expect(html).not.toMatch(/distance|trajet|kilom[èe]tres|<image\b|<img\b|<polyline\b|<a\b/i);
  });

  it("shows a real list to locate rather than pins, borders or world geography for uncertain names", () => {
    const places = readPlaces(["Alpha", "Rue des Tests"], "");
    const html = renderToStaticMarkup(<PlaceThumbnail places={places} atlas={atlas} fr />);
    expect(html).toContain('data-testid="place-thumb-list"');
    expect(html).toContain("À localiser");
    expect(html).toContain("Alpha");
    expect(html).toContain("Rue des Tests");
    expect(html).not.toContain("<svg");
  });
});
