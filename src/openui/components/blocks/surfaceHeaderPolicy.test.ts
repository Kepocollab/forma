import { Renderer } from "@openuidev/react-lang";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FormaHostContext } from "../../hostContext";
import { formaLibrary } from "../../library";
import type { ElementNode } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { hasSurfaceTool, proveRedundantHeader, visibleSurfaceChildren } from "./surfaceHeaderPolicy";

const BODY='deck = ReviewDeck("Impression",[{question:"Support ?",answer:"Papier"}], $deck, "fr")';
const HEADER='head = SurfaceHeader("Impression")';
const ROOT="root = Surface([head, deck])";
const program=(header=HEADER,body=BODY,root=ROOT)=>[root,header,body,'$deck = "{}"'].join("\n");
const hit=(id:string,typeName:string,props:Record<string,unknown>,partial=false):ElementNode=>({type:"element",typeName,statementId:id,props,partial});
const header=hit("head","SurfaceHeader",{title:"Impression"});
const deck=hit("deck","ReviewDeck",{title:"Impression"});

describe("A single drawn tool owns its repeated title",()=>{
  it("omits only the empty duplicate wrapper without rewriting the deck or remount key",()=>{
    const proof=proveRedundantHeader(program());
    expect(proof).toMatchObject({headerId:"head",toolId:"deck",toolType:"ReviewDeck"});
    const shown=visibleSurfaceChildren([header,deck],proof);
    expect(shown).toEqual([deck]);
    expect(shown[0]).toBe(deck);
  });

  it("matches case, spacing and composed Unicode, not titles that merely resemble each other",()=>{
    const accented=BODY.replace("Impression","Méthode de tirage");
    expect(proveRedundantHeader(program('head = SurfaceHeader("  ME\u0301THODE   DE TIRAGE ")',accented))).toBeDefined();
    expect(proveRedundantHeader(program('head = SurfaceHeader("Methode de tirage")',accented))).toBeUndefined();
    expect(proveRedundantHeader(program('head = SurfaceHeader("Impression !")'))).toBeUndefined();
  });

  it("keeps counters, context, actions, and anything that might refer to a source",()=>{
    for(const suffix of [', "2 cartes"',', "Impression"',', null, "Exporter"',', null, null, @CopySummary("Impression","…")',', $note']) {
      expect(proveRedundantHeader(program('head = SurfaceHeader("Impression"'+suffix+')'))).toBeUndefined();
    }
    expect(proveRedundantHeader(program('head = SurfaceHeader("Impression", null, "", null)'))).toBeDefined();
  });

  it("never assumes a heading rendered by an unnamed, conditional, dynamically titled or unrecognised tool",()=>{
    expect(proveRedundantHeader(program(HEADER,BODY.replace('"Impression"','$title')))).toBeUndefined();
    expect(proveRedundantHeader(program('head = SurfaceHeader($title)'))).toBeUndefined();
    expect(proveRedundantHeader(program(HEADER,'deck = ProjectionChart("Impression",[1,2])'))).toBeUndefined();
    expect(proveRedundantHeader(program(HEADER,BODY,'root = Surface([head, ReviewDeck("Impression",[], $deck, "fr")])'))).toBeUndefined();
    expect(proveRedundantHeader(program(HEADER,BODY,'root = Surface([head, head])'))).toBeUndefined();
  });

  it("does not hide a title until both actual children agree and the tool is complete",()=>{
    const proof=proveRedundantHeader(program());
    expect(visibleSurfaceChildren([header],proof)).toEqual([header]);
    const partial=hit("deck","ReviewDeck",{title:"Impression"},true);
    expect(visibleSurfaceChildren([header,partial],proof)).toEqual([header,partial]);
    const changed=hit("deck","ReviewDeck",{title:"Révision"});
    expect(visibleSurfaceChildren([header,changed],proof)).toEqual([header,changed]);
    const action=hit("head","SurfaceHeader",{title:"Impression",onPress:{steps:[]}});
    expect(visibleSurfaceChildren([action,deck],proof)).toEqual([action,deck]);
    expect(visibleSurfaceChildren([deck,header],proof)).toEqual([deck,header]);
    expect(proveRedundantHeader(program(HEADER,BODY.slice(0,-1)))).toBeUndefined();
  });

  it("keeps the current geometry if a control has already appeared under its header",()=>{
    expect(hasSurfaceTool([header])).toBe(false);
    expect(hasSurfaceTool([header,deck])).toBe(true);
    const open=[header,deck];
    expect(visibleSurfaceChildren(open,proveRedundantHeader(program()),true)).toBe(open);
  });
});

const TABLE='measurements = DataTable("Mesures au banc", ["Nom", "Durée (s)"], [sample])';
const ROW='sample = TableRow("sample-a", ["Lierre", "18"])';
const MULTI="root = Surface([head, deck, measurements])";
const table=hit("measurements","DataTable",{title:"Mesures au banc"});

