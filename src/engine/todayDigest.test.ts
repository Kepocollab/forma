import { describe, expect, it } from "vitest";
import { busyText, tasksText } from "@/day/program";
import type { DayTask } from "@/day/schedule";
import { readStateDecls } from "@/plan/planCode";
import { buildPlanProgram } from "@/plan/planProgram";
import { todayDigest } from "./todayDigest";
import { sentenceText } from "./todaySentence";
import { recordWrite } from "./storageStatus";
import type { SavedWorkspace } from "./workspaceSanitize";
import type { TodaySnapshot } from "./todaySnapshot";

const NOW = new Date(2026, 11, 14, 8, 12);
/** The connector glues "and" to its clause with a no-break space; tests read it as a space. */
const flat = (text: string) => text.replace(/\u00A0/gu, " ");
const money18 = { workspaceId: "ws-budget", allowanceCents: 1800, currency: "EUR", state: "ok" };

interface DayOptions {
  id?: string;
  date?: string;
  tasks?: DayTask[];
  start?: string;
  deadline?: string;
  title?: string;
  updatedAt?: number;
  status?: "exploring" | "locked";
  lang?: "fr" | "en";
}

function daySpace(options: DayOptions = {}): SavedWorkspace {
  const date = options.date ?? "2026-12-14";
  const tasks = options.tasks ?? [{ label: "Video edit", minutes: 60 }, { label: "Grocery run", minutes: 30 }];
  return {
    id: options.id ?? "ws-day", scenarioId: "day", title: options.title ?? "Video edit",
    code: "root = Surface([day])\nday = DayPlanner($dayLang, $dayDate, $dayStart, $dayDeadline, $dayTasks, $dayBusy, $daySplit)",
    state: {
      $dayLang: options.lang ?? "en", $dayDate: date, $dayStart: options.start ?? "09:00",
      $dayDeadline: options.deadline ?? "18:00", $dayTasks: tasksText(tasks),
      $dayBusy: busyText([]), $daySplit: true,
    },
    patchCount: 0, updatedAt: options.updatedAt ?? 1,
    ...(options.status ? { status: options.status } : {}),
  };
}

interface ProjectOptions { id?: string; start?: string; days?: number; title?: string; updatedAt?: number; lang?: "fr" | "en" }

function projectSpace(options: ProjectOptions = {}): SavedWorkspace {
  const lang = options.lang ?? "en";
  const title = options.title ?? "Website launch";
  const code = buildPlanProgram({
    lang, start: options.start ?? "2026-12-20", title,
    tasks: [{ id: "launch", name: title, days: options.days ?? 5, after: [], status: "todo", icon: "launch", fixed: false }],
  });
  return {
    id: options.id ?? "ws-project", scenarioId: "project", title, code,
    state: Object.fromEntries(readStateDecls(code)), patchCount: 0, updatedAt: options.updatedAt ?? 2,
  };
}

