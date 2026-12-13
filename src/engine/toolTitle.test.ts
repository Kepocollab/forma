import { describe, expect, it } from "vitest";
import { extractTitleFromOpenUi } from "./liveShared";
import { parseImportedOpenUiSnapshot } from "./openuiImport";
import { formaPromptExamples } from "@/openui/promptExamples";

const question = "Je voudrais un espace";
const title = (code: string) => extractTitleFromOpenUi(code,question);
const row = 'table = DataTable("Nuancier", ["Pigment", "Volume"], [color], $sel)';
const rows = [row,'color = TableRow("g", ["Garance", "12 mL"])','$sel = ""'].join("\n");
const sheet = "root = Surface([table])\n" + rows;

describe("title of the visible tool, not the opening words of a request", () => {
  it.each([
    ["Savings goal", "Savings goal"],
    ["WeightedMatrix", "Choose a base city"],
    ["BudgetSplit", "Monthly allocation"],
    ["ProjectPlan", "Launch plan"],
    ["SpatialBoard", "Workshop layout"],
    ["PlaceBoard", "Kyoto weekend"],
  ])("takes a literal title from one visible %s", (name,expected) => {
    const code = formaPromptExamples.find(item=>item.includes(name));
    expect(code).toBeDefined();
    expect(title(code!)).toBe(expected);
  });

  it("selects only a header on the surface, never earlier unmounted text", () => {
    const hidden = 'other = SurfaceHeader("Caché", "…")\n';
    expect(title(hidden+sheet)).toBe("Nuancier");
    expect(title(hidden+sheet.replace("[table]", "[head,table]")+'\nhead = SurfaceHeader("Essais", "Page")')).toBe("Essais");
    expect(title('root = Surface([])\n'+hidden)).toBe(question);
    expect(title('head = SurfaceHeader("Runway", "Plan")')).toBe("Runway");
  });

  it("respects explicit titles and ignores a string that looks like a declaration", () => {
    expect(title(sheet+'\n$note = "SurfaceHeader(\\"Texte\\")"')).toBe("Nuancier");
    expect(title(sheet.replace("Nuancier","Théâtre « Jeudi »"))).toBe("Théâtre « Jeudi »");
    expect(title(sheet.replace("Nuancier",'Mes \\"bleus\\"'))).toBe('Mes "bleus"');
  });

  it("does not infer a title from absent, competing or ambiguous instruments", () => {
    expect(title(sheet.replace("[table]", "[table, b]")+'\nb = ChecklistBoard("Sélection", [])')).toBe(question);
    expect(title(sheet.replace("[table]", "[unknown]"))).toBe(question);
    expect(title(sheet+"\n"+row)).toBe(question);
    expect(title(sheet.replace('"Nuancier"',"$sujet"))).toBe(question);
    expect(title(sheet.replace("Nuancier","   "))).toBe(question);
    expect(title(sheet.replace("Nuancier","Carnet\u202e123"))).toBe(question);
    expect(title("root = Surface([c])\nc = AssignmentBoard(\"{}\", $etat)")).toBe(question);
  });

  it("picks the same name on importing this generated file", () => {
    expect(parseImportedOpenUiSnapshot(sheet, "export.openui")).toMatchObject({ ok:true, title:"Nuancier" });
    expect(parseImportedOpenUiSnapshot('root = Surface([])', "export.openui")).toMatchObject({ok:true,title:"export"});
  });

  it("extracts literal titles from ReviewDeck and single mounted instruments inside SectionGrid", () => {
    const deck = 'root = Surface([g])\ng = SectionGrid("1", [d])\nd = ReviewDeck("Tokyo street food", [], $deck, "en")\n$deck = "{}"';
    expect(title(deck)).toBe("Tokyo street food");
    expect(title('d = ReviewDeck("Japanese phrases", [], $deck, "en")')).toBe("Japanese phrases");
  });
});
