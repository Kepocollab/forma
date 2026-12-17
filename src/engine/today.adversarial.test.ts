import { describe, expect, it } from "vitest";
import { carryOver } from "@/day/carryOver";
import { busyText, readDay, tasksText } from "@/day/program";
import type { DayPlan, DayTask } from "@/day/schedule";
import { readStateDecls } from "@/plan/planCode";
import { buildPlanProgram } from "@/plan/planProgram";
import { todayDigest } from "./todayDigest";
import { sinceChanges, snapshotValues, type TodaySnapshot } from "./todaySnapshot";
import type { SavedWorkspace } from "./workspaceSanitize";

interface DayOptions {
  id?: string; date?: string; tasks?: DayTask[]; start?: string; deadline?: string;
  title?: string; updatedAt?: number; status?: "exploring" | "locked"; lang?: "fr" | "en";
}

function daySpace(options: DayOptions = {}): SavedWorkspace {
  const tasks = options.tasks ?? [{ label: "Synthetic alpha", minutes: 60 }, { label: "Synthetic beta", minutes: 30 }];
  return {
    id: options.id ?? "ws-day", scenarioId: "day", title: options.title ?? "Day one",
    code: "root = Surface([day])\nday = DayPlanner($dayLang, $dayDate, $dayStart, $dayDeadline, $dayTasks, $dayBusy, $daySplit)",
    state: {
      $dayLang: options.lang ?? "en", $dayDate: options.date ?? "2026-12-14", $dayStart: options.start ?? "09:00",
      $dayDeadline: options.deadline ?? "18:00", $dayTasks: tasksText(tasks), $dayBusy: busyText([]), $daySplit: true,
    },
    patchCount: 0, updatedAt: options.updatedAt ?? 1,
    ...(options.status ? { status: options.status } : {}),
  };
}

function projectSpace(id = "ws-project", title = "Synthetic launch", lang: "fr" | "en" = "en", updatedAt = 2): SavedWorkspace {
  const code = buildPlanProgram({
    lang, start: "2026-12-20", title,
    tasks: [{ id: "launch", name: title, days: 5, after: [], status: "todo", icon: "launch", fixed: false }],
  });
  return { id, scenarioId: "project", title, code, state: Object.fromEntries(readStateDecls(code)), patchCount: 0, updatedAt };
}

function plan(date: string, tasks: DayTask[]): DayPlan {
  return { lang: "en", date, start: 540, deadline: 1080, tasks, busy: [], split: true };
}

const NOW = new Date(2026, 11, 14, 8, 12);
const allTexts = (digest: ReturnType<typeof todayDigest>) => [
  ...digest.clauses.map((c) => c.fact), ...digest.clauses.map((c) => c.lead),
  ...digest.loops.map((l) => l.text), ...digest.since.map((s) => s.label),
];

