import { describe, expect, it } from "vitest";
import { buildApprovedRemotePayload, buildRemoteConsentRequest } from "../impact/privacyGate";
import { approvedContext } from "@/hooks/approvedContext";
import type { WorkspaceFact } from "./visibleFacts";
import { acceptFactSelection, snapshotFacts, factChanges } from "./factSelection";

const ws = {id:"ws-source", title:"Titre privé", state:{$x:"secret"}, code:"privateCode", updatedAt:9, scenarioId:"test",patchCount:3};
const first = {key:"0102030405060708",label:"Volume",value:"25 mL",hint:"Nom secret",preferred:true};
const second = {...first,key:"1122334455667788",value:"36 mL",hint:"Autre ligne",preferred:false};
const available: WorkspaceFact[] = [first, second];
const select = (facts:WorkspaceFact[]) => acceptFactSelection(available,facts);

describe("choisir précisément des valeurs, pas un autre espace entier",()=>{
  it("ne joint rien de changé, ambigu, inconnu ou sans choix",()=>{
    for (const bad of [[],[first,first],[{...first,hint:"Ligne déplacée"}],[{...first,value:"75 mL"}],
      [{...first,key:second.key}],[{...second,label:"Montant"}],[{...first,key:"forged"}]])
      expect(select(bad)).toBeUndefined();
    expect(acceptFactSelection([first,{...first,value:"30 mL"}],[first])).toBeUndefined();
    expect(select([{...first,preferred:false}])).toEqual([first]);
  });
  it("deux libellés identiques ne s’écrasent pas, les indices locaux ne suivent pas",()=>{
    const attached = snapshotFacts("draft",ws,3,available,"fr");
    const {source,excerpts}=attached;
    expect(excerpts.map(e=>e.text)).toEqual(["Volume: 25 mL","Volume: 36 mL"]);
    expect(excerpts.every(e=>e.selected)).toBe(true);
    expect(source.rawText).toBe("Volume: 25 mL\nVolume: 36 mL");
    expect(JSON.stringify(attached)).not.toMatch(/Nom secret|Autre ligne|privateCode|\$x/u);
    const req=buildRemoteConsentRequest({workspaceId:"draft",destination:"Simulé",actionLabel:"Créer",
      prompt:"Tester",sources:[source],excerpts});
    req.items[2]!.included=false;
    expect(buildApprovedRemotePayload(req)).toBe("Tester\n\nVolume: 25 mL");
    const saved=approvedContext("ws-autre",req,[source],excerpts,"fr");
    expect(saved?.excerpts.map(e=>e.text)).toEqual(["Volume: 25 mL"]);
    expect(JSON.stringify(saved)).not.toMatch(/ws-source|01020304|Nom secret|Autre ligne|Titre privé|36 mL/u);
  });
  it("distingue une valeur modifiée, inchangée et devenue inaccessible, sans modifier l’extrait",()=>{
    const {source,excerpts}=snapshotFacts("draft",ws,3,available,"fr");
    expect(factChanges(source,excerpts,[second,first])).toEqual([]);
    const updated=[{...second,value:"38 mL"}];
    const changes=factChanges(source,excerpts,updated)!;
    expect(changes.map(c=>[c.previous.text,c.current?.value])).toEqual([["Volume: 25 mL",undefined],["Volume: 36 mL","38 mL"]]);
    expect(source.rawText).toBe("Volume: 25 mL\nVolume: 36 mL");
    expect(factChanges({...source,availability:"detached"},excerpts,updated)).toBeUndefined();
    expect(factChanges({...source,kind:"csv"},excerpts,updated)).toBeUndefined();
  });
});