describe("the morning sentence", () => {
  it("answers day, money and project in that order, without their titles", () => {
    const digest = todayDigest({ workspaces: [projectSpace(), daySpace()], lang: "en", now: NOW, money: money18 });
    expect(digest.clauses).toEqual([
      { kind: "day", workspaceId: "ws-day", title: "Video edit", tone: "ok",
        fact: "you can finish by 10:30", lead: "you can finish by 10:30" },
      { kind: "money", workspaceId: "ws-budget", title: "Budget",
        fact: "have €18 safe to spend today", lead: "you have €18 safe to spend today" },
      { kind: "project", workspaceId: "ws-project", title: "Website launch",
        fact: "the website launch still holds December 24", lead: "the website launch still holds December 24" },
    ]);
    expect(flat(sentenceText(digest.clauses, "en"))).toBe(
      "You can finish by 10:30, have €18 safe to spend today, and the website launch still holds December 24.",
    );
  });

  it("writes the same answer in French within 48 characters", () => {
    const digest = todayDigest({
      workspaces: [daySpace({ title: "Montage vidéo", lang: "fr" }), projectSpace({ title: "Lancement site", lang: "fr" })],
      lang: "fr", now: NOW, money: money18,
    });
    expect(digest.clauses.map((clause) => clause.kind)).toEqual(["day", "money", "project"]);
    expect(digest.clauses[0]?.fact).toBe("vous pouvez finir à 10:30");
    expect(digest.clauses[1]?.fact).toMatch(/^avoir 18\s€ disponibles aujourd’hui$/);
    expect(digest.clauses[1]?.lead).toMatch(/^vous avez 18\s€/u);
    expect(digest.clauses[2]?.fact).toBe("le lancement site tient toujours le 24 décembre");
    for (const clause of digest.clauses) expect(clause.fact.length).toBeLessThanOrEqual(48);
    expect(flat(sentenceText(digest.clauses, "fr"))).toMatch(/^Vous pouvez finir à 10:30, avoir 18\s€.*, et le lancement site tient toujours le 24 décembre\.$/u);
  });

  it("marks late and complete days, and never invents a missing one", () => {
    const late = todayDigest({ workspaces: [daySpace({ start: "16:00", deadline: "17:00", tasks: [{ label: "Video edit", minutes: 90 }] })], lang: "en", now: NOW });
    expect(late.clauses[0]).toMatchObject({ tone: "late", fact: "you’re 30 min over by 17:00" });
    const done = todayDigest({ workspaces: [daySpace({ tasks: [{ label: "Video edit", minutes: 60, completedOn: ["2026-12-14"] }] })], lang: "en", now: NOW });
    expect(done.clauses[0]).toMatchObject({ tone: "done", fact: "your day is done" });
    const frenchLate = todayDigest({ workspaces: [daySpace({ lang: "fr", start: "16:00", deadline: "17:00", tasks: [{ label: "Montage", minutes: 90 }] })], lang: "fr", now: NOW });
    expect(frenchLate.clauses[0]?.fact).toBe("vous finissez 30 min après 17:00");
    for (const space of [daySpace({ date: "2026-12-13" }), daySpace({ tasks: [] }), daySpace({ start: "" }), daySpace({ status: "locked" })]) {
      expect(todayDigest({ workspaces: [space], lang: "en", now: NOW }).clauses).toEqual([]);
    }
    const long = daySpace({ title: "A very long workspace title that must never push the sentence past the limit" });
    const clause = todayDigest({ workspaces: [long], lang: "en", now: NOW }).clauses[0];
    expect(clause?.fact.length).toBeLessThanOrEqual(48);
    expect(clause?.fact).toContain("you can finish by 10:30");
    expect(clause?.title).toBe("A very long workspace title that must never push the sentence past the limit");
  });

  it("keeps one clause per kind and lets the pin answer first", () => {
    const older = daySpace({ id: "ws-old", title: "Grocery run", updatedAt: 1 });
    const newer = daySpace({ id: "ws-new", updatedAt: 9 });
    const oldProject = projectSpace({ id: "ws-p-old", updatedAt: 1 });
    const newProject = projectSpace({ id: "ws-p-new", updatedAt: 9 });
    const spaces = [newer, older, newProject, oldProject];
    expect(todayDigest({ workspaces: spaces, lang: "en", now: NOW }).clauses[0]?.workspaceId).toBe("ws-new");
    expect(todayDigest({ workspaces: spaces, lang: "en", now: NOW, pinnedId: "ws-old" }).clauses[0]?.workspaceId).toBe("ws-old");
    expect(todayDigest({ workspaces: spaces, lang: "en", now: NOW, pinnedId: "ws-p-old" }).clauses[1]?.workspaceId).toBe("ws-p-old");
    expect(todayDigest({ workspaces: spaces, lang: "en", now: NOW, money: money18 }).clauses).toHaveLength(3);
  });

  it("only spends money that the caller proved safe", () => {
    expect(todayDigest({ workspaces: [], lang: "en", now: NOW, money: { ...money18, state: "over" } }).clauses).toEqual([]);
    expect(todayDigest({ workspaces: [], lang: "en", now: NOW, money: { ...money18, allowanceCents: Number.NaN } }).clauses).toEqual([]);
    expect(todayDigest({ workspaces: [], lang: "en", now: NOW, money: { ...money18, currency: "" } }).clauses).toEqual([]);
    expect(todayDigest({ workspaces: [], lang: "en", now: NOW, money: { ...money18, allowanceCents: 1850 } }).clauses[0]?.fact)
      .toBe("have €18 safe to spend today");
    const budget = { ...daySpace({ id: "ws-budget", tasks: [] }), title: "Budget de décembre" };
    const french = todayDigest({ workspaces: [budget], lang: "fr", now: NOW, money: money18 }).clauses[0]?.fact ?? "";
    expect(french.length).toBeLessThanOrEqual(48);
    expect(french).not.toContain("Budget de décembre");
  });

});