describe("adversarial: midnight, DST and calendar edges", () => {
  it("23:59:59 still belongs to the day, 00:00:01 turns it into a carry from yesterday", () => {
    const space = daySpace({ date: "2026-12-13" });
    const late = todayDigest({ workspaces: [space], lang: "en", now: new Date(2026, 11, 13, 23, 59, 59) });
    expect(late.clauses[0]?.kind).toBe("day");
    expect(late.loops.map((l) => l.kind)).toEqual(["tomorrow"]);
    const early = todayDigest({ workspaces: [space], lang: "en", now: new Date(2026, 11, 14, 0, 0, 1) });
    expect(early.clauses).toEqual([]);
    expect(early.loops[0]).toMatchObject({ kind: "carry", text: "2 tasks left from yesterday · 1 h 30" });
  });

  it.each([
    ["spring forward", new Date(2026, 2, 29, 2, 30), "2026-03-29", "2026-03-28"],
    ["spring forward late", new Date(2026, 2, 29, 23, 30), "2026-03-29", "2026-03-28"],
    ["fall back", new Date(2026, 9, 25, 2, 30), "2026-10-25", "2026-10-24"],
    ["fall back midnight", new Date(2026, 9, 25, 0, 0, 1), "2026-10-25", "2026-10-24"],
    ["leap day", new Date(2028, 1, 29, 9), "2028-02-29", "2028-02-28"],
    ["after leap day", new Date(2028, 2, 1, 9), "2028-03-01", "2028-02-29"],
    ["new year", new Date(2027, 0, 1, 0, 0, 1), "2027-01-01", "2026-12-31"],
  ])("%s keeps local dates and a real yesterday", (_name, now, today, yesterday) => {
    const digest = todayDigest({
      workspaces: [daySpace({ id: "ws-today", date: today, updatedAt: 3 }), daySpace({ id: "ws-past", date: yesterday })],
      lang: "en", now, snapshot: { date: yesterday, values: { "ws-today": { day: "Done by 23:00" } } },
    });
    expect(digest.clauses[0]).toMatchObject({ kind: "day", workspaceId: "ws-today" });
    expect(digest.loops[0]).toMatchObject({ kind: "carry", id: `carry:ws-past:${yesterday}` });
    expect(digest.loops[0]?.text).toContain("from yesterday");
    expect(digest.since[0]?.label).toBe("Finish · since yesterday");
  });

  it("a two-day gap across DST or leap day is dated, never 'yesterday'", () => {
    const leap = sinceChanges(
      { date: "2028-02-28", values: { a: { day: "Done by 10:00" } } },
      { date: "2028-03-01", values: { a: { day: "Done by 11:00" } } }, "en");
    expect(leap[0]?.label).toBe("Finish · since Feb 28");
    const dst = sinceChanges(
      { date: "2026-10-24", values: { a: { day: "Done by 10:00" } } },
      { date: "2026-10-26", values: { a: { day: "Done by 11:00" } } }, "fr");
    expect(dst[0]?.label).toMatch(/^Fin · depuis le 24\s*oct\.$/);
  });

  it("bills around Feb 29 2028 count real calendar days", () => {
    const digest = todayDigest({
      workspaces: [], lang: "en", now: new Date(2028, 1, 28, 9), bills: [
        { workspaceId: "b", label: "Leap", cents: 100, day: 29, currency: "EUR" },
        { workspaceId: "b", label: "First", cents: 100, day: 1, currency: "EUR" },
      ],
    });
    expect(digest.loops.map((l) => l.text)).toEqual(["Leap due tomorrow · €1", "First due in 2 days · €1"]);
  });
});

