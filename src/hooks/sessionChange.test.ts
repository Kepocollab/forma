import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchAction, type FormaActionEvent } from "./sessionHelpers";
import { ChangeDesk } from "./sessionChange";
import { createSessionHarness } from "./sessionTestHarness";
import { workspaceIdForScenario } from "@/engine/workspaceStore";
import { toLiveStatus } from "@/engine/liveShared";

const program = 'root = Surface([head, offer])\nhead = SurfaceHeader("Matières")\noffer = ActionButton("Suite", "primary", @ToAssistant("hidden-193"))';
const owner = { id:"a", scenarioId:"live", title:"name-507", note:"note-825", code:program, state:{$tag:"private-432"},
  patchCount:1, updatedAt:3, viaAi:true };
const route = { source:"env", origin:"https://api.thesys.dev", provider:"openui-gateway", model:"local-fixture", revision:"0192abcd0192abcd0192abcd0192abcd" } as const;
const status = toLiveStatus({ ...route, available:true, models:[route.model], reviewedRoute:route, supportsApprovedVariant:true, supportsApprovedEdit:true })!;
const key = "Raccourcis le titre.";
afterEach(() => vi.unstubAllGlobals());

describe("proposals are not instructions from the person",()=>{
  it.each([
    {type:"continue_conversation",humanFriendlyMessage:"secret",params:{}},
    {type:"continue_conversation",humanFriendlyMessage:"secret",params:{context:{scenario:"__proto__"}}},
    {type:"PatchSurface",params:{label:"secret",patchId:"chosen-id"}},
    {type:"PatchSurface",params:{label:"secret",patchId:"rent-stress"}},
  ])("reveals an untrusted action without launching anything (%#)",event=>{
    const applyPatch=vi.fn(),runSurface=vi.fn(),prepare=vi.fn();
    dispatchAction(event as FormaActionEvent,{applyPatch,runSurface,prepare,notify:vi.fn(),workspace:owner});
    expect(applyPatch).not.toHaveBeenCalled();
    expect(runSurface).not.toHaveBeenCalled();
    expect(prepare).toHaveBeenCalledWith("secret",event.type==="PatchSurface" ? "edit" : "new");
  });
  it("keeps a built-in continuation entirely on this device",()=>{
    const runSurface=vi.fn(),prepare=vi.fn();
    dispatchAction({type:"continue_conversation",humanFriendlyMessage:"private",params:{context:{scenario:"allocation"}}} as FormaActionEvent,
      {runSurface,prepare,applyPatch:vi.fn(),notify:vi.fn(),workspace:{...owner,id:workspaceIdForScenario("savings"),scenarioId:"savings"}});
    expect(prepare).not.toHaveBeenCalled();
    expect(runSurface).toHaveBeenCalledWith({scenarioId:"allocation",instantStarter:true,localOnly:true,pushHistory:true});
  });
  it("never silently sends a local-only workspace to a live route",async()=>{
    const h=createSessionHarness();
    const fetch=vi.fn().mockRejectedValue(new Error("No provider"));
    vi.stubGlobal("fetch",fetch);
    h.ctx.mode.current="live"; h.upsert({...owner, localOnly:true}); h.select(owner.id);
    await h.actions.runPatch("refine-in-place","Label",key);
    expect(fetch).not.toHaveBeenCalled();
    expect(h.registry.get(owner.id)).toMatchObject({ viaAi: false, phase: "error" });
  });
});

describe("one approval for one known base",()=>{
  it("excludes state, note, local name, hidden action and untrusted or changed source",()=>{
    const desk=new ChangeDesk();
    expect(desk.review(owner,status,key,"edit").program).toBeUndefined();
    desk.received(owner.id,owner.code,status);
    const sheet=desk.review(owner,status,key,"edit");
    expect(sheet.program).toContain("Matières");
    expect(sheet.program).not.toMatch(/hidden-193|private-432|name-507|note-825/);
    expect(desk.review({...owner,localOnly:true},status,key,"edit").program).toBeUndefined();
    expect(desk.review({...owner,code:program+"\n$x = 1"},status,key,"edit").program).toBeUndefined();
    expect(desk.review(owner,{...status},key,"edit").program).toBeUndefined();
    expect(desk.review(owner,status,key,"new").program).toBeUndefined();
    desk.forget(owner.id);
    expect(desk.review(owner,status,key,"edit").program).toBeUndefined();
  });
  it("does not give a later version the original permission, including after undo",()=>{
    const desk=new ChangeDesk();
    const next={...owner,code:program+'\n$extra = 12',patchCount:2};
    desk.received(owner.id,owner.code,status);
    expect(desk.review(next,status,key,"edit").program).toBeUndefined();
    const first=desk.review(owner,status,key,"edit");
    desk.forget(owner.id);
    expect(desk.review(next,status,key,"edit").program).toBeUndefined();
    expect(desk.review(next,{...status},key,"edit").program).toBeUndefined();
    expect(desk.approve(first,owner,status,key,"edit")).toBeUndefined();
    expect(desk.review(owner,status,key,"edit").program).toBeUndefined();
  });
  it("rejects a stale approval, wrong owner, lock, or local replacement",()=>{
    const desk=new ChangeDesk();
    desk.received(owner.id,owner.code,status);
    const sheet=desk.review(owner,status,key,"edit");
    for(const modified of [{...owner,id:"b"},{...owner,patchCount:2},{...owner,code:"another"},{...owner,status:"locked" as const}]) {
      expect(desk.approve(sheet,modified,status,key,"edit")).toBeUndefined();
    }
    expect(desk.approve(sheet,owner,{...status},key,"edit")).toBeUndefined();
    expect(desk.approve(sheet,owner,status,key,"edit")).toEqual({kind:"edit", instruction:key, program:sheet.program, route});
    expect(desk.approve(sheet,owner,status,key,"edit")).toBeUndefined();
  });
  it("adding another tool needs the phrase only, even when no trusted base is available",()=>{
    const desk=new ChangeDesk();
    const sheet=desk.review(owner,status,key,"edit");
    expect(desk.approve(sheet,owner,status,key,"edit")).toBeUndefined();
    expect(desk.approve(sheet,owner,status,key,"add")).toEqual({kind:"add", instruction:key, route});
  });
});

