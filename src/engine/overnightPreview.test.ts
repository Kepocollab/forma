import { describe, expect, it } from "vitest";
import { buildDayProgram } from "@/day/program";
import { previewOf } from "./homePreview";
import { utilityDetails } from "./utilitySummary";

const view = (prompt:string) => {
  const { initialState:state, code, title }=buildDayProgram(prompt)!;
  const saved={id:"overnight",scenarioId:"day",code,title,state,localOnly:true,patchCount:0,updatedAt:1};
  return { preview:previewOf(saved,"fr",new Date(2026,11,31,22)), details:utilityDetails(saved)! };
};

describe("A midnight crossing does not create fictitious margins on return",()=>{
  it("uses a finish, never a progress ratio or deadline when neither was given",()=>{
    const {preview,details}=view("2026-12-31. Départ à 23h30. Nettoyage 25 min puis séchage 40 min.");
    expect(preview.chart).toBeUndefined();
    expect([preview.primary,preview.secondary].join(" ")).toMatch(/00:35/);
    expect(details.has("Limite")).toBe(false);
    expect(details.get("Début")).toBe("23:30");
  });
  it("preserves tomorrow's marker in details and the denominator in the index",()=>{
    const {preview,details}=view("2026-12-31. Début à 23h40. Finir avant 1h10 le lendemain. Tissage 32 min, étiquetage 18 min. Appel à 23h55 pour 25 min.");
    expect(details.get("Limite")).toBe("01:10+1");
    expect(details.get("Indisponible 1")).toBe("23:55–00:20+1");
    expect(preview.chart).toMatchObject({type:"day",used:50/65});
  });
});
