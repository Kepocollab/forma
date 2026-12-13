import { describe, expect, it } from "vitest";
import { checkExportSafety } from "@/context/impact/privacyGate";
import { createPastedTextSource } from "@/context/sources";
import { emptyContextRecord } from "@/hooks/contextWorkspaceHelpers";
import { exportWorkspaceBundle } from "@/hooks/sessionExports";
import { boardKey } from "./boardFields";
import { buildMarkdownExport } from "./exportSurface";
import type { SavedWorkspace } from "./workspaceStore";

const code = [
  "root = Surface([check,plan,actions])",
  "$needle = false", "$base = true", '$phase = "Finitions"',
  'check = ChecklistBoard("Préparation", [loom])',
  'loom = CheckItem("loom", "Monter le métier", $needle, "TEXTE-HORS-RESUME")',
  'orphan = CheckItem("orphan", "HORS-VUE-733", $needle)',
  'plan = TimelineBoard("Frise de l’atelier", $phase, [dry])',
  'dry = TimelineItem("dry", "Préparation", "Sécher les échantillons", "matin", $base, "NOTE-HORS-RESUME")',
  'actions = ActionStrip([next])',
  'next = ActionButton("BOUTON-HORS-RESUME", "primary", @ToAssistant("CONSIGNE-CACHEE-588"))',
].join("\n");

function workspace(program: string, state: Record<string, unknown> = {}): SavedWorkspace {
  return {id:"WS-TECHNIQUE-901",title:"Tissage", scenarioId:"SCENARIO-INTERNE-129",code:program,state,
    updatedAt:Date.UTC(2026,11,13),patchCount:3,prompt:"DEMANDE-INITIALE-852"};
}

describe("readable list and timeline Markdown", () => {
  it("exports manual additions and renamed checkboxes from their visible board without raw state", () => {
    const state = {
      $needle:true, $base:false, $phase:"Finitions",
      [boardKey("ChecklistBoard","check")]:{value:{customItems:[
        {id:"CLE-INTERNE-558",label:"Acheter du lin",meta:"NOTE-STOCKEE-192",checked:false},
      ],renamed:{loom:"Ajuster le métier"}}},
      [boardKey("TimelineBoard","plan")]:{value:{customItems:[
        {id:"CLE-INTERNE-659",phase:"Autre phase",title:"Contrôler le tissage",window:"heure fictive",note:"NOTE-STOCKEE-193",done:true},
      ],renamed:{dry:"Inspecter le séchage"}}},
      "forma.board.checklist:orphan":{value:{customItems:[{id:"wrong",label:"HORS-VUE-748"}]}},
      $draft:'{"rawText":"BROUILLON-PRIVE-005"}',
      view:{address:"ETAT-INTERNE-417"},
    };
    const brief = buildMarkdownExport(workspace(code,state));
    expect(brief).toContain("Préparation");
    expect(brief).toContain("Frise de l’atelier");
    expect(brief).toContain("- [x] Ajuster le métier");
    expect(brief).toContain("- [ ] Acheter du lin");
    expect(brief).toContain("- [ ] Inspecter le séchage");
    expect(brief).toContain("- [x] Contrôler le tissage");
    expect(brief.indexOf("Ajuster le métier")).toBeLessThan(brief.indexOf("Inspecter le séchage"));
    expect(brief).not.toMatch(/Monter le métier|Sécher les échantillons|HORS-VUE|HORS-RESUME|CONSIGNE-CACHEE|CLE-INTERNE|NOTE-STOCKEE|heure fictive|BROUILLON-PRIVE|ETAT-INTERNE|WS-TECHNIQUE|SCENARIO-INTERNE|DEMANDE-INITIALE|forma\.board|customItems|Live assumptions|live patches|2026-12-13/);
  });

  it("adds the checklist even when a day-measure summary already exists", () => {
    const mixed = [
      "root = Surface([metric,check])",
      "$days = 4",
      'metric = DayMeasure("Avant le vernissage", $days, 10, "fr")',
      'check = ChecklistBoard("Préparation", [loom])',
      'loom = CheckItem("loom", "Monter le métier", $done)',
      "$done = true",
    ].join("\n");
    const brief = buildMarkdownExport(workspace(mixed));
    expect(brief).toContain("4 j");
    expect(brief).toContain("- [x] Monter le métier");
  });

  it("preserves the original no-root checklist summary without promoting detached declarations", () => {
    const old = [
      'cuts = ChecklistBoard("Trim and downgrade", [one,two])',
      'one = CheckItem("one", "Cancel duplicate storage", $cancel)',
      'two = CheckItem("two", "Downgrade old tools", $downgrade)',
      'a = CheckItem("stray", "DETACHED-ROW-071", $cancel)',
    ].join("\n");
    const brief = buildMarkdownExport({...workspace(old,{$cancel:false,$downgrade:true}),scenarioId:"subscriptions"});
    expect(brief).toContain("## Checklist (1/2)");
    expect(brief).toContain("- [x] Downgrade old tools");
    expect(brief).not.toContain("DETACHED-ROW-071");
  });

  it("does not interpret a user-written Markdown link or hide an excluded token from the actual export veto", async () => {
    const value = "![Échantillon](https://example.invalid/image) CANARI_PRIVE_123";
    const state = {[boardKey("ChecklistBoard","check")]:{value:{customItems:[
      {id:"literal",label:value,checked:false},
    ],renamed:{}}}};
    const item = workspace(code,state);
    const source = createPastedTextSource({ownerWorkspaceId:item.id,rawText:"CANARI_PRIVE_123"});
    const context = {...emptyContextRecord(item.id),sources:[source.source],
      excerpts:source.excerpts.map(excerpt=>({...excerpt,selected:false})), hasPrivateSources:true};
    let inspected = false;
    await exportWorkspaceBundle(item,"download-markdown",(_id,_kind,markdown)=>{
      inspected=true;
      expect(markdown).toContain("- [ ] " + String.fromCharCode(96) + value + String.fromCharCode(96));
      const result=checkExportSafety({content:markdown,record:context});
      expect(result.allowed).toBe(false);
      expect(result.leakedTokens).toContain("CANARI_PRIVE_123");
      return {allowed:false,notice:result.blockedReason};
    },()=>undefined);
    expect(inspected).toBe(true);
  });
  it("never dumps ambiguous rows or raw state when two items claim the same key", () => {
    const broken = [
      "root = Surface([board])",
      'board = ChecklistBoard("Atelier", [a,b])',
      'a = CheckItem("dup", "Saisie-A-401", $a)',
      'b = CheckItem("dup", "Saisie-B-402", $b)',
      "$a = true", "$b = false",
    ].join("\n");
    const brief = buildMarkdownExport(workspace(broken, {
      "forma.board.checklist:board": {customItems:[{id:"dup",label:"DOUBLON-PRIVE-291",checked:true}]},
    }));
    expect(brief).not.toMatch(/Saisie-A-401|Saisie-B-402|DOUBLON-PRIVE-291|customItems|forma\.board/);
    expect(brief).toContain("No verifiable tasks.");
  });

});