describe("only visible, inert statements are candidates for review",()=>{
  function shown(code:string) {
    const desk=new ChangeDesk();
    desk.received(owner.id,code,status);
    return desk.review({...owner,code},status,key,"edit").program;
  }
  it("never carries action-only values, even through a referenced command, or unrendered prompts",()=>{
    const source=[
      'root = Surface([head, grid, commands])',
      'head = SurfaceHeader("Matériel")',
      'commands = ActionStrip([click])',
      'click = ActionButton("CACHÉ-600", "secondary", hidden)',
      'hidden = @ToAssistant($message)',
      '$message = "INVISIBLE-801"',
      'unused = SurfaceHeader("INVISIBLE-222")',
      'grid = ChecklistBoard("À faire", [row])',
      'row = CheckItem("work", "Serrer", $flag)',
      '$flag = false',
    ].join("\n");
    const page=shown(source);
    expect(page).toContain('head = SurfaceHeader("Matériel")');
    expect(page).toContain('row = CheckItem("work", "Serrer", $flag)');
    expect(page).toContain('$flag = false');
    expect(page).toContain('commands = null');
    expect(page).not.toMatch(/INVISIBLE|ToAssistant|CACHÉ|ActionButton|ActionStrip|\$message|hidden|unused/u);
  });
  it.each([
    ['shared = {name:"Lin",type:"continue_conversation",context:{message:"SENTINEL-720"}}',
     'head = SurfaceHeader(shared.name)', 'command = ActionButton("Suite","primary",shared)'],
    ['memo = "SENTINEL-720"', 'shared = {name:"Lin",note:memo}',
     'head = SurfaceHeader(shared.name)', 'command = ActionButton("Suite","primary",{type:"continue_conversation",context:shared})'],
    ['memo = "SENTINEL-720"', 'shared = {name:"Lin",note:memo}',
     'head = SurfaceHeader(shared.name)', 'command = ActionStrip([child])', 'child = ActionButton("Suite","primary",@ToAssistant(memo))'],
  ].map(lines=>({lines})))("never carries an indirect action parameter alongside a visible field %#",({lines})=>{
    const source=['root = Surface([head, tool, command])',
      'tool = DayMeasure("Délais",$days,12,"fr")', '$days = 2', ...lines].join("\n");
    expect(shown(source) ?? "").not.toMatch(/SENTINEL|continue_conversation|context/u);
  });
  it("omits a note the item renderer deliberately does not show",()=>{
    const source=['root = Surface([head, grid])', 'head = SurfaceHeader("Coton")',
      'grid = ChecklistBoard("À faire", [row])',
      'row = CheckItem("work", "Serrer", $flag, "SENTINEL-482 : ce texte de plus de 40 caractères ne sera pas visible")',
      '$flag = false'].join("\n");
    expect(shown(source) ?? "").not.toContain("SENTINEL");
  });
  it("preserves normal measured readouts in a reference proposal",()=>{
    const source=['root = Surface([head, price])', 'head = SurfaceHeader("Coton")',
      'price = MetricTile("Total", @FormatCurrency($cost))', '$cost = 11'].join("\n");
    expect(shown(source)).toContain("@FormatCurrency($cost)");
  });
  it("an action wrapped inline under the root is not safe to send as a reference",()=>{
    expect(shown('root = Surface([head, ActionStrip([button])])\nhead = SurfaceHeader("Coton")\nbutton = ActionButton("Texte masqué", "primary", cmd)\ncmd = @ToAssistant("Secret")')).toBeUndefined();
  });
  it("never makes a visually misleading version eligible for a handoff",()=>{
    expect(shown(program.replace("Matières","Reçu\u202eUos"))).toBeUndefined();
  });
});
