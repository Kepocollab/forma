import { createParser, createStore, evaluateRoot, isReactiveAssign } from "@openuidev/lang-core";
import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormaHostContext } from "@/openui/hostContext";
import { formaLibrary as library } from "@/openui/library";
import { buildDayProgram, buildEmptyDay } from "./index";

const program = buildDayProgram("Il est 15h. Livraison à 18h. Montage 90 min, sous-titres 30 min, export 25 min, publication 10 min. Réunion de 16h à 16h30.")!;

// React's store hydrates in an effect. Use literals for SSR and actual reactive fields in evaluateRoot.
function render(overrides: Record<string, unknown> = {}, readOnly = false) {
  const values = Object.values({ ...program.initialState, ...overrides }).map((value) => JSON.stringify(value));
  const code = `root = Surface([day])\nday = DayPlanner(${values.join(", ")})`;
  const host = { readOnly, run: null, progress: null, stop: () => {}, regenerate: () => {}, workspaceId: "test" };
  return renderToStaticMarkup(
    <FormaHostContext.Provider value={host}>
      <Renderer response={code} library={library} publishObservability={false} />
    </FormaHostContext.Provider>,
  );
}

describe("OpenUI DayPlanner", () => {
  it("parses the generated surface and binds every editable property", () => {
    const result = createParser(library.toJSONSchema(), library.root).parse(program.code);
    expect(result.meta.errors).toEqual([]);
    expect(result.meta.orphaned).toEqual([]);
    expect(result.meta.unresolved).toEqual([]);
    expect(result.meta.incomplete).toBeFalsy();
    const store = createStore();
    store.initialize(result.stateDeclarations, program.initialState);
    const root = evaluateRoot(result, { library, store, ctx: { getState: (name) => store.get(name), resolveRef: () => undefined } });
    const children = root?.props.children;
    if (!Array.isArray(children) || !children[0]) throw new Error("Missing planner");
    const fields = Object.values(children[0].props).filter(isReactiveAssign).map((field) => field.target);
    expect(fields).toEqual(Object.keys(program.initialState));
  });

  it("renders the real finish, split slots and a voluntary correction", () => {
    const html = render();
    expect(html).toContain("18:05");
    expect(html).toContain("5 min de retard");
    expect(html).toContain("15:00–16:00");
    expect(html).toContain("16:30–17:00");
    expect(html).toContain("85 min");
    expect(html).toContain(".ics");
  });

  it("shows a restored edit with an undo and the recomputed finish", () => {
    const html = render({ $dayTasks: "85~90 Montage|30 Sous-titres|25 Export|10 Publication" });
    expect(html).toContain("Juste à temps");
    expect(html).toContain("90 min");
    expect(html).not.toContain("18:05");
  });

  it("asks for the missing start without exporting a guessed calendar", () => {
    const html = render({ $dayStart: "" });
    expect(html).toContain("À quelle heure commencer");
    expect(html).not.toContain("18:05");
    expect(html).not.toContain(".ics");
  });

  it("offers a verified latest start without filling the form or creating an export", () => {
    const html = render({ $dayStart: "" });
    expect(html).toContain("Début au plus tard : 14:55");
    expect(html).toContain('data-testid="day-use-latest"');
    expect(html).toContain("Fixer le début à 14:55");
    expect(html).not.toContain('value="14:55"');
    expect(html).not.toContain("day-calendar");
    const english = render({ $dayStart: "", $dayLang: "en", $daySplit: false });
    expect(english).toContain("Latest start: 14:30");
    expect(english).toContain("Finish 17:35");
    expect(english).toContain("Set start to 14:30");
  });

  it("keeps a feasible start and offers no misleading action for unavailable days", () => {
    const early = render({ $dayStart: "13:00" });
    expect(early).toContain("Début au plus tard : 14:55");
    expect(early).not.toContain("day-use-latest");
    expect(render()).not.toContain("day-latest-start");
    expect(render({ $dayStart: "" }, true)).not.toContain("day-use-latest");
    expect(render({ $dayStart: "", $dayTasks: "? Export" })).not.toContain("day-latest-start");
    const impossible = render({ $dayStart: "", $dayDeadline: "02:30" });
    expect(impossible).toContain("Aucun début possible");
    expect(impossible).not.toContain("day-use-latest");
  });

  it("marks midnight end bounds as valid without accepting reversed times", () => {
    const html = render({ $dayStart: "18:00", $dayDeadline: "00:00", $dayBusy: "23:00-00:00 Réunion" });
    expect(html).not.toContain('aria-invalid="true"');
    const invalid = render({ $dayStart: "18:00", $dayDeadline: "17:59", $dayBusy: "23:00-22:59 Réunion" });
    expect(invalid.match(/aria-invalid="true"/g)).toHaveLength(2);
  });

  it("shows a next-day finish without fictional time capacity or a cutoff marker", () => {
    const html = render({ $dayStart: "23:40", $dayDeadline: "", $dayTasks: "35 Inspection|20 Rangement", $dayBusy: "" });
    expect(html).toContain("Fin 00:35 le lendemain");
    expect(html).toContain('data-testid="day-calendar"');
    for (const token of ["disponibles", "Juste à temps", "dy-pin", "day-latest-start", "day-trim"]) {
      expect(html).not.toContain(token);
    }
    expect(html).not.toContain('aria-invalid="true"');
  });

  it("makes the date rollover explicit after restoring a night deadline", () => {
    const state = { $dayStart: "23:40", $dayTasks: "35 Inspection|20 Rangement", $dayBusy: "23:55-00:20+1 Réunion" };
    const restored = render({ ...state, $dayDeadline: "01:10+1" });
    expect(restored).toContain("Fin 01:00 le lendemain");
    expect(restored).toContain("Limite le lendemain");
    expect(restored).toContain("Fin de Réunion le lendemain");
    expect(restored).not.toContain('aria-invalid="true"');
    const ambiguous = render({ ...state, $dayDeadline: "01:10" });
    expect(ambiguous).toContain("préciser");
    expect(ambiguous).toContain('aria-invalid="true"');
    expect(ambiguous).not.toContain('data-testid="day-calendar"');
  });

  it("disables changes while locked", () => {
    const html = render({}, true);
    expect(html).toMatch(/<fieldset[^>]*disabled/);
    expect(html).not.toContain("85 min");
    expect(html).not.toContain('role="slider"');
  });

  it("opens an empty day directly on an editable first task with no example or fictitious ETA", () => {
    const state = buildEmptyDay("fr", new Date(2026, 11, 12, 8, 41)).initialState;
    const html = render(state);
    expect(html).toContain("9 h disponibles");
    expect(html).toContain('aria-label="Nouvelle tâche"');
    expect(html).toContain('aria-label="Durée en minutes"');
    expect(html).toContain('aria-label="Ajuster le début"');
    expect(html).toContain('aria-label="Ajuster la limite"');
    expect(html).toContain("Bloquer un créneau");
    expect(html).not.toContain("Montage");
    expect(html).not.toContain("min prévues");
    expect(html).not.toContain(".ics");
    expect(render(state, true)).not.toContain("Nouvelle tâche");
  });

  it("restores dated checks, remaining time and a pending new task", () => {
    const state = { $dayDate: "2026-12-12", $dayTasks: "90!2026-12-12 Montage|25 Export|+15 Brouillon" };
    const html = render(state);
    expect(html).toContain("25 min restantes");
    expect(html).toContain('aria-label="Terminer Montage"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('value="Brouillon"');
    expect(html).not.toContain("Ajuster Montage");
    expect(html).toContain("Ajuster Export");
    expect(render({ ...state, $dayDate: "2026-12-13" })).not.toContain('aria-checked="true"');
  });

  it("names a blocked slot and reorders tasks with plain Up / Down buttons", () => {
    const html = render();
    expect(html).toContain("Tâches du jour");
    expect(html).toContain("Couper autour des réunions");
    expect(html).toContain('aria-label="Nom du créneau 1"');
    expect(html).toContain('value="Réunion"');
    expect(html).toContain('aria-label="Monter Montage"');
    expect(html).toContain('aria-label="Descendre Sous-titres"');
    expect(html).toMatch(/<button[^>]*disabled[^>]*aria-label="Monter Montage"/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*aria-label="Descendre Publication"/);
    const english = render({ $dayLang: "en" });
    expect(english).toMatch(/Today(?:'|&#x27;|’)s tasks/);
    expect(english).toContain("Split around meetings");
    expect(render({}, true)).toMatch(/<button[^>]*disabled[^>]*aria-label="Monter Montage"/);
  });

  it("has a real end state with no phantom calendar events or unnecessary edits", () => {
    const html = render({ $dayDate: "2026-12-12", $dayTasks: "15!2026-12-12 Envoi" });
    expect(html).toContain("Journée terminée");
    expect(html).not.toContain(".ics");
    expect(html).not.toContain("Ajuster Envoi");
  });
});
