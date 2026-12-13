import { afterEach, describe, expect, it, vi } from "vitest";
import { toLiveStatus } from "@/engine/liveShared";
import { changedBinding } from "./sessionRunSafety";
import { ChangeDesk } from "./sessionChange";
import { arrange, edit, fixtureGateway, id, lines } from "./visibleEditFixture";

const route={source:"env",origin:"https://api.thesys.dev",provider:"openui-gateway",model:"local-fixture",
  revision:"0192abcd0192abcd0192abcd0192abcd"} as const;
const status=toLiveStatus({...route,available:true,models:[route.model],reviewedRoute:route,
  supportsApprovedVariant:true,supportsApprovedEdit:true})!;
const message="Rends cet écran plus lisible.";
const header='heading = SurfaceHeader("Teinture à la main")';
const before=lines('root = Surface([heading, choices, list])',
  'heading = SurfaceHeader("Jardin tinctorial")',
  'choices = ControlPanel("Cuve", [dye, amount])',
  'dye = SliderControl("dye", "Dose", $dose, 0, 100, 1, "", "mL")',
  'amount = SliderControl("vat", "Eau", $water, 0, 500, 1, "", "mL")',
  'list = ChecklistBoard("Précautions", [row])',
  'row = CheckItem("pot", "Protéger la table", $done)',
  "$dose = 10", "$water = 100", "$done = false");
const state={$dose:31,$water:320,$done:true};
const hidden='{type:"continue_conversation",context:{message:"UNSEEN-216"}}';
afterEach(()=>vi.unstubAllGlobals());

describe("a cosmetic edit can never reset a personal setting",()=>{
  it.each([message,"Renomme le titre en Teinture à la main."])("keeps prior values on a repeated initial declaration: %s",async request=>{
    const h=arrange(before,state);
    const service=fixtureGateway(lines(header,"$dose = 10","$done = false","$water = 100"));
    await edit(h,"Lisibilité",request);
    expect(h.find(id)?.code).toContain(header);
    expect(h.find(id)?.state).toEqual(state);
    h.select(id);
    expect(h.ctx.liveState.current).toEqual(state);
    expect(service).toHaveBeenCalledOnce();
  });
  it.each(["$dose = 40","$water = 95"])("rejects an unrelated replacement %s",async binding=>{
    const h=arrange(before,state);
    fixtureGateway(lines(header,binding));
    await edit(h,"Lisibilité",message);
    expect(h.find(id)?.state).toEqual(state);
    expect(h.find(id)?.code).toBe(before);
    expect(h.registry.get(id)?.phase).toBe("error");
  });
  it.each([10,25])("explicit mL setting of %d may change one value, even back to the original",async amount=>{
    const h=arrange(before,state);
    const service=fixtureGateway(lines("$dose = "+amount,"$water = 100","$done = false"));
    await edit(h,"Dose","Mets la dose à "+amount+" mL.");
    expect(h.find(id)?.state).toEqual({...state,$dose:amount});
    expect(h.registry.get(id)?.phase).toBe("done");
    expect(service).toHaveBeenCalledOnce();
  });
  it("checks the real local value, not the echoed default, against new bounds",async()=>{
    const h=arrange(before,state);
    fixtureGateway(lines(header,'dye = SliderControl("dye", "Dose", $dose, 0, 12, 1, "", "mL")',"$dose = 10"));
    await edit(h,"Lisibilité",message);
    expect(h.find(id)?.code).toBe(before);
    expect(h.find(id)?.state).toEqual(state);
  });
});

describe("an action is not text to forward or a new interaction to insert",()=>{
  it.each([
    'SurfaceHeader("Jardin", null, "Go", '+hidden+')',
    'TableRow("row", ["Tissu"], null, '+hidden+')',
    'OptionRow("a","A",[],null,null,null,null,'+hidden+')',
    'MatrixCandidate("a","A",[],null,null,null,null,'+hidden+')',
  ])("does not disclose an object passed to an action port: %#",control=>{
    const code=lines('root = Surface([header, tool])','header = '+control,'tool = DayMeasure("Délais",$days,10,"fr")','$days = 4');
    const workspace={id,code,viaAi:true,scenarioId:"live",title:"Démonstration",updatedAt:1,patchCount:0,state:{}};
    const desk=new ChangeDesk();
    desk.received(id,code,status);
    const program=desk.review(workspace,status,message,"edit").program;
    expect(program).toContain("DayMeasure");
    expect(program).not.toMatch(/UNSEEN-216|continue_conversation|context/u);
  });
  it("reads actual state declarations, not text resembling a setting inside user copy",()=>{
    expect(changedBinding(before,'heading = SurfaceHeader("Filature\n$dose = 10\nTeinture")')).toEqual({});
    expect(changedBinding(before,"$dose = 10\n$water = 100")).toEqual({$dose:10,$water:100});
  });
  it("cannot surface a statement outside the reviewed declaration graph",async()=>{
    const h=arrange(lines(before.replace("choices, list]","choices, list, action]"),
      'old = "SENTINEL-441"', 'action = ActionButton("Aide","primary",@ToAssistant(old))'),state);
    fixtureGateway('heading = SurfaceHeader(old)');
    await edit(h,"Lisibilité",message);
    expect(h.find(id)?.code).not.toContain('heading = SurfaceHeader(old)');
    expect(h.registry.get(id)?.phase).toBe("error");
  });
  it("does not introduce a new object action in a reply",async()=>{
    const h=arrange(before,state);
    fixtureGateway('heading = SurfaceHeader("Jardin", null, "Go", '+hidden+')');
    await edit(h,"Lisibilité",message);
    expect(h.find(id)?.code).toBe(before);
    expect(h.registry.get(id)?.phase).toBe("error");
  });
});
