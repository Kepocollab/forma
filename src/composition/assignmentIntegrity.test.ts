import { describe, expect, it } from "vitest";
import { matchesAssignment, keepsInstrumentData, type InstrumentCall } from "@/engine/instrumentContract";
import { readBackup, writeBackup } from "@/engine/localBackup";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { allPeople, assignmentStructureConflict, checkedAssignmentState, nextAssignmentPersonId,
  readAssignmentState, readSpec, suggestSlots, validAssignmentLabel, validateSlots,
  type AssignmentSpec, type AssignmentState } from "./assignments";
import { assignmentRequest, parseAssignmentIntent } from "./program";

const empty: AssignmentState = { extra: [], slots: {}, values: {} };
const groups = [{ id:"left", name:"Bac gauche", cap:2 }, { id:"right", name:"Bac droit", cap:2 }];
const create = (names:readonly string[]): AssignmentSpec => ({
  lang:"fr", title:"Lots à répartir", limit:0, groups,
  people:names.map((name,i)=>({id:"lot-"+String(i+1),name})),
  rules:[], fields:[],
});
const program = (spec:AssignmentSpec) =>
  'root = Surface([board])\n$placement = ""\nboard = AssignmentBoard(' + JSON.stringify(JSON.stringify(spec)) + ', $placement)';
const call = (spec:AssignmentSpec): InstrumentCall => ({
  k:"Comp",name:"AssignmentBoard",args:[{k:"Str",v:JSON.stringify(spec)},{k:"StateRef",n:"$placement"}],
});

describe("distribution keeps the real identity of each supplied item",()=>{
  it("keeps valid literal object names, their quantities and punctuation in the actionable roster",()=>{
    // « Mets ces quatre lots dans deux bacs de deux : 320 g, #2, 8 %, R&D (rouge). »
    const labels=["320 g","#2","8 %","R&D (rouge)"];
    const spec=readSpec(JSON.stringify(create(labels)));
    expect(spec?.people.map(person=>person.name)).toEqual(labels);
    if (!spec) throw new Error("Valid source data must be readable.");
    const visible=allPeople(spec,empty);
    expect(visible.map(person=>person.name)).toEqual(labels);
    const result=suggestSlots(spec,visible,{});
    expect(result.kind).toBe("ok");
    if (result.kind==="ok") expect(Object.keys(result.value).sort()).toEqual(visible.map(person=>person.id).sort());
  });

  it("keeps distinct ids with repeated or near-identical labels across backup and restore",()=>{
    const spec=create(["A","A","É","E"]);
    const state:AssignmentState={...empty,slots:{"lot-1":"left","lot-2":"right"},values:{"lot-2":{"finish":"Satin"}}};
    const saved:SavedWorkspace={id:"ws-fixture",title:spec.title,scenarioId:"assignment",code:program(spec),
      state:{$placement:JSON.stringify(state)},status:"exploring",patchCount:2,updatedAt:100,localOnly:true};
    const restored=readBackup(writeBackup(saved));
    expect(restored).toMatchObject({code:saved.code,state:saved.state,localOnly:true});
    const live=readAssignmentState(String(restored?.state.$placement));
    expect(live.slots).toEqual(state.slots);
    expect(live.values).toEqual(state.values);
    expect(allPeople(spec,live)).toEqual(spec.people);
  });

  it("does not quietly collapse two literal entries when the typed roster contains duplicates",()=>{
    const text="Distribute into two bins of two. People: A, A, Bleu and Ciré.";
    expect(parseAssignmentIntent(text)?.people.map(person=>person.name)).toEqual(["A","A","Bleu","Ciré"]);
  });

  it("asks which item a rule targets when the same label refers to two entries",()=>{
    const text="Distribute into two bins of two. People: A, A, Bleu and Ciré. A and Bleu must stay together.";
    expect(assignmentRequest(text)).toMatchObject({issue:expect.any(String)});
  });
});

describe("a proposal cannot silently lose a hard constraint",()=>{
  it("keeps an old malformed board readable but never calls a missing counterpart compliant",()=>{
    const spec={...create(["Azur","Craie","Ocre"]),rules:[{a:"lot-1",b:"removed-lot",relation:"together"} as const]};
    const legacy=readSpec(JSON.stringify(spec));
    expect(legacy).toEqual(spec);
    if (!legacy) throw new Error("Old input must not vanish just because a rule needs attention.");
    expect(suggestSlots(legacy,allPeople(legacy,empty),{}).kind).not.toBe("ok");
    expect(validateSlots(legacy,{"lot-1":"left","lot-2":"left","lot-3":"right"})).not.toBeNull();
  });

  it("does not mark a restored item assigned to a group that no longer exists as a valid solution",()=>{
    const spec=create(["Azur","Craie"]);
    const saved=readAssignmentState(JSON.stringify({...empty,slots:{"lot-1":"old-group"}}));
    expect(saved.slots).toEqual({"lot-1":"old-group"}); // No destructive migration.
    const result=suggestSlots(spec,allPeople(spec,saved),saved.slots);
    if (result.kind==="ok") expect(result.value["lot-1"]).not.toBe("old-group");
  });

  it("does not treat a rule moved from É to E as the same rule",()=>{
    // The model may rename ids; the visibly distinct subjects are still exact.
    const requested={...create(["É","E","Indigo"]),rules:[{a:"lot-1",b:"lot-3",relation:"apart"} as const]};
    const returned={...requested,people:[{id:"accent",name:"É"},{id:"plain",name:"E"},{id:"color",name:"Indigo"}],
      rules:[{a:"plain",b:"color",relation:"apart"} as const]};
    expect(matchesAssignment(requested,returned)).toBe(false);
    expect(matchesAssignment(requested,{...returned,rules:[{a:"accent",b:"color",relation:"apart"}]})).toBe(true);
  });

  it("does not accept a newly broken rule just because a revision retains every old rule",()=>{
    const started={...create(["Azur","Craie","Ocre"]),rules:[{a:"lot-1",b:"lot-2",relation:"together"} as const]};
    const appended={...started,fields:[{id:"finish",name:"Finition"}]};
    expect(keepsInstrumentData(call(started),call(appended))).toBe(true);
    const broken={...appended,rules:[...appended.rules,{a:"lot-1",b:"missing-lot",relation:"apart"} as const]};
    expect(keepsInstrumentData(call(started),call(broken))).toBe(false);
  });
});

