import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetOutilBudgetForTests } from "@/openui/components/outils/cadre/outilBudgetStore";
import { getSavedCreationById, resetSavedCreationsForTests, saveCreation, type SavedCreation } from "@/storage/savedCreations";
import { REOPENED_AUTOSAVE_DEBOUNCE_MS, autosaveReopenedCreation, createReopenedAutosaveController } from "./savedCreationSync";

const CODE_A =
  '$stAddition = ""\nadd = BillSplit("Bistro", ["You", "Maya"], ["Pasta:18:1,1"], 0, $stAddition, "en")\nroot = Surface([add])';
const CODE_B =
  '$stAddition = ""\nadd = BillSplit("Cafe", ["You", "Sam"], ["Latte:6:1,1"], 0, $stAddition, "en")\nroot = Surface([add])';

function seedBill(title: string, code: string, tip: number): SavedCreation {
  return saveCreation({ kind: "outil", toolId: "addition", title, ink: "prussian", code, state: { $stAddition: JSON.stringify({ tip }) } }).item;
}

describe("createReopenedAutosaveController — atomic debounced autosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    resetSavedCreationsForTests();
    resetOutilBudgetForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetSavedCreationsForTests();
    resetOutilBudgetForTests();
  });

  it("fires debounced autosave after REOPENED_AUTOSAVE_DEBOUNCE_MS (600 ms) into the same SavedCreation.id", () => {
    expect(REOPENED_AUTOSAVE_DEBOUNCE_MS).toBe(600);
    const creationA = seedBill("Bistro", CODE_A, 0);
    const persist = vi.fn(autosaveReopenedCreation);
    const ctrl = createReopenedAutosaveController(persist);

    // Baseline sync matches initial state — nothing queued
    ctrl.sync({ creation: creationA, code: CODE_A, state: { $stAddition: '{"tip":0}' }, streaming: false });
    expect(ctrl.getPending()).toBeNull();

    // User edits tip to 12
    ctrl.sync({ creation: creationA, code: CODE_A, state: { $stAddition: '{"tip":12}' }, streaming: false });
    expect(ctrl.getPending()?.creation.id).toBe(creationA.id);

    // Not flushed yet at 599 ms
    vi.advanceTimersByTime(REOPENED_AUTOSAVE_DEBOUNCE_MS - 1);
    expect(persist).not.toHaveBeenCalled();
    expect(getSavedCreationById(creationA.id)?.state.$stAddition).toBe('{"tip":0}');

    // Flushes cleanly at 600 ms into the same id and clears pending
    vi.advanceTimersByTime(1);
    expect(persist).toHaveBeenCalledTimes(1);
    expect(ctrl.getPending()).toBeNull();
    const saved = getSavedCreationById(creationA.id);
    expect(saved?.id).toBe(creationA.id);
    expect(saved?.state.$stAddition).toBe('{"tip":12}');
  });

  it("flushes immediately on early dispose() (< 600 ms) and makes a subsequent flushNow() a no-op", () => {
    const creationA = seedBill("Bistro", CODE_A, 0);
    const persist = vi.fn(autosaveReopenedCreation);
    const ctrl = createReopenedAutosaveController(persist);

    ctrl.sync({ creation: creationA, code: CODE_A, state: { $stAddition: '{"tip":0}' }, streaming: false });
    ctrl.sync({ creation: creationA, code: CODE_A, state: { $stAddition: '{"tip":15}' }, streaming: false });

    vi.advanceTimersByTime(200);
    expect(persist).not.toHaveBeenCalled();

    ctrl.dispose();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(ctrl.getPending()).toBeNull();
    expect(getSavedCreationById(creationA.id)?.state.$stAddition).toBe('{"tip":15}');

    // Second flushNow() and remaining timer window must not double-save
    expect(ctrl.flushNow()).toBeNull();
    vi.advanceTimersByTime(REOPENED_AUTOSAVE_DEBOUNCE_MS);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("atomically flushes A before switching A -> B (< 600 ms) without overwriting B", () => {
    const creationA = seedBill("Bistro", CODE_A, 0);
    const creationB = seedBill("Cafe", CODE_B, 5);
    const persist = vi.fn(autosaveReopenedCreation);
    const ctrl = createReopenedAutosaveController(persist);

    ctrl.sync({ creation: creationA, code: CODE_A, state: { $stAddition: '{"tip":0}' }, streaming: false });
    ctrl.sync({ creation: creationA, code: CODE_A, state: { $stAddition: '{"tip":20}' }, streaming: false });

    vi.advanceTimersByTime(150);
    expect(persist).not.toHaveBeenCalled();

    // Switch to creation B before A's debounce expires
    ctrl.sync({ creation: creationB, code: CODE_B, state: { $stAddition: '{"tip":5}' }, streaming: false });

    expect(persist).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledWith(expect.objectContaining({ creation: creationA, code: CODE_A }));
    expect(ctrl.getPending()).toBeNull();

    const savedA = getSavedCreationById(creationA.id);
    expect(savedA?.code).toContain("Bistro");
    expect(savedA?.state.$stAddition).toBe('{"tip":20}');

    const savedB = getSavedCreationById(creationB.id);
    expect(savedB?.code).toContain("Cafe");
    expect(savedB?.state.$stAddition).toBe('{"tip":5}');
    expect(savedB?.updatedAt).toBe(creationB.updatedAt);

    // Waiting past debounce must not trigger any stray write into A or B
    vi.advanceTimersByTime(REOPENED_AUTOSAVE_DEBOUNCE_MS);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("snapshots state immutably so later caller mutations do not corrupt the pending flush", () => {
    const creationA = seedBill("Bistro", CODE_A, 0);
    const ctrl = createReopenedAutosaveController();

    ctrl.sync({ creation: creationA, code: CODE_A, state: { $stAddition: '{"tip":0}' }, streaming: false });

    const mutableState: Record<string, unknown> = { $stAddition: '{"tip":10}' };
    ctrl.sync({ creation: creationA, code: CODE_A, state: mutableState, streaming: false });
    mutableState.$stAddition = '{"tip":99}';

    expect(ctrl.getPending()?.state.$stAddition).toBe('{"tip":10}');
    const saved = ctrl.flushNow();
    expect(saved?.state.$stAddition).toBe('{"tip":10}');
    expect(getSavedCreationById(creationA.id)?.state.$stAddition).toBe('{"tip":10}');
  });

  it("flushes pending snapshot A cleanly when closing creation (creation: undefined) (< 600 ms)", () => {
    const creationA = seedBill("Bistro", CODE_A, 0);
    const persist = vi.fn(autosaveReopenedCreation);
    const ctrl = createReopenedAutosaveController(persist);

    ctrl.sync({ creation: creationA, code: CODE_A, state: { $stAddition: '{"tip":0}' }, streaming: false });
    ctrl.sync({ creation: creationA, code: CODE_A, state: { $stAddition: '{"tip":22}' }, streaming: false });

    vi.advanceTimersByTime(100);
    ctrl.sync({ creation: undefined, code: "", state: {}, streaming: false });

    expect(persist).toHaveBeenCalledTimes(1);
    expect(ctrl.getPending()).toBeNull();
    expect(getSavedCreationById(creationA.id)?.state.$stAddition).toBe('{"tip":22}');

    vi.advanceTimersByTime(REOPENED_AUTOSAVE_DEBOUNCE_MS);
    expect(persist).toHaveBeenCalledTimes(1);
  });
});
