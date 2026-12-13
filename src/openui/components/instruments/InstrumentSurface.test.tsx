import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Renderer } from "@openuidev/react-lang";
import { parseFormaProgram } from "@/engine/openuiParser";
import { formaLibrary } from "../../library";
import { FormaHostContext } from "../../hostContext";
import { groupPieces, movePiece, readLayout, staged } from "./spatialModel";

const program = [
  "root = Surface([room, funds, lead])",
  '$layout = "{}"', '$moves = "{}"', '$days = 3', '$ticks = "{}"',
  'room = SpatialBoard("Atelier", 8, 6, [{id:"p", label:"Pièce", w:null, h:null, kind:"object"}], $layout, "fr")',
  'funds = EnvelopeBoard("Budget", [{id:"x", label:"Pièce", amount:null, group:"À faire"}], ["À faire","Payé"], "€", $moves, "fr", 900)',
  'lead = DayMeasure("Délai", $days, 30, "fr", [{id:"r", label:"Réception", daysBefore:4}], $ticks)',
].join("\n");
describe("OpenUI tools distinguish missing values from zero", () => {
  it("allows explicit nulls, never treats an unknown cost as zero", () => {
    const {meta}=parseFormaProgram(program);
    expect(meta.errors).toEqual([]);
    const html = renderToStaticMarkup(<Renderer response={program} library={formaLibrary}/>);
    expect(html).toContain("Format non renseigné");
    expect(html).toContain("Budget incomplet");
    expect(html).toContain("data-testid=\"milestone-r\"");
  });
  it("does not make the saved tool editable when locked", () => {
    const host={workspaceId:"locked", readOnly:true, run:null, progress:null,stop(){},regenerate(){}};
    const html=renderToStaticMarkup(<FormaHostContext.Provider value={host}>
      <Renderer response={program} library={formaLibrary}/></FormaHostContext.Provider>);
    expect(html).toContain("spatial-item-p");
    expect(html.match(/<(?:button|input)\b[^>]*>/g)?.every(tag=>tag.includes("disabled"))).toBe(true);
  });
  it("saves relationships and never fabricates a measured or confirmed item", () => {
    const items=["p","q"].map(id=>({id,label:id,kind:"object",w:null,h:null}));
    const positions=staged(items,{},8,6);
    expect(positions.p).toMatchObject({w:null,h:null,placed:false});
    const group=groupPieces(positions,"p","q");
    const placed=movePiece(group,"q",6,2,8,6);
    expect(placed.p).toMatchObject({group:"p",placed:true,y:2});
    const restored=readLayout(JSON.stringify({pieces:placed}));
    const unlinked=groupPieces(restored.pieces,"p");
    expect(movePiece(unlinked,"p",4,4,8,6).q).toMatchObject({placed:true,x:6,y:2});
  });
});