describe("waiting on you", () => {
  it("carries unfinished days newest first with stable ids and minutes", () => {
    const digest = todayDigest({
      workspaces: [
        daySpace({
          id: "ws-13", date: "2026-12-13", updatedAt: 2, tasks: [
            { label: "Video edit", minutes: 60 }, { label: "Grocery run", minutes: 10 },
            { label: "December budget", minutes: 30, completedOn: ["2026-12-13"] },
          ],
        }),
        daySpace({ id: "ws-12", date: "2026-12-12", tasks: [{ label: "Grocery run", minutes: 45 }] }),
      ],
      lang: "en", now: NOW,
    });
    expect(digest.loops).toEqual([
      { kind: "carry", id: "carry:ws-13:2026-12-13", workspaceId: "ws-13", text: "2 tasks left from yesterday · 1 h 10", count: 2, minutes: 70 },
      { kind: "carry", id: "carry:ws-12:2026-12-12", workspaceId: "ws-12", text: "1 task left from Dec 12 · 45 min", count: 1, minutes: 45 },
    ]);
    const french = todayDigest({ workspaces: [daySpace({ date: "2026-12-13", lang: "fr" })], lang: "fr", now: NOW });
    expect(french.loops[0]).toMatchObject({ kind: "carry", text: "2 tâches restantes d’hier · 1 h 30" });
  });

  it("ignores complete, locked and unsaved days", () => {
    const complete = daySpace({ date: "2026-12-13", tasks: [{ label: "Grocery run", minutes: 20, completedOn: ["2026-12-13"] }] });
    const locked = daySpace({ id: "ws-locked", date: "2026-12-13", status: "locked" });
    recordWrite("ws-failed", "failed");
    try {
      const digest = todayDigest({ workspaces: [complete, locked, daySpace({ id: "ws-failed", date: "2026-12-13" })], lang: "en", now: NOW });
      expect(digest.loops).toEqual([]);
    } finally {
      recordWrite("ws-failed", "removed");
    }
  });

  it("offers tomorrow only after 18:00, once, and only while work remains", () => {
    const evening = new Date(2026, 11, 14, 18, 0);
    const tonight = todayDigest({ workspaces: [daySpace({ id: "ws-a" }), daySpace({ id: "ws-b", updatedAt: 5 })], lang: "en", now: evening });
    expect(tonight.loops).toEqual([
      { kind: "tomorrow", id: "tomorrow:ws-b", workspaceId: "ws-b", text: "2 tasks left · move to tomorrow", count: 2 },
    ]);
    const french = todayDigest({ workspaces: [daySpace({ lang: "fr" })], lang: "fr", now: evening });
    expect(french.loops[0]?.text).toBe("2 tâches restantes · à demain");
    expect(todayDigest({ workspaces: [daySpace()], lang: "en", now: new Date(2026, 11, 14, 17, 59) }).loops).toEqual([]);
    const done = daySpace({ tasks: [{ label: "Grocery run", minutes: 20, completedOn: ["2026-12-14"] }] });
    expect(todayDigest({ workspaces: [done], lang: "en", now: evening }).loops).toEqual([]);
  });

  it("looks three days ahead for bills across the year rollover", () => {
    const digest = todayDigest({
      workspaces: [], lang: "en", now: new Date(2026, 11, 30, 9), bills: [
        { workspaceId: "ws-budget", label: "Streaming", cents: 1299, day: 1, currency: "EUR" },
        { workspaceId: "ws-budget", label: "Insurance", cents: 4200, day: 31, currency: "EUR" },
        { workspaceId: "ws-budget", label: "Rent", cents: 90000, day: 2, currency: "EUR" },
        { workspaceId: "ws-budget", label: "Later", cents: 500, day: 3, currency: "EUR" },
        { workspaceId: "ws-budget", label: "Broken", cents: 500, day: 99, currency: "EUR" },
      ],
    });
    expect(digest.loops.map((loop) => loop.kind)).toEqual(["bill", "bill", "bill"]);
    expect(digest.loops[0]?.text).toBe("Insurance due tomorrow · €42");
    expect(digest.loops[1]).toMatchObject({ text: "Streaming due in 2 days · €12.99", day: 1 });
    expect(digest.loops[2]?.text).toBe("Rent due in 3 days · €900");
    const french = todayDigest({
      workspaces: [], lang: "fr", now: new Date(2026, 11, 30, 9),
      bills: [{ workspaceId: "ws-budget", label: "Streaming", cents: 1299, day: 1, currency: "EUR" }],
    });
    expect(french.loops[0]?.text).toMatch(/^Streaming à payer dans 2 jours · 12,99\s€$/);
    const invalid = todayDigest({
      workspaces: [], lang: "en", now: new Date(2026, 11, 30, 9),
      bills: [{ workspaceId: "ws-budget", label: "Broken", cents: Number.NaN, day: 1, currency: "EUR" }],
    });
    expect(invalid.loops).toEqual([]);
  });

  it("fits a long bill label without cutting the amount or the due day", () => {
    const digest = todayDigest({
      workspaces: [], lang: "en", now: NOW,
      bills: [{ workspaceId: "ws-budget", label: "Synthetic electricity provider", cents: 123456, day: 17, currency: "EUR" }],
    });
    const text = digest.loops[0]?.text ?? "";
    expect(text.length).toBeLessThanOrEqual(48);
    expect(text).toContain("…");
    expect(text).toContain("€1,234.56");
    expect(text).toContain("in 3 days");
  });

  it("counts a carry against today's plan of the same workspace", () => {
    const past = daySpace({
      id: "ws-day", date: "2026-12-13",
      tasks: [{ label: "Grocery run", minutes: 10 }, { label: "Video edit", minutes: 20 }],
    });
    const today = daySpace({ id: "ws-day", tasks: [{ label: "grocery RUN", minutes: 10 }] });
    expect(todayDigest({ workspaces: [past, today], lang: "en", now: NOW }).loops[0])
      .toMatchObject({ kind: "carry", count: 1, minutes: 20 });
  });

  it("caps at three loops and always keeps carries first", () => {
    const evening = new Date(2026, 11, 14, 19, 0);
    const digest = todayDigest({
      workspaces: [
        daySpace({ id: "ws-13", date: "2026-12-13" }), daySpace({ id: "ws-12", date: "2026-12-12" }), daySpace({ id: "ws-today" }),
      ],
      lang: "en", now: evening,
      bills: [{ workspaceId: "ws-budget", label: "Streaming", cents: 1299, day: 15, currency: "EUR" }],
    });
    expect(digest.loops.map((loop) => loop.kind)).toEqual(["carry", "carry", "tomorrow"]);
  });
});

