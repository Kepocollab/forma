import { describe, expect, it } from "vitest";
import { suggestSlots, validateSlots } from "@/composition/assignments";
import { requestedGestures, validateGestures } from "@/engine/gestureIntent";
import { assignmentSpec } from "@/engine/instrumentContract";
import { validateOpenUiProgram } from "@/engine/liveRepair";
import { readRefineProgram } from "@/engine/refineLists";
import { buildLiteralTableEdit, canEditLiteralTableRow } from "./components/interactive/tableLiteralEdits";
import { formaPromptExamples } from "./promptExamples";
import { buildCloudSystemPrompt, buildDirectSystemPrompt } from "./systemPrompt";

function firstTool(type:string) {
  for (const code of formaPromptExamples) {
    const program=readRefineProgram(code);
    const id=program.get("root")?.lists.get(0)?.[0];
    const node=id ? program.get(id)?.node : undefined;
    if (id && node?.k==="Comp" && node.name===type) return {code,program,id,node};
  }
}

describe("the prompt teaches the same first gesture as the renderer",()=>{
  it.each([["Gateway",buildCloudSystemPrompt],["direct",buildDirectSystemPrompt]] as const)(
    "does not teach a shortcut that disables editing or delegate model-owned placement on %s",
    (_route,build)=>{
      const prompt=build();
      expect(prompt).not.toMatch(/give rows @Set onSelect actions/i);
      expect(prompt).toMatch(/editable (?:cells|tables)[^.]*TableRow[^.]*literal/i);
      expect(prompt).toMatch(/selection[^.]*DataTable|DataTable[^.]*selection/i);
      expect(prompt).not.toMatch(/AssignmentBoard is host-composed|host builds its JSON spec/u);
      expect(prompt).toMatch(/AssignmentBoard[^.]{0,320}(?:JSON string|build its spec)/u);
    },
  );

  it("ships a table example whose watched row can actually be corrected in place",()=>{
    const example=firstTool("DataTable");
    expect(example).toBeDefined();
    if (!example) return;
    const [first,second]=example.program.get(example.id)?.lists.get(2)??[];
    expect(example.program.get("$picked")?.node).toEqual({k:"Str",v:""});
    expect(example.node.args[3]).toMatchObject({k:"StateRef",n:"$picked"});
    expect(validateOpenUiProgram(example.code).errors).toEqual([]);
    if (!first || !second) throw new Error("The demonstration must have two distinct rows.");
    const witness={table:example.id,row:first,id:"garance",columns:["Pigment","Volume"],cells:["Garance","12 mL"]};
    expect(canEditLiteralTableRow(example.code,witness)).toBe(true);
    const next=buildLiteralTableEdit(example.code,{witness,cells:["Garance","15 mL"]});
    expect(next).not.toBeNull();
    const edited=readRefineProgram(next!);
    expect(edited.get(second)?.source).toBe(example.program.get(second)?.source);
    expect(edited.get(example.id)?.source).toBe(example.program.get(example.id)?.source);
    expect(edited.get(first)?.node).toMatchObject({args:[{k:"Str",v:"garance"},{k:"Arr",els:[
      {k:"Str",v:"Garance"},{k:"Str",v:"15 mL"},
    ]}]});
    expect(buildCloudSystemPrompt()).toContain(JSON.stringify(example.code));
    expect(buildDirectSystemPrompt()).toContain(example.code);
  });

  it("still supports intentional selection actions without making source-backed rows writable",()=>{
    const code=[
      "root = Surface([table])", '$picked = ""', '$inspected = ""',
      'table = DataTable("Sample evidence", ["Sample", "Reading"], [ink], $picked)',
      'ink = TableRow("indigo", ["Indigo", "25 mL"], null, @Set($inspected, "indigo"), "source:one")',
    ].join("\n");
    expect(validateOpenUiProgram(code).errors).toEqual([]);
    expect(canEditLiteralTableRow(code,{table:"table",row:"ink",id:"indigo",columns:["Sample","Reading"],cells:["Indigo","25 mL"]})).toBe(false);
  });

  it("ships a real constrained placement example; the local board, not the model, proposes compliant placements",()=>{
    const twoBins = {
      lang: "en", title: "Sample bins", limit: 0,
      groups: [{ id: "bin-a", name: "Bin 1", cap: 2 }, { id: "bin-b", name: "Bin 2", cap: 2 }],
      people: [{ id: "azur", name: "Azur" }, { id: "craie", name: "Craie" }, { id: "ocre", name: "Ocre" }, { id: "sauge", name: "Sauge" }],
      rules: [{ a: "azur", b: "sauge", relation: "together" }],
      fields: [],
    };
    const code = `root = Surface([placement])\n$placement = ""\nplacement = AssignmentBoard(${JSON.stringify(JSON.stringify(twoBins))}, $placement)`;
    const program = readRefineProgram(code);
    const placementNode = program.get("placement")?.node;
    if (!placementNode || placementNode.k !== "Comp") throw new Error("Missing placement Comp node.");
    const example = { code, program, node: placementNode };
    const prompt="Distribute into two bins of two. People: Azur, Craie, Ocre and Sauge. Azur and Sauge must stay together.";
    const needs=requestedGestures(prompt);
    expect(needs?.assignment?.people).toHaveLength(4);
    expect(validateOpenUiProgram(example.code).errors).toEqual([]);
    expect(validateGestures(needs,example.code)).toEqual([]);
    const spec=assignmentSpec(example.node.args[0]);
    if (!spec) throw new Error("The example needs a real local solver specification.");
    const plan=suggestSlots(spec,spec.people,{});
    expect(plan.kind).toBe("ok");
    if (plan.kind!=="ok") return;
    expect(validateSlots(spec,plan.value)).toBeNull();
    const [rule]=spec.rules;
    expect(rule?.relation).toBe("together");
    expect(Object.keys(plan.value)).toHaveLength(4);
    expect(rule && plan.value[rule.a]).toBe(rule && plan.value[rule.b]);
  });
});