describe("First instrument and its title during a progressive multi-tool surface",()=>{
  it("proves the first pair from the real root while the named successor is not ready",()=>{
    const pending=program(HEADER,BODY,MULTI);
    const proof=proveRedundantHeader(pending);
    expect(proof).toBeDefined();
    expect(visibleSurfaceChildren([header,deck],proof)).toEqual([deck]);
    expect(proveRedundantHeader(pending+"\nmeasurements = DataTable(")).toEqual(proof);
  });

  it("only removes the duplicate and retains each later tool and its identity after it arrives",()=>{
    const complete=[program(HEADER,BODY,MULTI),TABLE,ROW].join("\n");
    const proof=proveRedundantHeader(complete);
    const children=[header,deck,table];
    const visible=visibleSurfaceChildren(children,proof);
    expect(visible).toEqual([deck,table]);
    expect(visible[0]).toBe(deck);
    expect(visible[1]).toBe(table);
    const unexpected=[header,deck,hit("another","DataTable",{title:"Autre"})];
    expect(visibleSurfaceChildren(unexpected,proof)).toBe(unexpected);
    expect(visibleSurfaceChildren(children,proof,true)).toBe(children);
  });

  it("uses a direct checklist title only when it carries exactly the heading text",()=>{
    const source=['root = Surface([head,grid,commands])',HEADER,
      'grid = ChecklistBoard("Impression",[paper])', 'paper = CheckItem("a","Papier",$done)',
      '$done = false','commands = ActionStrip([go])'].join("\n");
    const checklist=hit("grid","ChecklistBoard",{title:"Impression"});
    const commands=hit("commands","ActionStrip",{});
    const shown=visibleSurfaceChildren([header,checklist,commands],proveRedundantHeader(source));
    expect(shown).toEqual([checklist,commands]);
    expect(proveRedundantHeader(source.replace(HEADER,'head = SurfaceHeader("Autre")'))).toBeUndefined();
    expect(proveRedundantHeader(source.replace(HEADER,'head = SurfaceHeader("Impression","Repère")'))).toBeUndefined();
    expect(proveRedundantHeader(source.replace('("Impression",[paper])','("Impression")'))).toBeUndefined();
  });
  it("allows a literal table heading to own its title, but never a distinct work-copy name",()=>{
    const book=[`root = Surface([head,measurements])`,
      'head = SurfaceHeader("Mesures au banc")',TABLE,ROW].join("\n");
    const equal=hit("head","SurfaceHeader",{title:"Mesures au banc"});
    expect(visibleSurfaceChildren([equal,table],proveRedundantHeader(book))).toEqual([table]);
    expect(proveRedundantHeader(book.replace('head = SurfaceHeader("Mesures au banc")',
      'head = SurfaceHeader("Copie de travail")'))).toBeUndefined();
  });

  it("still rejects incomplete roots, inline successors and duplicate child declarations",()=>{
    for(const root of [
      "root = Surface([head, deck, deck])",
      "root = Surface([head, deck, measurements",
      'root = Surface([head, deck, SurfaceHeader("Deuxième partie")])',
    ]) expect(proveRedundantHeader(program(HEADER,BODY,root))).toBeUndefined();
  });
});

const FRIEZE_TITLE="Frise du four";
const FRIEZE_HEAD='fTitle = SurfaceHeader("Frise du four")';
const FRIEZE_BOARD='kiln = TimelineBoard("Frise du four", $phase, [first,second])';
const FRIEZE_SOURCE=[
  "root = Surface([fTitle, kiln])",FRIEZE_HEAD,FRIEZE_BOARD,'$phase = "Cuisson"',"$done = true","$pending = false",
  'first = TimelineItem("a","Préparation","Peser l’argile","Week 1",$done)',
  'second = TimelineItem("b","Cuisson","Régler le four","Week 2",$pending)',
].join("\n");
const fTitle=hit("fTitle","SurfaceHeader",{title:FRIEZE_TITLE});
const fBoard=hit("kiln","TimelineBoard",{title:FRIEZE_TITLE,filter:"Cuisson",items:[]});

function timelineMarkup(code:string) {
  return renderToStaticMarkup(createElement(FormaHostContext.Provider,{value:{
    headerProof:proveRedundantHeader(code),workspaceId:"frieze-header-proof",lang:"fr",readOnly:false,
    run:null,progress:null,stop(){},regenerate(){},
  }},createElement(Renderer,{response:code,library:formaLibrary,isStreaming:false})));
}

