import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { TodayDigest } from "@/engine/todayDigest";
import { ExampleMorningLink, TodayHeader } from "./TodayHeader";
import { clauseConnector, clauseHandler, clauseInk, clausePart } from "./TodaySentence";
import { loopIntent } from "./OpenLoops";
import { sinceChipText } from "./SinceChip";

const digest: TodayDigest = {
  greeting: "morning",
  clauses: [
    { kind: "day", workspaceId: "ws-day", text: "Video edit · Done by 17:25", tone: "ok" },
    { kind: "money", workspaceId: "ws-budget", text: "You can spend €18 today" },
    { kind: "project", workspaceId: "ws-launch", text: "Website launch · Ends February 11" },
  ],
  loops: [
    { kind: "carry", id: "carry:ws-day:2026-12-13", workspaceId: "ws-day", text: "2 tasks left from yesterday · 35 min", count: 2, minutes: 35 },
    { kind: "bill", id: "bill:ws-budget:15:Bills", workspaceId: "ws-budget", text: "Bills due tomorrow · €35", day: 15 },
  ],
  since: [{ workspaceId: "ws-day", label: "Finish · since yesterday", before: "Done by 11:40", after: "Done by 17:25" }],
};

const noop = () => {};
const props = { digest, lang: "en" as const, date: "2026-12-14", onOpen: noop, onCarry: () => true, onUndoCarry: () => true };

