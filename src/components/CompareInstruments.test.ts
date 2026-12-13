import { describe, expect, it } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { compareForDisplay } from "./CompareInstruments";

const code = [
  "root = Surface([room, funds, lead])",
  '$layout = "{}"', '$moves = "{}"', '$days = 3', '$ticks = "{}"',
  'room = SpatialBoard("Atelier", 8, 6, [{id:"p", label:"Presse", w:null, h:null, kind:"object"}], $layout, "fr")',
  'funds = EnvelopeBoard("Budget", [{id:"x", label:"Papier", amount:120, group:"À faire"}], ["À faire","Payé"], "€", $moves, "fr", 900)',
  'lead = DayMeasure("Délai", $days, 30, "fr", [{id:"r", label:"Réception", daysBefore:4}], $ticks)',
].join("\n");
const layout = (x:number) => JSON.stringify({ pieces:{ p:{ x,y:3,w:null,h:null,placed:true } } });
const a:SavedWorkspace = { id:"a", scenarioId:"live", title:"Atelier", patchCount:0, updatedAt:1,code,
  state:{ $layout:layout(2),$days:3,$moves:"{}",$ticks:"{}" } };
function variant(state:Record<string,unknown>, source = code) {
  return { ...a, id:"b", title:"Atelier (Plan B)", state:{ ...a.state,...state }, code:source };
}
describe("Human-readable comparisons of composed spaces", () => {
  it("compares balances in cents and only promises positions stayed put when they did", () => {
    const $moves = JSON.stringify({ amounts:{ x:140.5 }, moves:{ x:"Payé" } });
    const data = compareForDisplay(a,variant({ $moves }),true);
    expect(data?.summary).toContain("−20,50");
    expect(data?.summary).toContain("positions inchangées");
    expect(data?.rows).toContainEqual({ label:"Papier · groupe",left:"À faire",right:"Payé",differs:true });
    expect(JSON.stringify(data?.rows)).not.toMatch(/pieces|amounts|moves/i);
    const changed = compareForDisplay(a,variant({ $moves,$layout:layout(5) }),true);
    expect(changed?.summary).not.toContain("inchangées");
    expect(changed?.rows).toContainEqual({ label:"Presse",left:"x 2 · y 3 m",right:"x 5 · y 3 m",differs:true });
  });
  it("never subtracts amounts in different currencies or turns an unknown quote into zero", () => {
    const $moves = JSON.stringify({ amounts:{ x:140 } });
    const usd = compareForDisplay(a,variant({ $moves },code.replace('"€"','"$"')),false);
    expect(usd?.tools).toBe(true);
    expect(usd?.summary).not.toMatch(/remaining|unchanged/);
    const partial = compareForDisplay(a,variant({$moves:JSON.stringify({amounts:{x:null}})}),true);
    expect(partial?.summary).not.toContain("de marge");
    expect(partial?.rows.find(row=> row.label==="Papier")?.right).toBe("À préciser");
  });
  it("compares consequences as well as edited values and keeps the decision note readable", () => {
    const b = { ...variant({ $ticks:'{"r":true}' }), note:"Réception confirmée" };
    const data = compareForDisplay(a,b,true);
    expect(data?.rows).toContainEqual({label:"Réception", left:"1 j de retard",right:"Fait",differs:true});
    expect(data?.rows).toContainEqual({label:"Note de décision",left:"—",right:b.note,differs:true});
  });
});