describe("time, since and speed", () => {
  it.each([
    [4, "night"], [5, "morning"], [11, "morning"], [12, "afternoon"],
    [17, "afternoon"], [18, "evening"], [22, "evening"], [23, "night"], [0, "night"],
  ] as const)("greets the %i:00 hour as %s", (hour, greeting) => {
    expect(todayDigest({ workspaces: [], lang: "en", now: new Date(2026, 11, 14, hour, 0) }).greeting).toBe(greeting);
  });

  it("compares with the previous snapshot, never a same-day one", () => {
    const previous: TodaySnapshot = { date: "2026-12-13", values: { "ws-day": { day: "Done by 11:40" } } };
    const digest = todayDigest({ workspaces: [daySpace()], lang: "en", now: NOW, snapshot: previous });
    expect(digest.since).toEqual([
      { workspaceId: "ws-day", label: "Finish · since yesterday", before: "Done by 11:40", after: "Done by 10:30" },
    ]);
    expect(todayDigest({ workspaces: [daySpace()], lang: "en", now: NOW, snapshot: null }).since).toEqual([]);
    const older = { ...previous, date: "2026-12-10" };
    expect(todayDigest({ workspaces: [daySpace()], lang: "en", now: NOW, snapshot: older }).since[0]?.label).toBe("Finish · since Dec 10");
    const same = { date: "2026-12-14", values: { "ws-day": { day: "Done by 10:30" } } };
    expect(todayDigest({ workspaces: [daySpace()], lang: "en", now: NOW, snapshot: same }).since).toEqual([]);
  });

  it("crosses midnight and the year boundary with local dates", () => {
    const dec31 = daySpace({ id: "ws-31", date: "2026-12-31" });
    const before = todayDigest({ workspaces: [dec31], lang: "en", now: new Date(2026, 11, 31, 23, 59) });
    expect(before.clauses[0]).toMatchObject({ kind: "day", workspaceId: "ws-31" });
    expect(before.loops[0]?.kind).toBe("tomorrow");
    expect(before.greeting).toBe("night");

    const jan1 = daySpace({ id: "ws-1", date: "2027-01-01", updatedAt: 2 });
    const after = todayDigest({ workspaces: [dec31, jan1], lang: "en", now: new Date(2027, 0, 1, 0, 1) });
    expect(after.clauses[0]).toMatchObject({ kind: "day", workspaceId: "ws-1" });
    expect(after.loops[0]).toMatchObject({
      kind: "carry", id: "carry:ws-31:2026-12-31", text: "2 tasks left from yesterday · 1 h 30",
    });
    const snapshot: TodaySnapshot = { date: "2026-12-31", values: { "ws-1": { day: "Done by 11:40" } } };
    const since = todayDigest({ workspaces: [jan1], lang: "en", now: new Date(2027, 0, 1, 0, 1), snapshot });
    expect(since.since[0]?.label).toBe("Finish · since yesterday");
  });

  it("reads sixty spaces in under ten milliseconds", () => {
    const workspaces = Array.from({ length: 60 }, (_, index) => daySpace({
      id: `ws-${index}`, updatedAt: index, tasks: [{ label: `Video edit ${index}`, minutes: 30 + index }],
    }));
    const input = { workspaces, lang: "en" as const, now: NOW, money: money18 };
    todayDigest(input);
    const best = Math.min(...Array.from({ length: 3 }, () => {
      const started = performance.now();
      todayDigest(input);
      return performance.now() - started;
    }));
    expect(best).toBeLessThan(10);
  });
});

