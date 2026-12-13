import { describe, expect, it } from "vitest";
import { compareTableCells, parseTableNumber, sortTableRows } from "./tableSort";

function sort(values:string[],dir:"asc"|"desc"="asc") {
  return sortTableRows(values,{col:0,dir},value=>value);
}

describe("un tri qui conserve la signification de la mesure",()=>{
  it.each([
    ["12 mL","0,025 L"],["12 mL","0.025 L"],["600 mL","1,3 L"],
    ["75 cm","1 m"],["-1 km","-120 m"],["45 s","2 min"],["0 °C","45 °F"],
    ["3 500,2 €","5000 €"],["3,5%","12%"],["$900","$1,200"],["780 ops/s","9,400 ops/s"],
  ])("classe %s avant %s",(a,b)=>{
    expect(compareTableCells(a,b)).toBeLessThan(0);
    expect(sort([b,a])).toEqual([a,b]);
    expect(sort([a,b],"desc")).toEqual([b,a]);
  });
  it("préserve les ex æquo et le sens du tri quand l’unité affichée change",()=>{
    const rows=["0,2 L","25 mL","0,025 L","12 mL"];
    expect(sort(rows)).toEqual(["12 mL","25 mL","0,025 L","0,2 L"]);
    expect(sort(rows,"desc")).toEqual(rows);
    expect(rows).toEqual(["0,2 L","25 mL","0,025 L","12 mL"]);
  });
  it.each([
    [["1 kg","2 L","40 g"]], [["1 EUR","2 USD"]], [["1 m","25"]], [["1,025 L","100 mL"]],
    [["10 Δ°C","32 °F"]], [["50 ML","100 mL"]],
  ])("ne crée aucun classement quantitatif entre des dimensions incompatibles ou ambiguës (%#)",entries=>{
    expect(sort(entries,"desc")).toEqual(entries);
    expect(sort(entries)).toEqual(entries);
  });
  it("les cellules vides n’ont pas la valeur zéro, même à l’envers",()=>{
    expect(sort(["","20 min","1 h","10 s"],"desc")).toEqual(["1 h","20 min","10 s",""]);
  });
  it("ne soude pas les chiffres d’un texte, d’une date ou d’une référence",()=>{
    expect(parseTableNumber("Lot 2, note 15")).toBeNull();
    expect(parseTableNumber("Lot 2")).toBeNull();
    expect(parseTableNumber("2024-03-01")).toBeNull();
    expect(parseTableNumber("0,025 L")).toBe(0.025);
    expect(sort(["Lot 12","Lot 3","Lot 1"])).toEqual(["Lot 1","Lot 3","Lot 12"]);
  });
});
