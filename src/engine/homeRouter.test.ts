import { describe, expect, it } from "vitest";
import { applyHomeRoute, routeHomePrompt, type HomeRoute, type HomeRouteQuery, type HomeRouteSession } from "./homeRouter";
import { buildEmptyDay } from "@/day/program";
import { buildEmptyLedger } from "@/ledger/program";
import { decodeLedger } from "@/ledger/batches";
import { launchPlanExample, spatialExample } from "@/openui/promptExamples";
import type { SavedWorkspace } from "@/engine/workspaceStore";

const now = new Date(2026, 11, 14, 9, 30);
const today = "2026-12-14";

function space(id: string, title: string, code: string, state: Record<string, unknown>, extra: Partial<SavedWorkspace> = {}): SavedWorkspace {
  return { id, scenarioId: "test", title, code, state, patchCount: 0, updatedAt: 0, ...extra };
}
function ledger(lang: "fr" | "en", override: Record<string, unknown> = {}, extra: Partial<SavedWorkspace> = {}) {
  const built = buildEmptyLedger(lang, now);
  return space("ws-ledger", built.title, built.code, { ...built.initialState, ...override }, extra);
}
function day(override: Record<string, unknown> = {}, extra: Partial<SavedWorkspace> = {}) {
  const built = buildEmptyDay("fr", now);
  return space("ws-day", built.title, built.code, { ...built.initialState, ...override }, extra);
}
const plan = () => space("ws-plan", "Launch plan", launchPlanExample, {});
const board = () => space("ws-room", "Workshop layout", spatialExample, {});

function salon() {
  const items = [
    { id: "window", label: "Fenêtre", w: 0.2, h: 1.6, kind: "fixture" },
    { id: "sofa", label: "Canapé", w: 2, h: 0.9, kind: "fixture" },
    { id: "desk", label: "Bureau", w: 1.4, h: 0.7, kind: "fixture" },
  ];
  const layout = JSON.stringify({ pieces: {
    window: { x: 2.5, y: 0.1, placed: true, w: 0.2, h: 1.6 },
    sofa: { x: 2.5, y: 1.6, placed: true, w: 2, h: 0.9 },
    desk: { x: 0.9, y: 0.6, placed: true, w: 1.4, h: 0.7 },
  } });
  const code = `root = Surface([room])\n$layout = "{}"\nroom = SpatialBoard("Salon", 5, 4, ${JSON.stringify(items)}, $layout, "fr")`;
  return space("ws-salon", "Salon", code, { $layout: layout });
}

function ask(prompt: string, workspaces: SavedWorkspace[], extra: Partial<HomeRouteQuery> = {}): HomeRoute | null {
  return routeHomePrompt({ prompt, workspaces, lang: "fr", now, ...extra });
}
function row(changes: Record<string, unknown>) {
  return decodeLedger(changes.$ledger)?.rows[0];
}

