import { describe, expect, it } from "vitest";
import { reconcileActivityRefresh } from "@/context/impact/activityRefresh";
import { preservesBindings, retainsVisiblePatchState } from "@/hooks/sessionRunSafety";
import { readRefineProgram } from "./refineLists";
import { removalScope } from "./refineRemoval";
import { buildShareUrl, decodeShareHash, encodeSharePayload } from "./shareLink";
import { deriveWorkspaceVerdict, parseCandidates } from "./workspaceVerdict";
import type { SavedWorkspace } from "./workspaceStore";

const listKey = "forma.board.checklist:alpha";
const oldListKey = "checklist:Même nom";
const matrixKey = "forma.board.matrix:matrix";
const newValue = { customItems: [{ id: "my-row", label: "Ma vraie note", checked: true }], renamed: { a: "Vrai nom" } };
const oldStored = { value: newValue, componentType: "ChecklistBoard" };
const selected = [
  'root = Surface([alpha])',
  'alpha = ChecklistBoard("Même nom", [first, second])',
  '$a0 = false',
  'first = CheckItem("a", "Premier", $a0, "10 min")',
  '$a1 = true',
  'second = CheckItem("b", "Deuxième", $a1, "20 min")',
].join("\n");
const duplicate = selected.replace("[alpha]", "[alpha, bravo]") + '\nbravo = ChecklistBoard("Même nom", [])';
const moved = duplicate.replace("[alpha, bravo]", "[bravo, alpha]");
const otherOwner = selected.replaceAll("alpha", "bravo");

function workspace(code: string, state: Record<string, unknown> = {}): SavedWorkspace {
  return { id: "test", title: "Mon espace", scenarioId: "custom", code, state, patchCount: 0, updatedAt: 1 };
}

describe("real ownership through rename, removal and regeneration", () => {
  it("keeps newly authored rows with their original declaration after sibling reorder", () => {
    expect(preservesBindings(moved, { [listKey]: newValue, $a0: true }, duplicate)).toBe(true);
    const renamed = selected.replace("Même nom", "Autre titre");
    expect(retainsVisiblePatchState(selected, renamed, renamed, { [listKey]: newValue }, "Renomme la liste")).toBe(true);
  });

  it("won't reassign old title storage to a new owner or make old ambiguous data visible after one disappears", () => {
    const saved = { [oldListKey]: oldStored };
    expect(retainsVisiblePatchState(selected, duplicate, duplicate, saved, "Ajoute une autre liste")).toBe(false);
    expect(retainsVisiblePatchState(selected, otherOwner, otherOwner, saved, "Change l'ordre")).toBe(false);
    expect(retainsVisiblePatchState(duplicate, selected, selected, saved, "Supprime bravo")).toBe(false);
    expect(retainsVisiblePatchState(selected, selected, selected, saved, "Rends la page plus claire")).toBe(true);
  });

  it("targets a renamed visible item by its real owner, not a similarly titled board", () => {
    const scope = removalScope(readRefineProgram(duplicate), "supprime Vrai nom", { [listKey]: oldStored });
    expect([...scope.removed]).toEqual(["first", "$a0"]);
    const personal = removalScope(readRefineProgram(duplicate), "garde seulement Deuxième", { [listKey]: oldStored });
    expect(personal.keep).toBeUndefined(); // Must not hide an unrelated personal row to make the result look correct.
  });

  it("an activity refresh carries the actual scoped board's rows and protects a renamed source activity", () => {
    const code = selected.replaceAll("alpha", "board").replace("Même nom", "Séances");
    const key = "forma.board.checklist:board";
    const current = { [key]: oldStored };
    const rows = [
      { id: "a", name: "Premier", minutes: 10, durationKnown: true, done: false, rowIndex: 0 },
      { id: "b", name: "Deuxième", minutes: 20, durationKnown: true, done: true, rowIndex: 1 },
    ];
    expect(reconcileActivityRefresh({ code, state: current, rows, earlier: rows })?.fields).toEqual(current);
    expect(reconcileActivityRefresh({ code, state: current, rows: rows.slice(1), earlier: rows })).toBeNull();
  });
});

const matrix = [
  "root = Surface([matrix])",
  '$selection = "a"',
  'matrix = WeightedMatrix("Objets", $selection, [weight], [a])',
  '$other = "b"',
  'outside = WeightedMatrix("Objets autres", $other, [secondWeight], [b])',
  'weight = MatrixCriterion("c", "Poids", 100)',
  'secondWeight = MatrixCriterion("c2", "Rare", 100)',
  'a = MatrixCandidate("a", "Option A", "", [10], "", "")',
  'b = MatrixCandidate("b", "Option B", "", [99], "", "")',
].join("\n");

describe("limits to what users actually see", () => {
  it("ranks only options and criteria from the one visible matrix, including its own personal edits", () => {
    const state = {
      [matrixKey]: [{ id: "paper", name: "Papier", scores: [88] }],
      "forma.board.matrix:outside": [{ id: "wrong", name: "Hors matrice", scores: [100] }],
    };
    expect(parseCandidates(workspace(matrix, state)).map(row => row.name)).toEqual(["Option A", "Papier"]);
    expect(deriveWorkspaceVerdict(workspace(matrix, state))).toMatchObject({ pill: "Papier #1", numericValue: 88 });
    const multiple = matrix.replace("[matrix]", "[matrix, outside]");
    expect(deriveWorkspaceVerdict(workspace(multiple, state)).numericValue).toBeNull();
  });

  it("round-trips the two real owners, without encoding a hidden board or an invented suffix", async () => {
    const exact = { [listKey]: newValue, "forma.board.checklist:bravo": { renamed: {}, customItems: [] } };
    const token = await buildShareUrl(workspace(duplicate, exact));
    await expect(decodeShareHash(token)).resolves.toMatchObject({ ok: true, state: exact });

    const unknown = { ...exact, "unrelated.customCandidates": [{ name: "Ne doit pas partir" }] };
    const safe = await encodeSharePayload(workspace(duplicate, unknown));
    const received = await decodeShareHash(safe);
    expect(received).toMatchObject({ ok: true, state: exact });
    expect(received.ok && received.state).not.toHaveProperty("unrelated.customCandidates");
  });

  it("does not share an archived rename whose row is no longer present in its visible board", async () => {
    const attached = { [listKey]: newValue };
    const archived = { [listKey]: { ...newValue, renamed: { ...newValue.renamed, gone: "Ancienne note fictive" } } };
    await expect(buildShareUrl(workspace(selected, attached))).resolves.toMatch(/^#forma=/);
    await expect(buildShareUrl(workspace(selected, archived))).rejects.toThrow(/owner|visible|attach/i);
  });

  it("refuses a complete link when visible ownership cannot be proved, instead of sending old or hidden edits", async () => {
    await expect(buildShareUrl(workspace(duplicate, { [oldListKey]: oldStored }))).rejects.toThrow(/owner|visible|attach/i);
    await expect(buildShareUrl(workspace(selected, { "forma.board.checklist:bravo": oldStored }))).rejects.toThrow(/owner|visible|attach/i);
    const sound = await encodeSharePayload(workspace(selected, { [oldListKey]: oldStored }));
    await expect(decodeShareHash(sound)).resolves.toMatchObject({ ok: true, state: { [oldListKey]: oldStored } });
  });
});