describe("legacy placement remains inspectable without a destructive save", () => {
  it("recognizes a fresh board and a readable old state without a values field", () => {
    expect(checkedAssignmentState("")).toEqual(empty);
    const early={extra:[{id:"added",name:"Pince"}],slots:{added:"old-basket"}};
    expect(checkedAssignmentState(JSON.stringify(early))).toEqual({...early,values:{}});
    expect(readAssignmentState(JSON.stringify(early))).toEqual({...early,values:{}});
  });

  it.each(["{}", '{"extra":[],"slots":', 'null', '{"extra":[],"slots":{"__proto__":"left"}}', " ".repeat(25_001)])(
    "does not permit a write after viewing an unreadable state (%#)", raw => {
      expect(checkedAssignmentState(raw)).toBeNull();
    },
  );

  it("reads recognised data in a future state but refuses to strip unknown fields on save", () => {
    const raw=JSON.stringify({...empty,slots:{"lot-2":"right"},unknown:{visibleLater:"Pince"}});
    expect(readAssignmentState(raw).slots).toEqual({"lot-2":"right"});
    expect(checkedAssignmentState(raw)).toBeNull();
  });

  it("reports an unknown placement group and retains the exact old value", () => {
    const spec=create(["Azur","Craie"]);
    const previous={"lot-1":"old-group"};
    expect(suggestSlots(spec,spec.people,previous)).toEqual({
      kind:"structure",conflict:{type:"structure",reason:"missing-group",id:"old-group"},
    });
    expect(previous).toEqual({"lot-1":"old-group"});
  });

  it("distinguishes a duplicate identifier from two legitimately identical names", () => {
    const spec=create(["A","A"]);
    const extra=[{id:"lot-1",name:"A"}];
    const roster=allPeople(spec,{...empty,extra});
    expect(roster).toHaveLength(3);
    expect(assignmentStructureConflict(spec,roster)).toEqual({type:"structure",reason:"duplicate-id",id:"lot-1"});
    expect(assignmentStructureConflict(spec)).toBeNull();
  });

  it("does not revive identifiers still reserved by old fields, slots or rules", () => {
    const spec={...create(["Azur","Craie"]),people:[{id:"person-added-1",name:"Azur"}],
      rules:[{a:"person-added-1",b:"person-added-4",relation:"apart"} as const]};
    const state={...empty,slots:{"person-added-2":"left"},values:{"person-added-3":{finish:"Mat"}}};
    expect(nextAssignmentPersonId(spec,state)).toBe("person-added-5");
  });

  it("counts and checks a real extra person rather than blocking a correct manual move", () => {
    const spec=create(["Azur","Craie"]);
    const extra=[{id:"new",name:"Azur"}];
    const full=allPeople(spec,{...empty,extra});
    expect(validateSlots(spec,{new:"left"},full)).toBeNull();
    expect(validateSlots(spec,{new:"left"})).toMatchObject({type:"structure",reason:"missing-person"});
  });
});

describe("constraint identities from text and model revisions", () => {
  it("keeps unambiguous literal object labels in a typed named roster", () => {
    const text="Répartis en deux bacs de deux. Noms : 320 g, #2, 8 %, R&D (rouge).";
    expect(parseAssignmentIntent(text)?.people.map(person=>person.name)).toEqual(["320 g","#2","8 %","R&D (rouge)"]);
    expect(validAssignmentLabel("   ")).toBe(false);
  });

  it("uses a unique exact NFC spelling even if a folded counterpart also exists", () => {
    const text="Distribute into two bins of two. Names: E, É, Azur and Ciré. E\u0301 and Azur must stay together.";
    expect(parseAssignmentIntent(text)?.rules).toEqual([{a:"person-2",b:"person-3",relation:"together"}]);
    expect(assignmentRequest(text.replace("E\u0301 and", "è and"))).toMatchObject({issue:expect.any(String)});
  });

  it("accepts different accent encodings but rejects changing which duplicate identifier is constrained", () => {
    const requested={...create(["É","É","Indigo"]),rules:[{a:"lot-1",b:"lot-3",relation:"apart"} as const]};
    const backedUp={...requested,people:requested.people.map(person=>({...person,name:person.name.normalize("NFD")}))};
    expect(matchesAssignment(requested,backedUp)).toBe(true);
    expect(matchesAssignment(requested,{...backedUp,rules:[{a:"lot-2",b:"lot-3",relation:"apart"}]})).toBe(false);
  });

  it("does not bind a stale rule to a newly added item even if the id matches", () => {
    const fractured={...create(["Azur","Craie"]),rules:[{a:"lot-1",b:"removed",relation:"apart"} as const]};
    const addColumn={...fractured,fields:[{id:"finish",name:"Finition"}]};
    expect(keepsInstrumentData(call(fractured),call(addColumn))).toBe(true);
    const corrupt={...addColumn,people:[...addColumn.people,{id:"removed",name:"Different object"}]};
    expect(keepsInstrumentData(call(fractured),call(corrupt))).toBe(false);
  });
});