describe("adversarial: odd day plans", () => {
  it("zero tasks yields no clause, no carry, no evening loop and no snapshot", () => {
    const empty = daySpace({ tasks: [] });
    const past = daySpace({ id: "ws-past", date: "2026-12-13", tasks: [] });
    const digest = todayDigest({ workspaces: [empty, past], lang: "en", now: new Date(2026, 11, 14, 20) });
    expect(digest.clauses).toEqual([]);
    expect(digest.loops).toEqual([]);
    expect(snapshotValues([empty], "en", NOW)).toEqual({});
  });

  it("all tasks done: complete clause, no loops", () => {
    const done = daySpace({ tasks: [{ label: "Synthetic alpha", minutes: 30, completedOn: ["2026-12-14"] }] });
    const pastDone = daySpace({ id: "p", date: "2026-12-13", tasks: [{ label: "x", minutes: 30, completedOn: ["2026-12-13"] }] });
    const digest = todayDigest({ workspaces: [done, pastDone], lang: "fr", now: new Date(2026, 11, 14, 21) });
    expect(digest.clauses[0]).toMatchObject({ tone: "done", fact: "votre journée est terminée", title: "Day one" });
    expect(digest.loops).toEqual([]);
  });

  it("null minutes carry without a duration and never produce NaN", () => {
    const digest = todayDigest({
      workspaces: [daySpace({ date: "2026-12-13", tasks: [{ label: "a", minutes: null }, { label: "b", minutes: null }] })],
      lang: "en", now: NOW,
    });
    expect(digest.loops[0]).toMatchObject({ text: "2 tasks left from yesterday", minutes: 0, count: 2 });
    expect(JSON.stringify(digest)).not.toContain("NaN");
  });

  it("very long titles keep every clause and loop within 48 chars, EN and FR", () => {
    const title = "Ä".repeat(300);
    for (const lang of ["en", "fr"] as const) {
      const digest = todayDigest({
        workspaces: [
          daySpace({ title, lang, start: "16:00", deadline: "17:00", tasks: [{ label: "x".repeat(100), minutes: 1439 }] }),
          daySpace({ id: "old", date: "2026-09-28", tasks: Array.from({ length: 48 }, (_, i) => ({ label: `t${i}`, minutes: 1439 })) }),
          projectSpace("p", title, lang),
        ],
        lang, now: new Date(2026, 11, 14, 19), money: { workspaceId: "p", allowanceCents: 123456789, currency: "EUR", state: "ok" },
      });
      for (const text of allTexts(digest)) expect(text.length, text).toBeLessThanOrEqual(48);
    }
  });

  it("bill loop texts stay within 48 chars with a long label and amount (EN)", () => {
    const digest = todayDigest({
      workspaces: [], lang: "en", now: new Date(2026, 11, 14, 9),
      bills: [{ workspaceId: "b", label: "Synthetic electricity provider", cents: 123456, day: 17, currency: "EUR" }],
    });
    expect(digest.loops[0]?.text.length).toBeLessThanOrEqual(48);
  });

  it("bill loop texts stay within 48 chars with a long label and amount (FR)", () => {
    const digest = todayDigest({
      workspaces: [], lang: "fr", now: new Date(2026, 11, 14, 9),
      bills: [{ workspaceId: "b", label: "Fournisseur d’électricité fictif", cents: 123456, day: 17, currency: "EUR" }],
    });
    expect(digest.loops[0]?.text.length).toBeLessThanOrEqual(48);
  });

  it("ignores a workspace whose generation is still running", () => {
    const running: SavedWorkspace = { ...daySpace(), run: { prompt: "synthetic", kind: "refine", startedAt: 1 } };
    const runningPast: SavedWorkspace = { ...daySpace({ id: "rp", date: "2026-12-13" }), run: { prompt: "s", kind: "create", startedAt: 1 } };
    const digest = todayDigest({ workspaces: [running, runningPast], lang: "en", now: NOW });
    expect(digest.clauses).toEqual([]);
    expect(digest.loops).toEqual([]);
  });

  it("carry count matches what carryOver would actually move (duplicate labels)", () => {
    const tasks = [{ label: "Café run", minutes: 10 }, { label: "cafe RUN", minutes: 10 }, { label: "Café run", minutes: 10 }];
    const digest = todayDigest({ workspaces: [daySpace({ date: "2026-12-13", tasks })], lang: "en", now: NOW });
    const moved = carryOver(plan("2026-12-13", tasks), plan("2026-12-14", [])).tasks.length;
    expect(digest.loops[0]?.kind === "carry" ? digest.loops[0].count : -1).toBe(moved);
  });
});

describe("adversarial: pins", () => {
  it("a pin to a deleted or wrong-kind workspace falls back to the freshest valid one", () => {
    const spaces = [daySpace({ id: "d1", updatedAt: 1 }), daySpace({ id: "d2", updatedAt: 5 }), projectSpace("p1")];
    for (const pinnedId of ["gone", "p1", ""]) {
      const clauses = todayDigest({ workspaces: spaces, lang: "en", now: NOW, pinnedId }).clauses;
      expect(clauses.map((c) => c.workspaceId)).toEqual(["d2", "p1"]);
    }
    const lockedPin = todayDigest({ workspaces: [...spaces, daySpace({ id: "L", status: "locked", updatedAt: 9 })], lang: "en", now: NOW, pinnedId: "L" });
    expect(lockedPin.clauses[0]?.workspaceId).toBe("d2");
  });
});

