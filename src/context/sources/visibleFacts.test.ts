import { afterEach, describe, expect, it } from "vitest";
import { buildDayProgram } from "@/day/program";
import { clearTabDrafts } from "@/engine/tabDraft";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { saveTablePoint } from "@/openui/components/interactive/tablePoint";
import { listWorkspaceFacts } from "./visibleFacts";

let count = 0;
const used = new Set<string>();
function saved(code: string, partial: Partial<SavedWorkspace> = {}): SavedWorkspace {
  const id = "facts-synthetic-" + ++count;
  used.add(id);
  return { id, title: "Atelier fictif", scenarioId: "live", code, state: {}, patchCount: 0, updatedAt: 10, ...partial };
}
afterEach(() => { for (const id of used) clearTabDrafts(id); used.clear(); });

const columns = ["Pigment", "Volume", "Rayon"] as const;
const base = [
  '$tableSelected = ""',
  'root = Surface([table])',
  'table = DataTable("Copie de travail", ["Pigment", "Volume", "Rayon"], [violet, blue], $tableSelected)',
  'violet = TableRow("private-id-violet", ["Indigo", "0,025 L", "HORS-CHOIX"])',
  'blue = TableRow("private-id-blue", ["Indigo", "12 mL", "A2"])',
].join("\n");
const row = { id: "private-id-blue", statement: "blue" };
const pickVolume = (ws: SavedWorkspace) => saveTablePoint({ owner: ws.id, table: "table", columns }, row, 1);
const point = (ws: SavedWorkspace) => ({ ...ws, state: { ...ws.state, $tableSelected: row.id } });