describe("home routing into the open ledger", () => {
  it("adds a French expense typed with a straight apostrophe", () => {
    const routed = ask("j'ai dépensé 38€ au resto", [ledger("fr")]);
    expect(routed).toMatchObject({ kind: "ledger", workspaceId: "ws-ledger" });
    expect(row(routed!.changes)).toMatchObject({ amount: -3800, category: "dining", date: today });
    expect(routed!.changes.$ledgerMonth).toBe("2026-12");
    expect(routed!.label).toContain("38");
  });

  it("treats a typographic apostrophe exactly like a straight one", () => {
    const straight = ask("j'ai dépensé 38€ au resto", [ledger("fr")])!;
    const curly = ask("j’ai dépensé 38 € au resto", [ledger("fr")])!;
    expect(curly.changes).toEqual(straight.changes);
    expect(curly.workspaceId).toBe(straight.workspaceId);
  });

  it("adds an English expense with the default dollar ledger", () => {
    const routed = ask("spent 38 on groceries", [ledger("en")], { lang: "en" });
    expect(row(routed!.changes)).toMatchObject({ amount: -3800, category: "groceries" });
    expect(routed!.changes.$ledgerCurrency).toBe("USD");
  });

  it("reads « ajoute 42 € de courses » as spending, never as a day task", () => {
    const routed = ask("ajoute 42 € de courses", [day(), ledger("fr")]);
    expect(routed).toMatchObject({ kind: "ledger", workspaceId: "ws-ledger" });
    expect(row(routed!.changes)).toMatchObject({ amount: -4200, category: "groceries" });
    expect(routed!.changes.$dayTasks).toBeUndefined();
  });

  it("never turns a spend into a new day task when no ledger exists", () => {
    expect(ask("j'ai dépensé 38€ au resto", [day()])).toBeNull();
    expect(ask("j'ai dépensé 38€ au resto", [ledger("fr", {}, { status: "locked" })])).toBeNull();
    expect(ask("j'ai dépensé 38€ au resto", [ledger("fr", {}, { run: { prompt: "x", kind: "create", startedAt: 0 } })])).toBeNull();
  });

  it("refuses a currency the ledger does not keep", () => {
    expect(ask("spent $20 on groceries", [ledger("en", { $ledgerCurrency: "EUR" })], { lang: "en" })).toBeNull();
  });

  it("sets the monthly budget in French and in English", () => {
    const fr = ask("fixe mon budget à 600 €", [ledger("fr")])!;
    expect(fr.changes.$ledgerBudget).toBe(60000);
    expect(fr.label).toContain("600");
    const en = ask("set my monthly budget to 2400", [ledger("en")], { lang: "en" })!;
    expect(en.changes.$ledgerBudget).toBe(240000);
  });

  it("ignores a budget request when no monthly ledger is open", () => {
    expect(ask("fixe mon budget à 600 €", [day()])).toBeNull();
    expect(ask("fixe mon budget à 600 €", [])).toBeNull();
  });

  it("reads a currency amount with a category but no spending verb", () => {
    expect(row(ask("35€ transport", [ledger("fr")])!.changes)).toMatchObject({ amount: -3500, category: "transport" });
  });

  it("reads a bare amount after a spending verb", () => {
    expect(row(ask("spent 25 on coffee", [ledger("en")], { lang: "en" })!.changes)).toMatchObject({ amount: -2500, category: "dining" });
  });

  it("accepts a budget written without a verb", () => {
    expect(ask("budget mensuel 1800 €", [ledger("fr")])!.changes.$ledgerBudget).toBe(180000);
  });
});

describe("home routing into today's planner", () => {
  it("appends a French task and keeps its accents", () => {
    const routed = ask("ajoute une tâche Réserver le train 30 min", [day()]);
    expect(routed).toMatchObject({ kind: "day", workspaceId: "ws-day" });
    expect(routed!.changes.$dayTasks).toBe("30 Réserver le train");
  });

  it("appends an English task from « add a task … for N min »", () => {
    const routed = ask("add a task Send the invoice 45 min", [day()]);
    expect(routed!.changes.$dayTasks).toBe("45 Send the invoice");
  });

  it("sets today's deadline from a finish sentence", () => {
    expect(ask("Finis la journée à 18h", [day()])!.changes.$dayDeadline).toBe("18:00");
    expect(ask("end the day at 7pm", [day()], { lang: "en" })!.changes.$dayDeadline).toBe("19:00");
  });

  it("marks a named task done for today, with either apostrophe", () => {
    const typed = day({ $dayTasks: "30 Réviser" });
    expect(ask("j'ai fini réviser", [typed])!.changes.$dayTasks).toBe("30!2026-12-14 Réviser");
    expect(ask("j’ai fini réviser", [typed])!.changes.$dayTasks).toBe("30!2026-12-14 Réviser");
    expect(ask("done with reviser", [day({ $dayTasks: "30 Réviser" })], { lang: "en" })!.changes.$dayTasks).toBe("30!2026-12-14 Réviser");
  });

  it("skips a planner that is not today and the hidden yesterday helper", () => {
    const yesterday = day({ $dayDate: "2026-12-13" });
    const helper = space("forma-sample-yesterday", "Hier", day().code, day().state);
    expect(ask("ajoute une tâche réviser 30 min", [yesterday])).toBeNull();
    expect(ask("ajoute une tâche réviser 30 min", [helper])).toBeNull();
  });

  it("appends tasks written with a minutes shorthand", () => {
    expect(ask("rajoute relire les slides 30m", [day()])!.changes.$dayTasks).toBe("30 Relire les slides");
    expect(ask("add prep slides 30m", [day()], { lang: "en" })!.changes.$dayTasks).toBe("30 Prep slides");
  });

  it("marks a task done when the participle is accented", () => {
    expect(ask("j'ai terminé réviser", [day({ $dayTasks: "30 Réviser" })])!.changes.$dayTasks).toBe("30!2026-12-14 Réviser");
  });
});

