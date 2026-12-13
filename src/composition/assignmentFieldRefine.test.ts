import { parseExpression, split, tokenize } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { applyInstantRefine } from "@/engine/patchClient";
import { readSpec, type AssignmentSpec } from "./assignments";
import { assignmentRefine, parseAssignmentIntent } from "./program";

const request = "Add the choice of Finish for each person.";
const base = parseAssignmentIntent("Distribute into two bins of two. Names: Azur and Craie.");
if (!base) throw new Error("Missing assignment fixture.");
const stateText = (values: Record<string, Record<string, string>>) =>
  JSON.stringify({ extra: [], slots: { "person-1": "group-1" }, values });

function program(fields: AssignmentSpec["fields"], savedState = "") {
  const spec = JSON.stringify(JSON.stringify({ ...base, fields }));
  return 'root = Surface([assignments])\n$assignments = ' + JSON.stringify(savedState)
    + '\nassignments = AssignmentBoard(' + spec + ', $assignments)';
}

function namedSpec(code: string | null | undefined, id: string): AssignmentSpec | null {
  const statement = split(tokenize(code ?? "")).find(row => row.id === id);
  const node = statement && parseExpression(statement.tokens);
  return node?.k === "Comp" && node.name === "AssignmentBoard" && node.args[0]?.k === "Str"
    ? readSpec(node.args[0].v) : null;
}
const fieldsFrom = (code: string | null | undefined) => namedSpec(code, "assignments")?.fields;

describe("appending a column with a new identity", () => {
  it("reserves a visible id even when old fields are non-contiguous", () => {
    const current = [{ id: "field-2", name: "Texture" }];
    expect(fieldsFrom(assignmentRefine(program(current), request))).toEqual([
      ...current, { id: "field-3", name: "Finish" },
    ]);
  });

  it("does not put an answer from a removed column into a new column after restoring an older file", () => {
    const baked = stateText({ "person-1": { "field-1": "Old tint" } });
    const code = program([], baked);
    const next = assignmentRefine(code, request);
    expect(fieldsFrom(next)).toEqual([{ id: "field-2", name: "Finish" }]);
    expect(next?.split("\n")[1]).toBe(code.split("\n")[1]);
  });

  it("uses the current on-device answers, preserves them and changes no state", () => {
    const initial = [{id:"field-2",name:"Texture"}];
    const saved = stateText({ "person-1": { "field-3": "Former volume" } });
    const live = { $assignments: stateText({
      "person-1": { "field-2": "Matte" }, "person-2": { "field-4": "Former material" },
    }) };
    const old = { ...live };
    const code = program(initial,saved);
    const actual = applyInstantRefine(code,request,live);
    expect(fieldsFrom(actual?.mergedCode)).toEqual([...initial,{id:"field-5",name:"Finish"}]);
    expect(actual?.stateChanges).toBeUndefined();
    expect(actual?.mergedCode.split("\n")[1]).toBe(code.split("\n")[1]);
    expect(actual?.patchCode).not.toContain("Former");
    expect(live).toEqual(old);
  });

  it("does not replace an unreadable restored state with a blank columns view", () => {
    const code=program([], '{"extra":[],"slots":');
    expect(assignmentRefine(code,request)).toBeNull();
    expect(applyInstantRefine(program([]),request,{$assignments:'{"extra":[],"slots":'})).toBeNull();
  });
});

describe("refining the sole editable placement created by the prompt", () => {
  const twoBins = readSpec(JSON.stringify({ ...base!, title: "Sample bins", fields: [] }))!;
  const promptExample = `root = Surface([placement])\n$placement = ""\nplacement = AssignmentBoard(${JSON.stringify(JSON.stringify(twoBins))}, $placement)`;

  it("adds a fresh field to the actual taught program, under its own original binding", () => {
    const spec=namedSpec(promptExample,"placement");
    if (!spec) throw new Error("Missing original spec");
    const past=stateText({azur:{"field-1":"Former answer"}});
    const live={$placement:past, $assignments:"not this board"};
    const original={ ...live };
    const result=applyInstantRefine(promptExample,"Ajoute le choix du menu pour chaque personne.",live);
    const next={...spec,fields:[{id:"field-2",name:"Menu"}]};
    expect(result?.mergedCode).toBe(promptExample.replace(JSON.stringify(JSON.stringify(spec)), JSON.stringify(JSON.stringify(next))));
    expect(result?.stateChanges).toBeUndefined();
    expect(result?.patchCode).not.toContain("Former answer");
    expect(live).toEqual(original);
  });

  it("preserves the PascalCase caption, comments, whitespace, state text and neighbours around a multiline placement", () => {
    const spec = { ...base!, title: 'Lots "Premium" #2 (ouverts)', fields: [] };
    const oldLiteral=JSON.stringify(JSON.stringify(spec));
    const archived=stateText({"person-1":{"field-1":"Finition mate"}});
    const code=[
      "root = Surface([caption, Rack, foot])",
      '$rack = '+JSON.stringify(archived),
      'caption = SurfaceHeader("Mot $rack, AssignmentBoard et Rack")',
      '  Rack = AssignmentBoard(',
      '    '+oldLiteral+',',
      '    $rack',
      '  ) // placement principal',
      'foot = SurfaceHeader("Voisin")',
    ].join("\n");
    const next=assignmentRefine(code,request);
    expect(next).toBe(code.replace(oldLiteral,JSON.stringify(JSON.stringify({
      ...spec,fields:[{id:"field-2",name:"Finish"}],
    }))));
  });

  it("keeps harmless unknown data from a newer board format while adding the known field", () => {
    const spec={ ...base!, people:base!.people.map(person=>({...person,origin:"paper note"})), fields:[] };
    const oldLiteral=JSON.stringify(JSON.stringify(spec));
    const code=program([]).replace(JSON.stringify(JSON.stringify(base)),oldLiteral);
    expect(assignmentRefine(code,request)).toBe(code.replace(oldLiteral,JSON.stringify(JSON.stringify({
      ...spec,fields:[{id:"field-1",name:"Finish"}],
    }))));
  });

  it("does not expand if there are two boards even when the second is hidden and has separate state", () => {
    const initial=program([]);
    const literal=JSON.stringify(JSON.stringify(namedSpec(initial,"assignments")));
    expect(assignmentRefine(initial+'\n$spare = ""\nspare = AssignmentBoard('+literal+', $spare)',request)).toBeNull();
  });

  it("does not claim a board whose declaration is shadowed, or which never mounts", () => {
    const initial=program([]);
    expect(assignmentRefine(initial+'\nassignments = SurfaceHeader("Other")',request)).toBeNull();
    expect(assignmentRefine(initial.replace("[assignments]","[caption]")+'\ncaption = SurfaceHeader("Other")',request)).toBeNull();
  });

  it("does not treat multiple placements or a conditional parent as one owned board", () => {
    const initial=program([]);
    expect(assignmentRefine(initial.replace("[assignments]","[assignments, assignments]"),request)).toBeNull();
    expect(assignmentRefine(initial.replace("[assignments]","[true ? assignments : caption]")+
      '\ncaption = SurfaceHeader("Other")',request)).toBeNull();
  });

  it("rejects even a hidden read or assignment to the same state outside the board", () => {
    const initial=program([]);
    expect(assignmentRefine(initial+'\ncaption = SurfaceHeader($assignments)',request)).toBeNull();
    expect(assignmentRefine(initial+'\nshadow = $assignments = ""',request)).toBeNull();
  });
});
