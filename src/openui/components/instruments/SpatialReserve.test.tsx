import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormaHostContext } from "../../hostContext";
import { formaLibrary } from "../../library";
import { collisions, movePiece, readLayout, staged } from "./spatialModel";

const items = [
  { id: "a", label: "Alpha", w: null, h: null, kind: "object" },
  { id: "b", label: "Beta", w: 1, h: 2, kind: "object" },
  { id: "d", label: "Delta", w: null, h: null, kind: "object" },
  { id: "w", label: "Paroi", w: 3, h: .15, kind: "wall" },
  { id: "t", label: "Socle", w: null, h: null, kind: "fixture" },
];
const host = { readOnly: false, run: null, progress: null, workspaceId: "test", stop() {}, regenerate() {} };
function render(layout: object, readOnly = false, lang = "fr") {
  const code = [
    "root = Surface([room])",
    'room = SpatialBoard("Atelier", 8, 6, ' + JSON.stringify(items) + ", " + JSON.stringify(JSON.stringify(layout)) + ', "' + lang + '")',
  ].join("\n");
  return renderToStaticMarkup(
    <FormaHostContext.Provider value={{ ...host, readOnly }}>
      <Renderer response={code} library={formaLibrary} publishObservability={false}/>
    </FormaHostContext.Provider>,
  );
}
describe("Spatial reserve, not a fictional arrangement", () => {
  it("shows a single possible location and keeps the others off the plan", () => {
    const html = render({selected:"d"});
    expect(html).toContain("0/3");
    expect(html).toContain("0/2");
    expect(html.match(/data-position="proposal"/g)).toHaveLength(1);
    expect(html.match(/data-position="reserve"/g)).toHaveLength(4);
    expect(html).not.toContain('data-position="placed"');
    expect(html).toContain("Format non renseigné");
  });

  it("shows confirmed items, preserves counts on reload and never writes when locked", () => {
    const initial = staged(items,{},8,6);
    const pieces = movePiece(movePiece(initial,"a",2,3,8,6),"w",2,3,8,6);
    expect(collisions(pieces)).toEqual([]);
    const saved = readLayout(JSON.stringify({pieces,selected:"w"}));
    const html = render(saved, true, "en");
    expect(html).toContain("1/3");
    expect(html).toContain("1/2");
    expect(html.match(/data-position="placed"/g)).toHaveLength(2);
    expect(html).not.toContain('data-position="proposal"');
    expect(html.match(/<(?:button|input)\b[^>]*>/g)?.every(tag => tag.includes("disabled"))).toBe(true);
    expect(saved.pieces.a).toMatchObject({w:null,h:null,placed:true});
  });

  it("renders editable X (m)/Y (m) position inputs, outer stage rulers, and zero verbose filler tips", () => {
    const html = render({}, false, "en");
    expect(html).toContain("X (m)");
    expect(html).toContain("Y (m)");
    expect(html).toContain("Width (m)");
    expect(html).toContain("Depth (m)");
    expect(html).toContain('class="fm-stage"');
    expect(html).not.toMatch(/Drag an item|Only measured items|Dashed lines show/);
  });
});