describe("A complete and mounted timeline carries its own heading",()=>{
  it("renders one title in the real timeline while keeping actions and authored periods",()=>{
    const markup=timelineMarkup(FRIEZE_SOURCE);
    expect(markup.match(/>Frise du four<\/h[23]>/gu)).toHaveLength(1);
    expect(markup).not.toContain('data-openui-source="fTitle"');
    expect(markup).toContain('data-openui-source="kiln"');
    expect(markup).toContain('aria-label="Ajouter un jalon"');
    expect(markup).toContain("Cuisson"); // The active filter is applied after timeline registration in the browser.
    expect(markup).toContain("Week 2");
    expect(markup).toContain("Régler le four");
  });

  it("removes only the matching first heading while preserving a later title and its status",()=>{
    const source=FRIEZE_SOURCE.replace("[fTitle, kiln]","[fTitle, kiln, report, measurements]")
      + '\nreport = SurfaceHeader("Mesures", "À confirmer")\n'
      + 'measurements = DataTable("Mesures", ["Nom"], [])';
    const proof=proveRedundantHeader(source);
    expect(proof).toMatchObject({ headerId:"fTitle",toolId:"kiln",toolType:"TimelineBoard" });
    const report=hit("report","SurfaceHeader",{title:"Mesures",badge:"À confirmer"});
    const measurements=hit("measurements","DataTable",{title:"Mesures"});
    const children=[fTitle,fBoard,report,measurements];
    const shown=visibleSurfaceChildren(children,proof);
    expect(shown).toEqual([fBoard,report,measurements]);
    expect(shown[0]).toBe(fBoard);
    expect(fBoard.props.filter).toBe("Cuisson");
    expect(shown[1]).toBe(report);
    expect(visibleSurfaceChildren(children,proof,true)).toBe(children);
    const markup=timelineMarkup(source);
    expect(markup).toContain("À confirmer");
    expect(markup).not.toContain('data-openui-source="fTitle"');
    expect(markup).toContain('data-openui-source="report"');
  });

  it("retains useful metadata in the first heading, including a same-title badge or a real action",()=>{
    for (const heading of [
      'SurfaceHeader("Frise du four","3 périodes")',
      'SurfaceHeader("Frise du four","Frise du four")',
      'SurfaceHeader("Frise du four", null, "Copier", @CopySummary("Chronologie","Texte"))',
      'SurfaceHeader("Frise du four", $badge)',
      'SurfaceHeader("Cuissons et essais")',
    ]) {
      expect(proveRedundantHeader(FRIEZE_SOURCE.replace(FRIEZE_HEAD,"fTitle = "+heading))).toBeUndefined();
    }
    expect(timelineMarkup(FRIEZE_SOURCE.replace(FRIEZE_HEAD,'fTitle = SurfaceHeader("Frise du four","3 périodes")')))
      .toContain("3 périodes");
    const changed=hit("fTitle","SurfaceHeader",{title:FRIEZE_TITLE,badge:"3 périodes"});
    const tree=[changed,fBoard];
    expect(visibleSurfaceChildren(tree,proveRedundantHeader(FRIEZE_SOURCE))).toBe(tree);
  });

  it("waits for the complete identical mounted instrument and does not remove the first heading after a gesture",()=>{
    const proof=proveRedundantHeader(FRIEZE_SOURCE);
    expect(proof).toBeDefined();
    const only=[fTitle];
    expect(visibleSurfaceChildren(only,proof)).toBe(only);
    const partial=[fTitle,hit("kiln","TimelineBoard",fBoard.props,true)];
    expect(visibleSurfaceChildren(partial,proof)).toBe(partial);
    const unresolved=[fTitle,hit("kiln","TimelineBoard",{title:FRIEZE_TITLE,filter:"Cuisson"})];
    expect(visibleSurfaceChildren(unresolved,proof)).toBe(unresolved);
    const other=[fTitle,hit("another","TimelineBoard",fBoard.props)];
    expect(visibleSurfaceChildren(other,proof)).toBe(other);
    const changed=[fTitle,hit("kiln","TimelineBoard",{...fBoard.props,title:"Frise de séchage"})];
    expect(visibleSurfaceChildren(changed,proof)).toBe(changed);
    const mounted=[fTitle,fBoard];
    expect(visibleSurfaceChildren(mounted,proof,true)).toBe(mounted);
    const late=FRIEZE_SOURCE.replace("[fTitle, kiln]","[fTitle, kiln, later]")+"\nlater = DataTable(";
    expect(visibleSurfaceChildren([fTitle,fBoard],proveRedundantHeader(late))).toEqual([fBoard]);
  });

  it("does not infer a title from an unfinished or invalid board or a computed title",()=>{
    for (const shape of [
      'TimelineBoard("Frise du four", $phase, [first,second]',
      'TimelineBoard("Frise du four", $phase)',
      'TimelineBoard("Frise du four", $phase, "Rapport")',
      'TimelineBoard(null, $phase, [first,second])',
      'TimelineBoard($title, $phase, [first,second])',
    ]) expect(proveRedundantHeader(FRIEZE_SOURCE.replace(FRIEZE_BOARD,"kiln = "+shape))).toBeUndefined();
  });
});