describe("a person selects an exact cell, not a whole workspace", () => {
  it("offers the selected column first, then the selected row's other literals, in an autonomous local working table", () => {
    const ws = point(saved(base, {
      scenarioId: "working-table", localOnly: true, note: "NOTE-PRIVATE", prompt: "PROMPT-PRIVATE",
      state: { $sourceSecret: "SOURCE-PRIVATE", $metadata: { name: "RAW-OBJECT" } },
    }));
    expect(pickVolume(ws)).toBe(true);
    const list = listWorkspaceFacts(ws, "fr");
    expect(list[0]).toMatchObject({ label: "Volume", value: "12 mL", hint: "Indigo", preferred: true });
    expect(list).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "Pigment", value: "Indigo", hint: "Indigo" }),
      expect.objectContaining({ label: "Rayon", value: "A2", hint: "Indigo" }),
    ]));
    expect(new Set(list.map(fact => fact.key)).size).toBe(list.length);
    expect(list.every(fact => /^[a-f0-9]{16}$/u.test(fact.key))).toBe(true);
    expect(JSON.stringify(list)).not.toMatch(/private-id|HORS-CHOIX|0,025 L|SOURCE-PRIVATE|RAW-OBJECT|NOTE-PRIVATE|PROMPT-PRIVATE|\$tableSelected/);
  });

  it("keeps the same identity after an edit, a reorder, and a change of interface language", () => {
    const ws = point(saved(base));
    pickVolume(ws);
    const pick = listWorkspaceFacts(ws, "fr").find(fact => fact.label === "Volume");
    expect(pick).toMatchObject({ value: "12 mL", preferred: true });
    const code = base.replace("[violet, blue]", "[blue, violet]").replace("12 mL", "21 mL").replace('["Indigo", "21 mL", "A2"]', '["Indigo renamed", "21 mL", "A2"]');
    const moved = listWorkspaceFacts({ ...ws, code, patchCount: 2, updatedAt: 99 }, "en").find(fact => fact.label === "Volume");
    expect(moved).toMatchObject({ key: pick?.key, value: "21 mL", hint: "Indigo renamed", preferred: true });
    const schema = code.replace('["Pigment", "Volume", "Rayon"]', '["Pigment", "Rayon", "Volume"]')
      .replace('["Indigo", "0,025 L", "HORS-CHOIX"]','["Indigo", "HORS-CHOIX", "0,025 L"]')
      .replace('["Indigo renamed", "21 mL", "A2"]','["Indigo renamed", "A2", "21 mL"]');
    const changedColumns = listWorkspaceFacts({ ...ws, code: schema }, "en").find(fact => fact.label === "Volume");
    expect(changedColumns).toMatchObject({ key: pick?.key, value: "21 mL" });
    expect(changedColumns?.preferred).not.toBe(true);
    const another = point(saved(base));
    expect(listWorkspaceFacts(another, "fr").find(fact => fact.label === "Volume")?.key).not.toBe(pick?.key);
  });

  it("drops the point when the reactive selection changed or when the named statement was replaced", () => {
    const ws = point(saved(base));
    pickVolume(ws);
    for (const stale of [
      { ...ws, state: { $tableSelected: "" } },
      { ...ws, state: { $tableSelected: "not-a-row" } },
      { ...ws, state: { $tableSelected: "private-id-violet" } },
      { ...ws, code: base.replaceAll(/\bblue\b/g, "renamed").replace("private-id-renamed", row.id) },
    ]) {
      expect(listWorkspaceFacts(stale, "fr").some(fact => fact.preferred)).toBe(false);
    }
    expect(listWorkspaceFacts({ ...ws, state: { $tableSelected: "" } }, "fr").map(fact => fact.label)).toEqual(["Titre"]);
  });

  it.each([
    ["duplicate row id", (s: string) => s.replace("private-id-violet", row.id)],
    ["duplicate row declaration", (s: string) => s + '\nblue = TableRow("private-id-blue", ["Indigo", "999 mL", "A2"])'],
    ["case-folded same column", (s: string) => s.replace('"Rayon"', '" volume "')],
    ["duplicated table mount", (s: string) => s.replace("Surface([table])", "Surface([table, table])")],
    ["access closed behind details", (s: string) => s.replace("Surface([table])", 'Surface([details])\ndetails = Disclosure("Détails", [table])')],
    ["unsupported nested control panel", (s: string) => s.replace("Surface([table])",
      'Surface([outer])\nouter = ControlPanel("Frame", [inner])\ninner = ControlPanel("Not a permitted child", [table])')],
    ["grid with an invalid schema", (s: string) => s.replace("Surface([table])",
      'Surface([outer])\nouter = SectionGrid("15", [table])')],
    ["orphan", (s: string) => s.replace("Surface([table])", "Surface([])")],
    ["source reference", (s: string) => s.replace('["Indigo", "12 mL", "A2"])', '["Indigo", "12 mL", "A2"], null, null, "PRIVATE-SOURCE-ID")')],
    ["nonliteral", (s: string) => s.replace('"12 mL"', '$rawQuantity') + '\n$rawQuantity = "12 mL"'],
  ] as const)("never guesses or copies a value when visibility is unproven: %s", (_label, change) => {
    const ws = point(saved(change(base)));
    pickVolume(ws);
    expect(listWorkspaceFacts(ws, "fr").map(fact => fact.label)).toEqual(["Titre"]);
  });

  it("does not turn private work into a generic table just because it has visible cells or the expected scenario name", () => {
    const hidden = base + '\nterminal = MetricTile("SECRET-RESULT", "SECRET-HIDDEN", null, null, "SRC-PRIVATE")';
    const mixed = base.replace("Surface([table])", 'Surface([table, other])\nother = MetricStrip([metric])\nmetric = MetricTile("SECRET-RESULT", "SECRET-MIXED")');
    const examples = [
      point(saved(base, { localOnly: true, note: "PRIVATE-NOTE" })),
      point(saved(hidden, { localOnly: true, scenarioId: "working-table", note: "PRIVATE-NOTE" })),
      point(saved(mixed, { localOnly: true, scenarioId: "working-table", note: "PRIVATE-NOTE" })),
    ];
    for (const ws of examples) {
      pickVolume(ws);
      const facts = listWorkspaceFacts(ws, "fr");
      expect(facts.map(fact => fact.label)).toEqual(["Titre"]);
      expect(JSON.stringify(facts)).not.toMatch(/SECRET|PRIVATE|12 mL/);
    }
  });
});

