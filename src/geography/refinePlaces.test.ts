import { describe, expect, it } from "vitest";
import { readPlaces } from "./places";
import { refinePlaceBoard, type PlaceRefineResult } from "./refinePlaces";

const map = [
  "root = Surface([heading, board])",
  'heading = SurfaceHeader("Atelier")',
  '$myPlaces = ""',
  'board = PlaceBoard(["Lyon","Paris","Porto"], "fr", $myPlaces)',
].join("\n");
const original = readPlaces(["Lyon", "Paris", "Porto"], "");
const edits = { $myPlaces: JSON.stringify(original), $days: 12 };

function applied(result: PlaceRefineResult | null) {
  expect(result?.kind).toBe("apply");
  if (result?.kind !== "apply") throw new Error("No saved edit");
  expect(Object.keys(result.stateChanges)).toEqual(["$myPlaces"]);
  return readPlaces([], result.stateChanges.$myPlaces);
}

describe("map commands are local and target a single state value", () => {
  it("adds a full address as unresolved text without any coordinates", () => {
    const next = applied(refinePlaceBoard(map, edits, "Ajoute «12 rue des Lilas, Lyon» sur la carte."));
    expect(next.rows).toEqual([...original.rows, { id: "p4", label: "12 rue des Lilas, Lyon", revision: 0 }]);
    expect(next.selected).toBe("p4");
    expect(next.next).toBe(5);
    expect(edits.$myPlaces).toBe(JSON.stringify(original));
  });

  it("removes precisely the explicitly named row number", () => {
    const next = applied(refinePlaceBoard(map, edits, "Please remove place #2."));
    expect(next.rows).toEqual([original.rows[0], original.rows[2]]);
    expect(next.next).toBe(4);
  });

  it.each(["Déplace Porto en position 1.", "Move Porto to position 1.", "Move Porto before Lyon."])(
    "moves only list order, retaining the ID and revision: %s", instruction => {
      const current = { ...original, rows: [original.rows[0]!, original.rows[1]!, { ...original.rows[2]!, revision: 3 }] };
      const next = applied(refinePlaceBoard(map, { ...edits, $myPlaces: JSON.stringify(current) }, instruction));
      expect(next.rows).toEqual([current.rows[2], current.rows[0], current.rows[1]]);
      expect(next.selected).toBe("p3");
    },
  );

  it.each(["Remplace Porto par Braga.", 'Replace "Porto" with "Braga".'])(
    "replaces the label without reusing its verification: %s", instruction => {
      const next = applied(refinePlaceBoard(map, edits, instruction));
      expect(next.rows).toEqual([original.rows[0], original.rows[1], { id: "p3", label: "Braga", revision: 1 }]);
      expect(next.selected).toBe("p3");
    },
  );

  it("keeps a quoted address verbatim even if it contains a command separator", () => {
    const next = applied(refinePlaceBoard(map, edits, 'Replace "Paris" with "12 With a View Lane, Bristol".'));
    expect(next.rows[1]).toEqual({ id: "p2", label: "12 With a View Lane, Bristol", revision: 1 });
    expect(next.selected).toBe("p2");
  });

  it("uses the current live value even if the OpenUI program still has the old place list", () => {
    const edited = { ...original, rows: [{ id: "p1", label: "Nantes", revision: 2 }] };
    expect(applied(refinePlaceBoard(map, { $myPlaces: JSON.stringify(edited) }, "Retire Nantes.")).rows).toEqual([]);
    expect(refinePlaceBoard(map, { $myPlaces: JSON.stringify(edited) }, "Retire Lyon.")?.kind).toBe("clarify");
  });

  it.each([
    "Ajoute Lyon.", "Replace Porto with Lyon.", "Déplace Lyon à Marseille.", "Retire le lieu 9",
    "Ajoute Lyon et retire Paris.", "Add 10.1, 21.3.", "Add it.",
  ])("does not apply an ambiguous, duplicate or unsafe edit: %s", instruction => {
    expect(refinePlaceBoard(map, edits, instruction)?.kind).toBe("clarify");
  });

  it("never guesses between homonymous rows; a numbered request still works", () => {
    const state = readPlaces(["Victoria", "Victoria"], "");
    const current = { $myPlaces: JSON.stringify(state) };
    expect(refinePlaceBoard(map, current, "Retire Victoria.")?.kind).toBe("clarify");
    expect(applied(refinePlaceBoard(map, current, "Retire le lieu 2.")).rows).toEqual([state.rows[0]]);
  });

  it("will not reset malformed saved places or write through a shared state binding", () => {
    expect(refinePlaceBoard(map, { $myPlaces: "incorrect" }, "Add Annecy.")?.kind).toBe("clarify");
    const shared = map.replace("Surface([heading, board])", "Surface([heading, board, other])")
      + '\nother = SurfaceHeader($myPlaces)';
    expect(refinePlaceBoard(shared, edits, "Ajoute Annecy.")?.kind).toBe("clarify");
    const twoMaps = map.replace("Surface([heading, board])", "Surface([heading, board, other])")
      + '\n$other = ""\nother = PlaceBoard(["Marseille"], "fr", $other)';
    expect(refinePlaceBoard(twoMaps, edits, "Ajoute Annecy.")?.kind).toBe("clarify");
    expect(refinePlaceBoard('root = Surface([heading])\nheading = SurfaceHeader("PlaceBoard(")', {}, "Ajoute Annecy.")).toBeNull();
  });
});