describe("home routing into a project plan", () => {
  it("delays a named task by two days from « décale »", () => {
    const routed = ask("décale Design de 2 jours", [plan()]);
    expect(routed).toMatchObject({ kind: "plan", workspaceId: "ws-plan" });
    expect(routed!.changes.$dDesign).toBe(6);
    expect(routed!.changes.$selected).toBe("design");
  });

  it("delays a named task in English with the same verb mapping", () => {
    const routed = ask("delay QA by 3 days", [plan()], { lang: "en" });
    expect(routed!.changes.$dQa).toBe(5);
  });

  it("adds a new step after a named predecessor", () => {
    const routed = ask("ajoute une tâche Review 2 jours après QA", [plan()])!;
    expect(routed.kind).toBe("plan");
    expect(routed.code).toContain('PlanTask("review"');
    expect(routed.changes).toBeTypeOf("object");
  });

  it("leaves a locked plan untouched", () => {
    const locked = space("ws-plan", "Launch plan", launchPlanExample, {}, { status: "locked" });
    expect(ask("décale Design de 2 jours", [locked])).toBeNull();
  });
});

describe("home routing into a measured room", () => {
  it("centres a named piece from the typed French sentence", () => {
    const routed = ask("déplace la table au centre", [board()]);
    expect(routed).toMatchObject({ kind: "spatial", workspaceId: "ws-room" });
    expect(routed!.changes.$layout).toBeTypeOf("string");
    expect(routed!.changes.$layout as string).toContain('"pieces"');
  });

  it("ignores a missing item instead of moving the wrong one", () => {
    expect(ask("déplace le piano au centre", [board()])).toBeNull();
  });

  it("moves a named piece next to a placed anchor", () => {
    expect(ask("mets le canapé près de la fenêtre", [salon()])).toMatchObject({ kind: "spatial", workspaceId: "ws-salon" });
    expect(ask("move the sofa next to the window", [salon()], { lang: "en" })).toMatchObject({ kind: "spatial" });
  });

  it("rotates a named piece by the typed angle", () => {
    const layout = JSON.parse(String(ask("tourne le bureau de 90 degrés", [salon()])!.changes.$layout)) as { pieces: Record<string, { rot?: number }> };
    expect(layout.pieces.desk?.rot).toBe(90);
  });
});

describe("home routing never hijacks a new surface", () => {
  const all = () => [ledger("fr"), day(), plan(), board()];

  it("keeps creation verbs on a fresh surface", () => {
    expect(ask("compare 2 apartments", all())).toBeNull();
    expect(ask("plan a 5m x 4m room", all())).toBeNull();
    expect(ask("create a $4500 Japan trip budget", all())).toBeNull();
    expect(ask("imagine un planning de lancement", all())).toBeNull();
  });

  it("keeps a whole described day for the day preview", () => {
    expect(ask("9h-18h réviser le dossier", all())).toBeNull();
  });

  it("refuses a refine, an attached draft file, an empty or overlong request", () => {
    expect(ask("ajoute une tâche réviser 30 min", all(), { refine: true })).toBeNull();
    expect(ask("ajoute une tâche réviser 30 min", all(), { hasDraftSources: true })).toBeNull();
    expect(ask("   ", all())).toBeNull();
    expect(ask("ajoute une tâche " + "réviser ".repeat(20) + "30 min", all())).toBeNull();
  });
});

describe("applying a home route", () => {
  const session = (ok: boolean) => {
    const selected: string[] = [];
    const patches: Array<{ code?: string; stateChanges: Record<string, unknown>; label?: string }> = [];
    const spy: HomeRouteSession = {
      selectWorkspace: (id) => selected.push(id),
      commitLocalPatch: (patch) => { patches.push(patch); return ok; },
    };
    return { spy, selected, patches };
  };

  it("selects the target space before committing a state-only change", () => {
    const routed = ask("j'ai dépensé 38€ au resto", [ledger("fr")])!;
    const { spy, selected, patches } = session(true);
    expect(applyHomeRoute(spy, routed)).toBe(true);
    expect(selected).toEqual(["ws-ledger"]);
    expect(patches).toHaveLength(1);
    expect(patches[0]?.code).toBeUndefined();
    expect(patches[0]?.stateChanges).toEqual(routed.changes);
    expect(patches[0]?.label).toBe(routed.label);
  });

  it("carries the new code when the plan gains a step", () => {
    const routed = ask("ajoute une tâche Review 2 jours après QA", [plan()])!;
    const { spy, patches } = session(true);
    expect(applyHomeRoute(spy, routed)).toBe(true);
    expect(patches[0]?.code).toBe(routed.code);
    expect(applyHomeRoute(session(false).spy, routed)).toBe(false);
  });
});