describe("ordinary visible facts", () => {
  const code = [
    'root = Surface([panel, metrics, hidden])',
    'panel = ControlPanel("Réglages", [amount, quality, show])',
    'amount = SliderControl("do-not-copy-control-id", "Volume affiché", $volume, 0, 20, 0.5, null, "mL")',
    'quality = SelectControl("do-not-copy-choice-id", "Finition", $finish, ["Mate", "Satinée"])',
    'show = ToggleSwitch("do-not-copy-toggle-id", "Comparaison", $compare, "NOT-A-SELECTED-FACT")',
    'metrics = MetricStrip([validMetric, protectedMetric])',
    'validMetric = MetricTile("Résultat affiché", "Cuve prête")',
    'protectedMetric = MetricTile("SOURCE-METRIC-KEY", "SOURCE-METRIC-VALUE", null, null, "private-table")',
    'hidden = Disclosure("Détails", [closed])',
    'closed = SliderControl("private-control", "CLOSED-KEY", $closed, 0, 100, 1)',
    'orphan = MetricTile("ORPHAN-KEY", "ORPHAN-VALUE")',
    '$volume = 3', '$finish = "Mate"', '$compare = true', '$closed = 9', '$ghost = "GHOST-VALUE"',
  ].join("\n");

  it("uses rendered labels, exactly the selected display, and only trustworthy current controls", () => {
    const ws = saved(code, { title: "Essai", note: "Garder la finition satinée", prompt: "BURIED-PROMPT",
      state: { $volume: 21.5, $finish: "Satinée", $compare: false, $private: "CANNOT-EXTRACT" } });
    const fr = listWorkspaceFacts(ws, "fr"), en = listWorkspaceFacts(ws, "en");
    const entries = (facts: typeof fr) => Object.fromEntries(facts.map(({ label, value }) => [label, value]));
    expect(entries(fr)).toEqual({
      Titre: "Essai", "Note de décision": "Garder la finition satinée", "Volume affiché": "20 mL",
      Finition: "Satinée", Comparaison: "Non", "Résultat affiché": "Cuve prête",
    });
    expect(entries(en)).toMatchObject({ Title: "Essai", "Decision note": "Garder la finition satinée", Comparaison: "No" });
    expect(en.find(fact => fact.label === "Title")?.key).toBe(fr.find(fact => fact.label === "Titre")?.key);
    expect(JSON.stringify([fr, en])).not.toMatch(/do-not-copy|PRIVATE|SOURCE|BURIED|CLOSED|ORPHAN|GHOST|NOT-A-SELECTED|CANNOT-EXTRACT|\$volume/);
    const defaultAndDifferent = listWorkspaceFacts({ ...ws, state: {} }, "fr");
    expect(defaultAndDifferent.find(fact => fact.label === "Volume affiché")).toMatchObject({
      value: "3 mL", key: fr.find(fact => fact.label === "Volume affiché")?.key,
    });
  });

  it("does not leak an out-of-schema selection or claim a shared controller as a unique quantity", () => {
    const ws = saved(code.replace("[amount, quality, show]", "[amount, other, quality, show]") +
      '\nother = SliderControl("other", "Another amount", $volume, 0, 100, 1, null, "L")',
    { state: { $finish: "INVALID-OPTION-SECRET" } });
    const fr = listWorkspaceFacts(ws, "fr");
    expect(fr.map(fact => fact.label)).not.toEqual(expect.arrayContaining(["Volume affiché", "Another amount"]));
    expect(JSON.stringify(fr)).not.toMatch(/INVALID-OPTION-SECRET|Another amount|Volume affiché/);
  });

  it("does not assign a visible amount to two controls sharing its writer with a different meaning", () => {
    const ws = saved(code.replace("Surface([panel, metrics, hidden])", "Surface([panel, metrics, hidden, duration])") +
      '\nduration = DayMeasure("Jours de séchage", $volume, 99, "fr")');
    expect(listWorkspaceFacts(ws, "fr").map(fact => fact.label)).not.toContain("Volume affiché");
  });

  it("keeps only the already-public-facing verdict of a protected tool, never an unrelated metric", () => {
    const day = buildDayProgram("Je dois poster ma démo à 18 h. Il est 15 h. Montage 90 min, sous-titres 30 min, export 25 min, publication 10 min. Je suis en réunion de 16 h à 16 h 30. Est-ce que ça passe ?")!;
    const ws = saved(day.code, { state: { ...day.initialState, $secret: "canary-state" }, note: "canary-note" });
    const facts = listWorkspaceFacts(ws, "fr");
    expect(facts.map(({ label }) => label)).toEqual(["Titre", "Résultat"]);
    expect(facts.find(({ label }) => label === "Résultat")?.value).toContain("18:05");
    expect(JSON.stringify(facts)).not.toMatch(/canary|Montage|\$day/);
    const orphanOnly = saved('root = Surface([])\nhidden = MetricTile("NOT ACTUALLY VISIBLE", "DO NOT COPY")');
    expect(listWorkspaceFacts(orphanOnly, "en").map(({ label }) => label)).toEqual(["Title"]);
  });
});
