import { describe, expect, it } from "vitest";
import { compileEntityCommand } from "./aiCommands";
import { createInitialEntityGraph, NOTEBOOK_COVERS, sanitizeEntityGraph } from "./defaults";
import {
  dispatchEntityAction, isTaskScheduled, linkedNotesForEvent,
  linkedNotesForTask, taskNotebookRefs, taskRepresentationCount,
  taskRepresentationLabel, taskTimeBlocks,
} from "./dispatcher";
import { loadLocalEntityGraph, saveLocalEntityGraph } from "./store";
import type { EntityAction, EntityGraph } from "./types";

const run = (g: EntityGraph, actions: EntityAction[]) =>
  actions.reduce((acc, act) => dispatchEntityAction(acc.graph, act), {
    graph: g, conflicts: [] as string[], warnings: [] as string[], summary: "", applied: true,
  });

describe("entities dispatcher & sync rules", () => {
  it("starts with an honest empty graph containing zero fake tasks or appointments", () => {
    const g = createInitialEntityGraph("2026-12-14");
    expect(g.tasks).toHaveLength(0);
    expect(g.timeBlocks).toHaveLength(0);
    expect(g.notes).toHaveLength(0);
    expect(g.notebookPages).toHaveLength(1);
    expect(g.notebookPages[0]?.items).toHaveLength(0);
  });

  it("enforces Rules 1-6: single task sync, unscheduled only on last block removal, done block stays visible, never auto-completes", () => {
    let g = createInitialEntityGraph("2026-12-14");
    g = run(g, [
      { type: "add_task", id: "t1", title: "Audit API", estimatedMinutes: 45, priority: "high", category: "work" },
      { type: "link_entity", sourceKind: "task", sourceId: "t1", targetKind: "notebook" },
      { type: "schedule_task", taskId: "t1", date: "2026-12-14", startMin: 540 },
      { type: "schedule_task", taskId: "t1", date: "2026-12-14", startMin: 720, endMin: 750 },
    ]).graph;
    expect(taskTimeBlocks(g, "t1")).toHaveLength(2);
    expect(taskTimeBlocks(g, "t1")[0]?.endMin).toBe(585);
    expect(taskRepresentationCount(g, "t1")).toBe(4);

    // Rule 2: Rename propagates to time blocks and notebook task_ref
    g = dispatchEntityAction(g, { type: "update_task", taskId: "t1", title: "Audit OpenUI", category: "focus", emoji: "🔍" }).graph;
    expect(taskTimeBlocks(g, "t1").every((b) => b.title === "Audit OpenUI" && b.category === "focus")).toBe(true);
    expect(taskNotebookRefs(g, "t1")[0]?.item.text).toBe("Audit OpenUI");

    // Rule 3: Removing task_ref from notebook keeps task & calendar intact
    const refId = taskNotebookRefs(g, "t1")[0]!.item.id;
    g = dispatchEntityAction(g, { type: "remove_notebook_item", pageId: "page-1", itemId: refId }).graph;
    expect(g.tasks).toHaveLength(1);
    expect(taskTimeBlocks(g, "t1")).toHaveLength(2);

    // Rule 4: Removing one block keeps task scheduled; removing last marks unscheduled
    const [b1, b2] = taskTimeBlocks(g, "t1");
    g = dispatchEntityAction(g, { type: "remove_time_block", blockId: b1!.id }).graph;
    expect(isTaskScheduled(g, "t1")).toBe(true);
    g = dispatchEntityAction(g, { type: "remove_time_block", blockId: b2!.id }).graph;
    expect(isTaskScheduled(g, "t1")).toBe(false);

    // Rule 5 & 6: Reschedule, finish task -> time block stays visible; uncompleted task never auto-done
    g = dispatchEntityAction(g, { type: "schedule_task", taskId: "t1", date: "2026-12-14", startMin: 60 }).graph;
    expect(g.tasks[0]?.status).toBe("pending");
    g = dispatchEntityAction(g, { type: "toggle_task", taskId: "t1" }).graph;
    expect(g.tasks[0]?.status).toBe("done");
    expect(taskTimeBlocks(g, "t1")).toHaveLength(1);
  });

  it("enforces Rules 7-10: note deletion, confirmed task deletion, immutable visuals, attribute propagation", () => {
    let g = createInitialEntityGraph("2026-12-14");
    g = run(g, [
      { type: "add_task", id: "t1", title: "Maquette", estimatedMinutes: 30 },
      { type: "schedule_task", taskId: "t1", date: "2026-12-14", startMin: 600 },
      { type: "link_entity", sourceKind: "task", sourceId: "t1", targetKind: "notebook" },
      { type: "add_note", id: "n1", title: "Notes", linkedTaskId: "t1", linkedEventId: "block-1" },
    ]).graph;
    expect(taskRepresentationLabel(g, "t1", "fr")).toBe("4 représentations · Une seule tâche");
    expect(linkedNotesForTask(g, "t1")).toHaveLength(1);
    expect(linkedNotesForEvent(g, "block-1")).toHaveLength(1);

    // Rule 7: Deleting note preserves linked task & block
    g = dispatchEntityAction(g, { type: "delete_note", noteId: "n1" }).graph;
    expect(g.tasks).toHaveLength(1);
    expect(g.timeBlocks).toHaveLength(1);

    // Rule 10: Changing estimatedMinutes on single-block task resizes block
    g = dispatchEntityAction(g, { type: "update_task", taskId: "t1", estimatedMinutes: 60, priority: "high" }).graph;
    expect(taskTimeBlocks(g, "t1")[0]?.endMin).toBe(660);

    // Rule 9: Notebook visual changes never mutate entities
    const beforeTasks = g.tasks;
    const beforeBlocks = g.timeBlocks;
    g = dispatchEntityAction(g, { type: "update_notebook_visuals", coverColor: NOTEBOOK_COVERS.sage, paperStyle: "grid", spiralColor: "#94A3B8" }).graph;
    expect(g.tasks).toBe(beforeTasks);
    expect(g.timeBlocks).toBe(beforeBlocks);

    // Rule 8: Delete task requires confirmed: true
    const unconfirmed = dispatchEntityAction(g, { type: "delete_task", taskId: "t1" });
    expect(unconfirmed.applied).toBe(false);
    expect(unconfirmed.warnings.length).toBeGreaterThan(0);
    expect(unconfirmed.graph.tasks).toHaveLength(1);

    const deleted = dispatchEntityAction(g, { type: "delete_task", taskId: "t1", confirmed: true });
    expect(deleted.applied).toBe(true);
    expect(deleted.graph.tasks).toHaveLength(0);
    expect(deleted.graph.timeBlocks).toHaveLength(0);
    expect(taskNotebookRefs(deleted.graph, "t1")).toHaveLength(0);
  });

  it("detects overlaps without shifting existing events and drops sheets non-destructively", () => {
    let g = createInitialEntityGraph("2026-12-14");
    g = dispatchEntityAction(g, { type: "add_time_block", id: "e1", title: "Point produit", date: "2026-12-14", startMin: 600, endMin: 660 }).graph;
    const conflictRes = dispatchEntityAction(g, { type: "add_time_block", id: "e2", title: "Appel", date: "2026-12-14", startMin: 630, endMin: 690 });
    expect(conflictRes.conflicts).toHaveLength(1);
    expect(conflictRes.graph.timeBlocks.find((b) => b.id === "e1")?.startMin).toBe(600);

    // Non-destructive drop: empty page adopts content; non-empty page creates a new page
    g = dispatchEntityAction(g, { type: "add_notebook_item", item: { kind: "text", text: "Idée A" } }).graph;
    g = dispatchEntityAction(g, { type: "tear_off_page", saveSheet: true, looseSheet: true }).graph;
    expect(g.savedSheets).toHaveLength(1);
    expect(g.looseSheets).toHaveLength(1);
    const savedId = g.savedSheets[0]!.id;

    // Active page is now blank -> drop loads onto blank page
    g = dispatchEntityAction(g, { type: "drop_sheet_to_notebook", sheetId: savedId, source: "saved" }).graph;
    expect(g.notebookPages).toHaveLength(1);
    expect(g.notebookPages[0]?.items[0]?.text).toBe("Idée A");

    // Active page has content -> drop creates new page and switches to it
    const looseId = g.looseSheets[0]!.id;
    g = dispatchEntityAction(g, { type: "drop_sheet_to_notebook", sheetId: looseId, source: "loose" }).graph;
    expect(g.notebookPages).toHaveLength(2);
    expect(g.visuals.notebook.activePageId).toBe(g.notebookPages[1]!.id);
    expect(g.looseSheets).toHaveLength(0);
  });

  it("supports duplicate & move semantic modes", () => {
    let g = createInitialEntityGraph("2026-12-14");
    g = dispatchEntityAction(g, { type: "add_task", id: "t1", title: "Spec", estimatedMinutes: 45 }).graph;
    g = dispatchEntityAction(g, { type: "duplicate_entity", kind: "task", entityId: "t1" }).graph;
    expect(g.tasks).toHaveLength(2);
    g = dispatchEntityAction(g, { type: "add_time_block", id: "b1", title: "Focus", date: "2026-12-14", startMin: 540, endMin: 600 }).graph;
    g = dispatchEntityAction(g, { type: "move_entity", kind: "time_block", entityId: "b1", targetDate: "2026-12-15", startMin: 600, endMin: 660 }).graph;
    expect(g.timeBlocks[0]?.date).toBe("2026-12-15");
    expect(g.timeBlocks[0]?.startMin).toBe(600);
  });
});

