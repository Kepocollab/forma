import { describe, expect, it } from "vitest";
import { canShareSelection, type ConsentScope } from "./consentOwnership";
import { dockIntent } from "@/components/dock/dockIntent";

const route={ origin:"https://api.thesys.dev", provider:"openui-gateway", model:"test-local", source:"env", revision:"0192abcd0192abcd0192abcd0192abcd" } as const;
const initial: ConsentScope = {
  owner: "home", mode: "live", status: { available:true, provider:route.provider, model:route.model, models:[route.model], source:route.source, reviewedRoute:route,supportsApprovedVariant:true },
  sources: [], excerpts: [],
};
describe("a private selection belongs only to the same context and destination",()=>{
  it("accepts an unchanged confirmation, without depending on UI renders",()=>{
    expect(canShareSelection(initial, {...initial})).toBe(true);
  });
  it.each([
    {owner:"another"}, {sources:[]}, {excerpts:[]}, {mode:"instant" as const},
    {status:{...initial.status,provider:"openai-compatible" as const}},
    {status:{...initial.status,model:"unseen"}},
    {status:{...initial.status}},
  ])("closes on a change of workspace, settings or input (%#)",change=>{
    expect(canShareSelection(initial,{...initial,...change})).toBe(false);
  });
  it("keeps ordinary generation but refuses a private share through an older server",()=>{
    for (const removal of [{supportsApprovedVariant:undefined},{reviewedRoute:undefined},{model:"other"},{source:"browser" as const}]) {
      const scope={...initial,status:{...initial.status,...removal}};
      expect(canShareSelection(scope,scope)).toBe(false);
    }
  });
  it("does not imply a gateway is ready when no destination is configured",()=>{
    const empty={...initial,status:{...initial.status,provider:"none" as const,available:false}};
    expect(canShareSelection(empty,empty)).toBe(false);
  });
});
describe("the map's action is not an invitation to send places to a provider",()=>{
  it.each(["PlaceBoard(", "PlaceBoard ("])("identifies %s from a declaration", component=>{
    const code='root = Surface([map])\nmap = '+component+'["City"], "fr", $sites)';
    expect(dockIntent(code,"fr","live").label).toBe("Modifier les lieux");
    expect(dockIntent(code,"en","instant").hint).toMatch(/place/i);
  });
  it("does not intercept a mention of a place component in a heading",()=>{
    expect(dockIntent('title = SurfaceHeader("PlaceBoard(")',"fr","live").label).toBe("Ajuster");
    expect(dockIntent('title = SurfaceHeader("PlaceBoard(")',"en","live").label).toBe("Refine");
  });
});
