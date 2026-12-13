import { describe, expect, it } from "vitest";
import { createPastedTextSource } from "@/context/sources";
import { extractDurationDays } from "./briefMatching";
import { parseFollowUpMessage, parseProjectBrief } from "./briefParser";
import { analyzeSourcesForWorkspace } from "./sourceDispatcher";

function fromDocument(rawText: string) {
  const {source,excerpts}=createPastedTextSource({ownerWorkspaceId:"draft",rawText});
  return analyzeSourcesForWorkspace({workspaceId:"draft",requestId:"example",prompt:"Prépare le planning",sources:[source],excerpts});
}

describe("a document is evidence, not permission to guess",()=>{
  it.each(["Découpe 2 ou 3 jours.", "Découpe 2,5 jours.", "Découpe 3 jours ou 4 jours.", "Découpe 400 jours.",
    "Découpe 2 jours puis 3 jours.", "Découpe 2 jours et 3 jours pour le même travail."])("asks before making an incomplete projection from %s",line=>{
    const result=fromDocument("Inventaire 1 jour. "+line);
    expect(result.mode).toBe("attention");
  });
  it("never reads the conjunction 'and' as an extra day",()=>{
    expect(extractDurationDays("and polishing")).toBeNull();
    expect(extractDurationDays("2 daydreams")).toBeNull();
    expect(extractDurationDays("one day")).toMatchObject({days:1});
    expect(extractDurationDays("2-day assignment")).toMatchObject({days:2});
    expect(extractDurationDays("3j")).toMatchObject({days:3});
  });
  it("can join two parallel stages without a hidden order or a fabricated quote",()=>{
    const source="Inventaire 2 jours. Découpe 3 jours et Polissage 4 jours en parallèle. Puis Emballage 1 jour.";
    const parsed=parseProjectBrief(source);
    expect(parsed.tasks.map(t=>[t.id,t.after])).toEqual([
      ["inventaire",[]],["decoupe",["inventaire"]],["polissage",["inventaire"]],["emballage",["decoupe","polissage"]]
    ]);
    for(const task of parsed.tasks) expect(source).toContain(parsed.quotesByTaskId[task.id]);
  });
  it("distinguishes a new duration, an addition, a question and two undecided stages",()=>{
    const tasks=parseProjectBrief("Découpe 3 jours. Polissage 1 jour.").tasks;
    expect(parseFollowUpMessage("Passe la durée de Découpe de 3 jours à 8 jours.",tasks)).toMatchObject({kind:"delay",deltaDays:5});
    expect(parseFollowUpMessage("Ajoute 2 jours à la Découpe.",tasks)).toMatchObject({kind:"delay",deltaDays:2});
    expect(parseFollowUpMessage("Est-ce que Découpe dure 8 jours ?",tasks)).toEqual({kind:"none"});
    expect(parseFollowUpMessage("Découpe et Polissage attendent confirmation.",tasks)).toEqual({kind:"none"});
  });
  it("does not apply a change referring to a stale previous value",()=>{
    const tasks=parseProjectBrief("Cutting 5 days. Packing 2 days.").tasks;
    expect(parseFollowUpMessage("Change Cutting from 3 days to 8 days.",tasks)).toEqual({kind:"none"});
  });
});