describe("the returning home briefing", () => {
  it("greets, dates and composes one h1 sentence with three ink buttons", () => {
    const html = renderToStaticMarkup(<TodayHeader {...props} reducedMotion={false} />);
    expect(html).toContain("Good morning");
    expect(html).toContain("Monday, December 14");
    expect((html.match(/<h1/gu) ?? []).length).toBe(1);
    expect(html).toContain('data-ink="amber"');
    expect(html).toContain('data-ink="steel"');
    expect(html).toContain('data-ink="iris"');
    expect(html).toContain('data-workspace="ws-day"');
    expect(html).toContain("Done by 17:25");
    expect(html).toContain("you can spend €18 today");
    expect(html).toContain("Website launch · Ends February 11");
    expect(html).toContain(" and ");
  });

  it("shows the real delta after its clause and keeps it available as text", () => {
    const html = renderToStaticMarkup(<TodayHeader {...props} reducedMotion={false} />);
    expect(html).toContain("was 11:40 yesterday");
    expect(html).toContain('title="Finish · since yesterday · Done by 11:40"');
    expect(html).toContain('aria-description="Finish · since yesterday · Done by 11:40"');
  });

  it("renders up to three loops with exactly one action each and no status dots", () => {
    const html = renderToStaticMarkup(<TodayHeader {...props} reducedMotion={false} />);
    expect(html).toContain("Waiting on you");
    expect((html.match(/data-testid="today-loop"/gu) ?? []).length).toBe(2);
    expect(html).toContain("Move to today");
    expect(html).toContain(">Open</button>");
    expect(html).not.toContain("●");
  });

  it("falls back to the plain My spaces heading when nothing can answer", () => {
    const empty: TodayDigest = { greeting: "morning", clauses: [], loops: [], since: [] };
    const html = renderToStaticMarkup(<TodayHeader {...props} digest={empty} reducedMotion={false} />);
    expect(html).toContain('class="forma-home-mask-roll"');
    expect(html).toContain("My spaces");
    expect(html).not.toContain("today-greet");
    expect(html).not.toContain("today-sentence");
    expect((html.match(/<h1/gu) ?? []).length).toBe(1);
  });

  it("writes the same briefing in French with narrow no-break spacing", () => {
    const french: TodayDigest = {
      ...digest,
      clauses: [
        { kind: "day", workspaceId: "ws-day", text: "Montage vidéo · Fin à 17:25", tone: "ok" },
        { kind: "money", workspaceId: "ws-budget", text: "Vous pouvez dépenser 18\u202f€ aujourd’hui" },
        { kind: "project", workspaceId: "ws-launch", text: "Lancement site · Fin le 11 février" },
      ],
      since: [{ workspaceId: "ws-day", label: "Fin · depuis hier", before: "Fin à 11:40", after: "Fin à 17:25" }],
    };
    const html = renderToStaticMarkup(<TodayHeader {...props} digest={french} lang="fr" reducedMotion={false} />);
    expect(html).toContain("Bonjour");
    expect(html).toMatch(/Lundi 14\s*décembre/u);
    expect(html).toContain("vous pouvez dépenser 18");
    expect(html).toContain(", et ");
    expect(html).toContain("était 11:40 hier");
    expect(html).toContain("Déplacer à aujourd’hui");
    expect(html).toContain("Ouvrir");
  });

  it("removes every entrance class under reduced motion", () => {
    const moving = renderToStaticMarkup(<TodayHeader {...props} reducedMotion={false} />);
    expect(moving).toContain("today-rise");
    expect(moving).toContain("today-greet-in");
    expect(moving).toContain("today-loops-enter");
    expect(moving).toContain('data-motion="on"');
    const quiet = renderToStaticMarkup(<TodayHeader {...props} reducedMotion />);
    expect(quiet).not.toContain("today-rise");
    expect(quiet).not.toContain("today-greet-in");
    expect(quiet).not.toContain("today-loops-enter");
    expect(quiet).toContain('data-motion="off"');
    expect(quiet).toContain("was 11:40 yesterday");
  });

  it("keeps the clause callback, sentence casing and ink families honest", () => {
    const open = vi.fn();
    clauseHandler(open, "ws-day")();
    expect(open).toHaveBeenCalledWith("ws-day");
    expect(clausePart("Video edit · Done by 17:25", false)).toBe("Video edit · Done by 17:25");
    expect(clausePart("Done by 17:25", false)).toBe("done by 17:25");
    expect(clausePart("Done by 17:25", true)).toBe("Done by 17:25");
    expect(clauseConnector(1, 2, "en")).toBe(" and ");
    expect(clauseConnector(1, 3, "en")).toBe(", ");
    expect(clauseConnector(2, 3, "en")).toBe(", and ");
    expect(clauseConnector(2, 3, "fr")).toBe(", et ");
    expect(clauseInk(digest.clauses[0]!)).toBe("amber");
    expect(clauseInk(digest.clauses[1]!)).toBe("steel");
    expect(clauseInk(digest.clauses[2]!)).toBe("iris");
  });

  it("names each loop action once and derives the quiet delta", () => {
    expect(loopIntent(digest.loops[0]!, "en")).toMatchObject({ label: "Move to today", mutates: true });
    expect(loopIntent(digest.loops[1]!, "en")).toMatchObject({ label: "Open", mutates: false });
    expect(loopIntent(digest.loops[0]!, "fr").label).toBe("Déplacer à aujourd’hui");
    expect(sinceChipText(digest.since[0]!, "en")).toBe("was 11:40 yesterday");
    expect(sinceChipText({ workspaceId: "x", label: "Fin · depuis hier", before: "Fin à 11:40", after: "Fin à 17:25" }, "fr"))
      .toBe("était 11:40 hier");
    expect(sinceChipText({ workspaceId: "x", label: "Finish · since Dec 10", before: "Done by 09:15", after: "Done by 10:30" }, "en"))
      .toBe("was 09:15 on Dec 10");
    expect(sinceChipText({ workspaceId: "x", label: "End date · since yesterday", before: "Ends February 11", after: "Ends February 14" }, "en"))
      .toBe("was February 11 yesterday");
    expect(sinceChipText({ workspaceId: "x", label: "Finish · since yesterday", before: "Day complete", after: "Done by 09:00" }, "en"))
      .toBe("was complete yesterday");
    expect(sinceChipText({ workspaceId: "x", label: "Fin · depuis hier", before: "Fin le 5 déc.", after: "Fin le 8 déc." }, "fr"))
      .toBe("était le 5 déc. hier");
  });

  it("offers the first-run example morning with one quiet control", () => {
    const onClick = vi.fn();
    const html = renderToStaticMarkup(<ExampleMorningLink lang="en" onClick={onClick} />);
    expect(html).toContain("See an example morning");
    expect(html).toContain('type="button"');
    const french = renderToStaticMarkup(<ExampleMorningLink lang="fr" onClick={onClick} />);
    expect(french).toContain("Voir un exemple de matin");
  });
});
