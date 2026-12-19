import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NotebookState } from "@/openui/components/notebook/notebookModel";
import { buildCreationPreview, buildNotebookPreview, extractSingleToolProgram, formatRelativeTime } from "./creationPreview";
import {
  CREATIONS_STORAGE_KEY, cleanCreationTitle, deleteCreation, getSavedCreationById,
  getSavedCreations, renameCreation, resetSavedCreationsForTests, restoreCreation, saveCreation,
  syncSavedCreationsFromStorage,
} from "./savedCreations";
const store = new Map<string, string>();
const storage: Storage = {
  get length() { return store.size; },
  clear: () => { store.clear(); },
  getItem: (key: string) => store.get(key) ?? null,
  key: (index: number) => Array.from(store.keys())[index] ?? null,
  removeItem: (key: string) => { store.delete(key); },
  setItem: (key: string, value: string) => { store.set(key, String(value)); },
};
beforeEach(() => {
  store.clear();
  try { Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true }); } catch { /* jsdom fallback */ }
  resetSavedCreationsForTests();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-16T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});
describe("saved creations store", () => {
  it("cleans titles and strips extensions safely", () => {
    expect(cleanCreationTitle("  Budget_2026.md  ")).toBe("Budget 2026");
    expect(cleanCreationTitle("notes.json.txt")).toBe("notes");
    expect(cleanCreationTitle("   ")).toBe("Création");
    expect(cleanCreationTitle(".csv", "Fallback")).toBe("Fallback");
    expect(cleanCreationTitle("x".repeat(80))).toHaveLength(60);
  });
  it("saves, persists, stays referentially stable and sorts newest first", () => {
    const first = saveCreation({ kind: "outil", toolId: "courses", title: "Courses", code: 'c = ShoppingList("Courses", ["Lait"], $c, "fr")', state: { items: [{ label: "Lait" }] } });
    expect(first.updated).toBe(false);
    const snap = getSavedCreations();
    expect(getSavedCreations()).toBe(snap);
    expect(Object.isFrozen(snap)).toBe(true);
    expect(JSON.parse(store.get(CREATIONS_STORAGE_KEY) ?? "[]")).toHaveLength(1);
    vi.setSystemTime(new Date("2026-12-16T10:00:05Z"));
    const second = saveCreation({ kind: "notebook", title: "Carnet", code: 'nb = NotebookBoard("Carnet", "lined", [], $n, "fr")' });
    expect(getSavedCreations().map((c) => c.id)).toEqual([second.item.id, first.item.id]);
    expect(getSavedCreations()).not.toBe(snap);
  });
  it("updates by id preserving createdAt and dedups rapid spam", () => {
    const created = saveCreation({ id: "perso-1", kind: "outil", toolId: "minuteur", title: "Minuteur", code: "t = KitchenTimer(...)" });
    vi.setSystemTime(Date.now() + 5000);
    const updated = saveCreation({ id: "perso-1", kind: "outil", toolId: "minuteur", title: "Minuteur 2", code: "t = KitchenTimer(...)" });
    expect(updated.updated).toBe(true);
    expect(updated.item.createdAt).toBe(created.item.createdAt);
    expect(updated.item.updatedAt).toBe(Date.now());
    expect(getSavedCreations()).toHaveLength(1);
    vi.setSystemTime(Date.now() + 10000);
    const spamA = saveCreation({ kind: "outil", toolId: "courses", title: "Liste", code: "c = ShoppingList(...)" });
    vi.setSystemTime(Date.now() + 500);
    const spamB = saveCreation({ kind: "outil", toolId: "courses", title: "Liste", code: "c = ShoppingList(...)" });
    expect(spamB.updated).toBe(true);
    expect(spamB.item.id).toBe(spamA.item.id);
    expect(getSavedCreations()).toHaveLength(2);
    const distinct = saveCreation({ kind: "outil", toolId: "courses", title: "Autre", code: "c = ShoppingList(...)" });
    expect(distinct.updated).toBe(false);
  });
  it("renames, deletes and restores creations", () => {
    const { item } = saveCreation({ kind: "dev", title: "Diff", code: 'd = DiffView("a", "b")' });
    expect(renameCreation(item.id, "   ")).toBeNull();
    expect(getSavedCreations()[0]?.title).toBe("Diff");
    const renamed = renameCreation(item.id, "Nouveau_titre.md");
    expect(renamed?.title).toBe("Nouveau titre");
    expect(deleteCreation(item.id)).not.toBeNull();
    expect(getSavedCreations()).toHaveLength(0);
    const restored = restoreCreation(renamed!);
    expect(restored.id).toBe(item.id);
    expect(getSavedCreations()[0]?.id).toBe(item.id);
    expect(getSavedCreations()[0]?.createdAt).toBe(item.createdAt);
    expect(getSavedCreations()[0]?.updatedAt).toBe(renamed?.updatedAt);
    expect(getSavedCreationById(item.id)?.title).toBe("Nouveau titre");
  });
  it("scrubs secret leaks from state and snapshots", () => {
    const token = ["monid", "live", "AbCdEfGhIjKlMnOpQrSt"].join("_");
    const { item } = saveCreation({
      kind: "outil", toolId: "courses", title: "Privé",
      code: 'c = ShoppingList("Courses", [], $c, "fr")',
      state: { safe: "Lait", leaked: `token ${token}`, nested: { ok: 1 } },
      toolStateSnapshot: { v: 1, token },
    });
    expect(item.state).toEqual({ safe: "Lait", nested: { ok: 1 } });
    expect(item.state.leaked).toBeUndefined();
    expect(item.toolStateSnapshot).toBeUndefined();
    expect(store.get(CREATIONS_STORAGE_KEY) ?? "").not.toContain(token);
    const kept = saveCreation({ kind: "workspace", toolId: "drive", title: "Fichiers", code: 'd = DriveBoard([])', toolStateSnapshot: { v: 1, data: { files: [] } } });
    expect(kept.item.toolStateSnapshot).toEqual({ v: 1, data: { files: [] } });
  });
  it("caps saved creations at 60 newest", () => {
    for (let i = 0; i < 65; i += 1) {
      vi.setSystemTime(1_800_000_000_000 + i * 5000);
      saveCreation({ kind: "rich", title: `Création ${i}`, code: `t = RichCard("${i}")` });
    }
    const list = getSavedCreations();
    expect(list).toHaveLength(60);
    expect(list[0]?.title).toBe("Création 64");
    expect(list[59]?.title).toBe("Création 5");
    expect(list.some((c) => c.title === "Création 0")).toBe(false);
  });
  it("syncs external localStorage writes before mutating so windows never overwrite each other", () => {
    const first = saveCreation({ kind: "notebook", title: "Accueil", code: 'n = NotebookBoard("A", "lined", [], $n, "fr")' });
    const external = {
      v: 1, id: "cr-overlay-ext", kind: "outil", toolId: "minuteur", title: "Bureau", ink: "amber",
      code: 't = KitchenTimer("Bureau", 10, $t, "fr")', state: {}, preview: { kind: "outil", lines: ["10:00"] },
      createdAt: Date.now() + 1000, updatedAt: Date.now() + 1000,
    };
    store.set(CREATIONS_STORAGE_KEY, JSON.stringify([external, first.item]));
    expect(syncSavedCreationsFromStorage().map((c) => c.id)).toEqual(["cr-overlay-ext", first.item.id]);
    vi.setSystemTime(Date.now() + 2000);
    const third = saveCreation({ kind: "rich", title: "Nouveau", code: 'r = RichCard("x")' });
    expect(getSavedCreations().map((c) => c.id)).toEqual([third.item.id, "cr-overlay-ext", first.item.id]);
  });
});
describe("creation previews", () => {
  it("builds notebook previews with tasks, freeText, paper and page count", () => {
    const nb: NotebookState = {
      paperStyle: "grid", activeIdx: 0,
      pages: [
        { id: "p1", title: "Vide", rows: [], freeText: "", paperStyle: "lined" },
        {
          id: "p2", title: "Jour", paperStyle: "grid",
          rows: [
            { id: "r1", kind: "section", text: "matin" },
            { id: "r2", kind: "task", text: "Café", done: true },
            { id: "r3", kind: "task", text: "Courir" },
            { id: "r4", kind: "bullet", text: "Lire" },
          ],
          freeText: "\nNote libre\nDeuxième ligne",
        },
      ],
    };
    const preview = buildNotebookPreview(nb);
    expect(preview.kind).toBe("notebook");
    expect(preview.headline).toBe("1 / 2");
    expect(preview.doneCount).toBe(1);
    expect(preview.totalCount).toBe(2);
    expect(preview.paperStyle).toBe("grid");
    expect(preview.pageCount).toBe(2);
    expect(preview.lines).toEqual(["MATIN", "[x] Café", "[ ] Courir", "• Lire", "Note libre"]);
  });
  it("isolates one tool from a multi-tool Surface", () => {
    const program = [
      '$t = ""', '$c = ""',
      't = KitchenTimer("Pâtes", 10, $t, "fr")',
      'c = ShoppingList("Courses", ["Lait"], $c, "fr")',
      "root = Surface([t, c])",
    ].join("\n");
    expect(extractSingleToolProgram(program, "KitchenTimer")).toBe(['$t = ""', 't = KitchenTimer("Pâtes", 10, $t, "fr")', "root = Surface([t])"].join("\n"));
    expect(extractSingleToolProgram(program, "ShoppingList")).toBe(['$c = ""', 'c = ShoppingList("Courses", ["Lait"], $c, "fr")', "root = Surface([c])"].join("\n"));
    expect(extractSingleToolProgram(program, "Missing")).toBe(program.trim());
    const single = 'root = Surface([t])\nt = KitchenTimer("A", 1, $t, "fr")';
    expect(extractSingleToolProgram(single, "KitchenTimer")).toBe(single);
    const helper = ["arr = [1, 2]", '$s = ""', 'c = Chart("x", arr, $s, "fr")', "z = Other()", "root = Surface([c, z])"].join("\n");
    expect(extractSingleToolProgram(helper, "Chart")).toBe(["arr = [1, 2]", '$s = ""', 'c = Chart("x", arr, $s, "fr")', "root = Surface([c])"].join("\n"));
  });
  it("extracts structured items and envelopes from wrapped snapshots", () => {
    const wrapped = { v: 1, data: { items: [{ label: "Lait", done: true, qty: 2 }, { label: "Œufs", done: false }] } };
    const preview = buildCreationPreview({ kind: "outil", toolId: "courses", state: { $stCourses: "{}" }, toolStateSnapshot: wrapped });
    expect(preview.lines).toEqual(["[x] Lait ×2", "[ ] Œufs"]);
    expect(preview.headline).toBe("1/2");
    const env = buildCreationPreview({ kind: "outil", toolId: "enveloppes", toolStateSnapshot: { v: 1, data: { envelopes: [{ name: "Courses", left: 60, budget: 100 }, { name: "Sorties", left: 25, budget: 50 }] } } });
    expect(env.lines).toEqual(["Courses · 60 €", "Sorties · 25 €"]);
    expect(env.bars).toEqual([60, 50]);
  });
  it("formats relative time in FR and EN", () => {
    const now = 1_800_000_000_000;
    expect(formatRelativeTime(now - 10_000, "fr", now)).toBe("À l’instant");
    expect(formatRelativeTime(now - 10_000, "en", now)).toBe("Just now");
    expect(formatRelativeTime(now - 5 * 60_000, "fr", now)).toBe("Il y a 5 min");
    expect(formatRelativeTime(now - 5 * 60_000, "en", now)).toBe("5m ago");
    expect(formatRelativeTime(now - 3 * 3_600_000, "fr", now)).toBe("Il y a 3 h");
    expect(formatRelativeTime(now - 3 * 3_600_000, "en", now)).toBe("3h ago");
    expect(formatRelativeTime(now - 30 * 3_600_000, "fr", now)).toBe("Hier");
    expect(formatRelativeTime(now - 30 * 3_600_000, "en", now)).toBe("Yesterday");
    expect(formatRelativeTime(now - 5 * 86_400_000, "fr", now)).toBe(new Date(now - 5 * 86_400_000).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }));
  });
});