describe("adversarial: carryOver", () => {
  it("dedupes accent, case, whitespace and NFC/NFD variants against the target and itself", () => {
    const from = plan("2026-12-13", [
      { label: "ÉTÉ plan", minutes: 5 }, { label: "ete  PLAN", minutes: 5 }, { label: "Café", minutes: null },
      { label: "   ", minutes: 5 }, { label: "Done", minutes: 5, completedOn: ["2026-12-13"] },
      { label: "Done elsewhere", minutes: 5, completedOn: ["2026-12-12"] },
    ]);
    const to = plan("2026-12-14", [{ label: "café", minutes: 1, completedOn: ["2026-12-14"] }]);
    const result = carryOver(from, to);
    expect(result.tasks).toEqual([
      { label: "café", minutes: 1, completedOn: ["2026-12-14"] },
      { label: "ÉTÉ plan", minutes: 5 },
      { label: "Done elsewhere", minutes: 5 },
    ]);
    expect(carryOver(plan("2026-12-13", []), to)).toBe(to);
  });

  it("never produces a plan that reloads as empty (48-task storage cap)", () => {
    const to = plan("2026-12-14", Array.from({ length: 40 }, (_, i) => ({ label: `to ${i}`, minutes: 5 })));
    const from = plan("2026-12-13", Array.from({ length: 20 }, (_, i) => ({ label: `from ${i}`, minutes: 5 })));
    const merged = carryOver(from, to);
    const reloaded = readDay({ $dayDate: "2026-12-14", $dayTasks: tasksText(merged.tasks) });
    expect(reloaded.tasks.length).toBeGreaterThanOrEqual(to.tasks.length);
  });
});

describe("adversarial: privacy and locale", () => {
  it("no task label or project title leaks into snapshot values", () => {
    const labels = ["Synthetic dentist visit", "Synthetic lawyer call", "Synthetic Done by"];
    const spaces = [
      daySpace({ tasks: labels.map((label) => ({ label, minutes: 30 })) }),
      daySpace({ id: "late", start: "16:00", deadline: "17:00", tasks: [{ label: "Synthetic therapy", minutes: 120 }] }),
      daySpace({ id: "done", tasks: [{ label: "Synthetic pharmacy", minutes: 20, completedOn: ["2026-12-14"] }] }),
      projectSpace("p", "Synthetic secret merger"),
    ];
    for (const lang of ["en", "fr"] as const) {
      const json = JSON.stringify(snapshotValues(spaces, lang, NOW));
      for (const word of [...labels, "Synthetic therapy", "Synthetic pharmacy", "Synthetic secret merger", "Day one"]) {
        expect(json).not.toContain(word);
      }
    }
  });

  it("switching EN to FR between days does not report a fake change", () => {
    const space = daySpace();
    const yesterday: TodaySnapshot = { date: "2026-12-13", values: snapshotValues([space], "en", NOW) };
    const digest = todayDigest({ workspaces: [space], lang: "fr", now: NOW, snapshot: yesterday });
    expect(digest.since).toEqual([]);
  });

  it("French digest: every clause and loop under 48 chars", () => {
    const digest = todayDigest({
      workspaces: [
        daySpace({ lang: "fr", title: "Journée très très chargée de décembre" }),
        daySpace({ id: "a", date: "2026-12-13", lang: "fr" }), daySpace({ id: "b", date: "2026-09-12", lang: "fr" }),
        projectSpace("p", "Lancement du site vitrine", "fr"),
      ],
      lang: "fr", now: NOW, snapshot: { date: "2026-09-10", values: { "ws-day": { day: "Fin à 23:00" } } },
    });
    expect(digest.loops[1]?.text).toBe("2 tâches restantes du 12 sept. · 1 h 30");
    for (const text of allTexts(digest)) expect(text.length, text).toBeLessThanOrEqual(48);
  });
});

describe("adversarial: speed", () => {
  it("sixty-plus mixed day and project workspaces with a snapshot stay under 10 ms", () => {
    const workspaces = [
      ...Array.from({ length: 40 }, (_, i) => daySpace({
        id: `d${i}`, date: i % 2 ? "2026-12-14" : "2026-12-13", updatedAt: i,
        tasks: Array.from({ length: 12 }, (_, t) => ({ label: `Synthetic ${i}-${t}`, minutes: 5 + t })),
      })),
      ...Array.from({ length: 30 }, (_, i) => projectSpace(`p${i}`, `Synthetic project ${i}`, "en", i)),
    ];
    const input = {
      workspaces, lang: "en" as const, now: new Date(2026, 11, 14, 19), snapshot: { date: "2026-12-13", values: {} },
      bills: Array.from({ length: 30 }, (_, i) => ({ workspaceId: "b", label: `Bill ${i}`, cents: 100 + i, day: (i % 28) + 1, currency: "EUR" })),
    };
    todayDigest(input);
    const best = Math.min(...Array.from({ length: 5 }, () => {
      const started = performance.now();
      todayDigest(input);
      return performance.now() - started;
    }));
    expect(best).toBeLessThan(10);
  });
});
