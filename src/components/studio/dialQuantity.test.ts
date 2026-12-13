import { describe, expect, it } from "vitest";
import { dialQuantity, turnQuantity } from "./dialQuantity";

describe("Adjust a real number before generating a tool", () => {
  it("uses the active figure without rewriting surrounding words or the other one", () => {
    const phrase="Pour deux ateliers, 2 jours et un budget de 240 €.";
    const first=dialQuantity(phrase, phrase.indexOf("jours"));
    expect(first?.label).toBe("2 jours");
    expect(turnQuantity(phrase,first,2)).toBe("Pour deux ateliers, 4 jours et un budget de 240 €.");
    const last=dialQuantity(phrase);
    expect(last?.label).toBe("240 €");
    expect(turnQuantity(phrase,last,-4)).toBe("Pour deux ateliers, 2 jours et un budget de 236 €.");
  });

  it.each([
    ["Durée : 9,9 km.", 1, "Durée : 10,0 km."],
    ["Set the budget to $4,900.50.", -1, "Set the budget to $4,900.49."],
    ["Coût 1 200,00€", -1, "Coût 1 199,99€"],
    ["Température : 32°C", 3, "Température : 35°C"],
    ["28 minutes", -32, "0 minutes"],
    ["98 % de ma cible", 10, "100 % de ma cible"],
    ["Une séquence de 34 images.", 2, "Une séquence de 36 images."],
    ["Stage de 8h", 2, "Stage de 10h"],
    ["Five samples of 22 mm", -1, "Five samples of 21 mm"],
  ] as const)("keeps the notation of %s", (phrase,ticks,output) => {
    expect(turnQuantity(phrase,dialQuantity(phrase),ticks)).toBe(output);
  });

  it.each([
    "Un rêve sans poids", "Équipe n° 72", "2027-09-10", "À 14h30", "09:12 h", "entre -25 et -10 °C",
    "id14km", "2027/6/01", "version 1.2.3 jours", "a@example.org", "12/15 minutes", "Réf. 007 m",
    "https://example.org/23km", "Garder les 30mots", "12,3456 kg", "2 7 890 kg", "1e9 g", "1 200 000 000 €",
  ])("never guesses a quantity in %s", phrase => {
    expect(dialQuantity(phrase)).toBeUndefined();
    expect(turnQuantity(phrase,undefined,1)).toBe(phrase);
  });

  it.each(["36 km/h","8 m³","2,5 m²","40 cm²","5 cm³","12 mm²","200 mg","19 %","75 °C","10 km²","40 m/s"])("keeps the complete unit on the finger for %s",label=>{
    const phrase="Étudier "+label+".";
    expect(dialQuantity(phrase)?.label).toBe(label);
    expect(dialQuantity(phrase,phrase.length-1)?.label).toBe(label);
  });

  it.each(["3 km/per","24 m/sortie","28 %th","€7abc","34 m²42","45 m/2","14 m⁴","7 m²/s","45 km/h/tour"])("doesn’t offer a misleading partial unit in %s",phrase=>{
    expect(dialQuantity(phrase)).toBeUndefined();
  });

  it("cannot apply a stale or non-finite turn to another sentence", () => {
    const old=dialQuantity("8 kg"),now="8 km";
    expect(turnQuantity(now,old,2)).toBe(now);
    expect(turnQuantity(now,dialQuantity(now),Infinity)).toBe(now);
    expect(turnQuantity(now,dialQuantity(now),NaN)).toBe(now);
    expect(turnQuantity(now,dialQuantity(now),.4)).toBe(now);
  });
});