describe("aiCommands natural-language orchestrator", () => {
  it("organizes notebook ideas, adds priorities, schedules conflict-free, and trims hours without deleting tasks", () => {
    let g = createInitialEntityGraph("2026-12-14");
    g = run(g, [
      { type: "add_notebook_item", item: { kind: "bullet", text: "Préparer démo" } },
      { type: "add_notebook_item", item: { kind: "text", text: "Tester export PDF" } },
    ]).graph;

    const org = compileEntityCommand("Organise les idées de mon carnet", g, "fr");
    expect(org?.actions).toHaveLength(2);
    g = run(g, org!.actions).graph;
    expect(g.tasks).toHaveLength(2);
    expect(g.notebookPages[0]?.items.every((it) => it.kind === "task_ref" && Boolean(it.entityId))).toBe(true);

    g = run(g, [
      { type: "update_task", taskId: g.tasks[0]!.id, priority: "high", estimatedMinutes: 120 },
      { type: "update_task", taskId: g.tasks[1]!.id, estimatedMinutes: 120 },
      { type: "add_time_block", id: "mtg", title: "Réunion produit", date: "2026-12-14", startMin: 600, endMin: 660, category: "meeting" },
    ]).graph;

    const sched = compileEntityCommand("Planifie toutes mes tâches", g, "fr");
    expect(sched?.actions).toHaveLength(2);
    const schedRes = run(g, sched!.actions);
    expect(schedRes.conflicts).toHaveLength(0);
    g = schedRes.graph;

    const trim = compileEntityCommand("Je n'ai plus que 3 heures aujourd'hui", g, "fr");
    expect(trim?.actions[0]?.type).toBe("trim_schedule_capacity");
    g = run(g, trim!.actions).graph;
    expect(g.tasks).toHaveLength(2);
    const taskMins = g.timeBlocks.filter((b) => b.taskId).reduce((s, b) => s + (b.endMin - b.startMin), 0);
    expect(taskMins).toBeLessThanOrEqual(180);

    const shift = compileEntityCommand("Décale ce que je n'ai pas terminé à demain", g, "fr");
    g = run(g, shift!.actions).graph;
    expect(g.timeBlocks.filter((b) => b.taskId).every((b) => b.date === "2026-12-15")).toBe(true);
    expect(g.timeBlocks.find((b) => b.id === "mtg")?.date).toBe("2026-12-14");
  });

  it("handles notebook styles, journal transform, meeting note, layout focus/declutter, emojis, and direct adds", () => {
    let g = createInitialEntityGraph("2026-12-14");
    g = dispatchEntityAction(g, { type: "add_time_block", id: "m1", title: "Réunion roadmap", date: "2026-12-14", startMin: 600, endMin: 660, category: "meeting" }).graph;

    const cmds = [
      "Mets mon carnet en vert sauge",
      "Papier quadrillé",
      "Transforme mon carnet en journal personnel",
      "Fais-moi une note sur ma réunion",
      "Ajoute trois petites notes pour mes idées",
      "Mets mes séances de travail en violet",
      "Ajoute tâche Relire contrat 45 min",
      "Ajoute revue design 14h-16h",
      "Ajoute des emojis à mes tâches",
      "Mets mes priorités dans le carnet",
      "Agrandis mes tâches et réduis le calendrier",
    ];
    for (const cmd of cmds) {
      const compiled = compileEntityCommand(cmd, g, "fr");
      expect(compiled, cmd).not.toBeNull();
      g = run(g, compiled!.actions).graph;
    }

    expect(g.visuals.notebook.coverColor).toBe(NOTEBOOK_COVERS.sage);
    expect(g.visuals.notebook.paperStyle).toBe("grid");
    expect(g.visuals.notebook.mode).toBe("journal");
    expect(g.notes.some((n) => n.linkedEventId === "m1")).toBe(true);
    expect(g.notes.length).toBeGreaterThanOrEqual(4);
    expect(g.visuals.calendar.categoryColors.work).toBe("#7C3AED");
    expect(g.tasks.some((t) => t.title.includes("Relire contrat") && t.estimatedMinutes === 45 && Boolean(t.emoji))).toBe(true);
    expect(g.timeBlocks.some((b) => b.startMin === 840 && b.endMin === 960)).toBe(true);
    expect(g.visuals.layout.cards.find((c) => c.kind === "tasks")?.size).toBe("L");
    expect(g.visuals.layout.cards.find((c) => c.kind === "calendar")?.size).toBe("S");

    g = run(g, compileEntityCommand("Réorganise mon espace pour mieux me concentrer", g, "fr")!.actions).graph;
    expect(g.visuals.layout.showProgressIndicator).toBe(true);
    expect(g.visuals.layout.cards.find((c) => c.kind === "calendar")?.size).toBe("L");
    expect(g.visuals.layout.cards.find((c) => c.kind === "tasks")?.size).toBe("S");

    g = run(g, compileEntityCommand("Allège mon espace", g, "fr")!.actions).graph;
    expect(g.visuals.layout.showProgressIndicator).toBe(false);
    expect(g.notes.length).toBeGreaterThanOrEqual(4);

    g = run(g, compileEntityCommand("Arrache cette page et enregistre-la", g, "fr")!.actions).graph;
    expect(g.savedSheets).toHaveLength(1);

    // EN command coverage
    const enPaper = compileEntityCommand("Switch to dotted paper", g, "en");
    expect(enPaper?.actions[0]).toEqual({ type: "update_notebook_visuals", paperStyle: "dotted" });
    const enTask = compileEntityCommand("Add task Ship release 30 min", g, "en");
    expect(enTask?.actions[0]).toMatchObject({ type: "add_task", title: "Ship release", estimatedMinutes: 30 });

    // Local persistence fallback + Rust payload normalization
    saveLocalEntityGraph("test-ws", g);
    expect(loadLocalEntityGraph("test-ws").found).toBe(false); // node env without localStorage stays safe
    const rustShape = sanitizeEntityGraph({
      entities: { tasks: [{ id: "t9", title: "Rust sync", status: "pending", priority: "high", category: "work", estimated_minutes: 45, created_at: 1 }], time_blocks: [{ id: "b9", task_id: "t9", title: "Rust sync", date: "2026-12-14", start_min: 540, end_min: 585, category: "work" }], notes: [], notebook_pages: [{ id: "p1", title: "Notes", items: [] }] },
      visuals: { notebook: { cover_color: "#5B7562", paper_style: "dotted", active_page: 0 }, calendar: { view: "day", selected_date: "2026-12-14" }, layout: [] },
    });
    expect(rustShape?.visuals.notebook.coverColor).toBe("#5B7562");
    expect(rustShape?.visuals.notebook.paperStyle).toBe("dotted");
    expect(rustShape?.tasks[0]?.estimatedMinutes).toBe(45);
    expect(rustShape?.timeBlocks[0]?.startMin).toBe(540);
  });
});
