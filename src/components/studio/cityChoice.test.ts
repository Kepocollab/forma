import { describe, expect, it } from "vitest";
import type { Atlas } from "@/geography/cityAtlas";
import { readPlaces } from "@/geography/places";
import { activeCentre, cityToConfirm, requestCityChoice, takeCityChoice } from "./cityChoice";

const atlas:Atlas = {
  atlas:true, file:"Test", opened:0, lines:[], land:[],
  points:["Lille","Alfa","Alfa","Beta","Beta"].map((name, i)=>({
    id:String(i),index:i,name,address:name,city:"Test",country:"Region "+i,
    xy:[i,i],origin:"Test",precision:"approximate" as const,
  })),
};
const state=readPlaces(["Lille","Alfa","Beta"],"");
describe("return to a choice without silently choosing",()=>{
  it("only names actual uncertainty in the bundled public atlas",()=>{
    expect(cityToConfirm(state,null)).toBeUndefined();
    expect(cityToConfirm(readPlaces(["Lille","Private House"],""),atlas)).toBeUndefined();
    expect(cityToConfirm(state,atlas)).toMatchObject({id:"p2",label:"Alfa",count:2});
    expect(cityToConfirm({...state,selected:"p3"},atlas)).toMatchObject({label:"Beta"});
  });
  it("does not borrow the last selected marker to identify an unresolved place",()=>{
    expect(activeCentre({...state,selected:"p2"},atlas,true)).toBeUndefined();
    expect(activeCentre(state,null,true)).toBeUndefined();
    expect(activeCentre(state,atlas,true)).toBe("Lille, Region 0");
  });
  it("points once at the chosen group only, even with two maps",()=>{
    const choice=cityToConfirm(state,atlas)!;
    requestCityChoice("ws","map",choice);
    expect(takeCityChoice("other","map",choice)).toBe(false);
    expect(takeCityChoice("ws","second",choice)).toBe(false);
    expect(takeCityChoice("ws","map",choice)).toBe(true);
    expect(takeCityChoice("ws","map",choice)).toBe(false);
  });
  it("retires a changed or cancelled request, even when counts match",()=>{
    const choice=cityToConfirm(state,atlas)!;
    for (const stale of [{...choice,id:"p3"},{...choice,label:"Beta"},{...choice,revision:1},
      {...choice,identity:"different"},undefined]) {
      requestCityChoice("ws","map",choice);
      expect(takeCityChoice("ws","map",stale)).toBe(false);
      expect(takeCityChoice("ws","map",choice)).toBe(false);
    }
    requestCityChoice("ws","map",choice);
    requestCityChoice("ws");
    expect(takeCityChoice("ws","map",choice)).toBe(false);
  });
});
