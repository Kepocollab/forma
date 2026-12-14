import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { TodayDigest } from "@/engine/todayDigest";
import { ExampleMorningLink, TodayHeader } from "./TodayHeader";
import { SampleBanner } from "./SampleBanner";
import { clauseHandler, clauseInk, clauseName } from "./TodaySentence";
import { clauseConnector, clauseText, sentenceText } from "@/engine/todaySentence";
import { loopIntent } from "./OpenLoops";
import { sinceChipText } from "./SinceChip";

const digest: TodayDigest = {
  greeting: "morning",
  clauses: [
    {
      kind: "day", workspaceId: "ws-day", title: "Example · today", tone: "ok",
      fact: "you can finish by 17:25", lead: "you can finish by 17:25",
    },
    {
      kind: "money", workspaceId: "ws-budget", title: "Example · spending",
      fact: "have €18 safe to spend today", lead: "you have €18 safe to spend today",
    },
    {
      kind: "project", workspaceId: "ws-launch", title: "Example · launch",
      fact: "the launch still holds February 11", lead: "the launch still holds February 11",
    },
  ],
  loops: [
    { kind: "carry", id: "carry:ws-day:2026-12-13", workspaceId: "ws-day", text: "2 tasks left from yesterday · 20 min", count: 2, minutes: 20 },
    { kind: "bill", id: "bill:ws-budget:15:Bills", workspaceId: "ws-budget", text: "Bills due tomorrow · €35", day: 15 },
  ],
  since: [{ workspaceId: "ws-day", label: "Finish · since yesterday", before: "Done by 11:40", after: "Done by 17:25" }],
};

const noop = () => {};
const props = { digest, lang: "en" as const, date: "2026-12-14", onOpen: noop, onCarry: () => true, onUndoCarry: () => true };
const todayCss = readFileSync(new URL("../../styles/today.css", import.meta.url), "utf8");

/** Visible words only, the way the eye reads the heading. */
function words(html: string): string {
  return html.replace(/<[^>]+>/gu, "").replace(/&amp;/gu, "&").replace(/\u00A0/gu, " ").replace(/\s+/gu, " ").trim();
}

/** Visible words of the h1 only, without the quiet delta chip. */
function headingWords(html: string): string {
  const heading = html.slice(html.indexOf("<h1"), html.indexOf("</h1>"));
  return words(heading.replace(/<span class="today-since"[\s\S]*?<\/span>/u, ""));
}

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
    expect(headingWords(html)).toBe(
      "You can finish by 17:25, have €18 safe to spend today, and the launch still holds February 11.",
    );
  });

  it("renders facts only: no workspace title leaks into the sentence", () => {
    const html = renderToStaticMarkup(<TodayHeader {...props} reducedMotion={false} />);
    expect(headingWords(html)).not.toContain("Example ·");
    expect(headingWords(html)).not.toContain(" · ");
    expect(headingWords(html).endsWith("February 11.")).toBe(true);
  });

  it("keeps the workspace name on the button tooltip and its accessible name", () => {
    const html = renderToStaticMarkup(<TodayHeader {...props} reducedMotion={false} />);
    expect(html).toContain('title="Open Example · spending"');
    expect(html).toContain('aria-label="Open Example · spending"');
    expect(clauseName(digest.clauses[0]!, "fr")).toBe("Ouvrir Example · today");
    const french = renderToStaticMarkup(<TodayHeader {...props} lang="fr" reducedMotion={false} />);
    expect(french).toContain('title="Ouvrir Example · spending"');
  });

  it("shows the real delta after its clause and keeps it available as text", () => {
    const html = renderToStaticMarkup(<TodayHeader {...props} reducedMotion={false} />);
    expect(html).toContain("was 11:40 yesterday");
    expect(html).toContain('title="Finish · since yesterday · Done by 11:40"');
    expect(html).toContain('aria-description="Finish · since yesterday · Done by 11:40"');
  });

  it("renders up to three compact loops, one action each, and a count beside the label", () => {
    const html = renderToStaticMarkup(<TodayHeader {...props} reducedMotion={false} />);
    expect(html).toContain("Waiting on you");
    expect((html.match(/data-testid="today-loop"/gu) ?? []).length).toBe(2);
    expect(html).toContain('data-testid="today-loops-count">2<');
    expect(html).toContain('class="today-loop-text" title="2 tasks left from yesterday · 20 min"');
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

  it("writes the same briefing in French with counts that read as words", () => {
    const french: TodayDigest = {
      ...digest,
      clauses: [
        {
          kind: "day", workspaceId: "ws-day", title: "Exemple · aujourd’hui", tone: "ok",
          fact: "vous pouvez finir à 17:25", lead: "vous pouvez finir à 17:25",
        },
        {
          kind: "money", workspaceId: "ws-budget", title: "Exemple · dépenses",
          fact: "avoir 18\u202F€ disponibles aujourd’hui", lead: "vous avez 18\u202F€ disponibles aujourd’hui",
        },
        {
          kind: "project", workspaceId: "ws-launch", title: "Exemple · lancement",
          fact: "le lancement tient toujours le 11 février", lead: "le lancement tient toujours le 11 février",
        },
      ],
      since: [{ workspaceId: "ws-day", label: "Fin · depuis hier", before: "Fin à 11:40", after: "Fin à 17:25" }],
    };
    const html = renderToStaticMarkup(<TodayHeader {...props} digest={french} lang="fr" reducedMotion={false} />);
    expect(html).toContain("Bonjour");
    expect(html).toMatch(/Lundi 14\s*décembre/u);
    expect(headingWords(html)).toBe(
      "Vous pouvez finir à 17:25, avoir 18 € disponibles aujourd’hui, et le lancement tient toujours le 11 février.",
    );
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
    expect(clauseText(digest.clauses[1]!, 0)).toBe("You have €18 safe to spend today");
    expect(clauseText(digest.clauses[1]!, 1)).toBe("have €18 safe to spend today");
    expect(clauseConnector(1, 2, "en")).toBe(" and\u00A0");
    expect(clauseConnector(1, 3, "en")).toBe(", ");
    expect(clauseConnector(2, 3, "en")).toBe(", and\u00A0");
    expect(clauseConnector(2, 3, "fr")).toBe(", et\u00A0");
    expect(clauseConnector(0, 3, "en")).toBe("");
    expect(clauseInk(digest.clauses[0]!)).toBe("amber");
    expect(clauseInk(digest.clauses[1]!)).toBe("steel");
    expect(clauseInk(digest.clauses[2]!)).toBe("iris");
    expect(sentenceText([digest.clauses[1]!], "en")).toBe("You have €18 safe to spend today.");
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

  it("keeps the sample notice above the greeting, with one honest way out", () => {
    const clear = vi.fn();
    const english = renderToStaticMarkup(<TodayHeader {...props} reducedMotion
      sampleBanner={<SampleBanner lang="en" onClear={clear} />} />);
    expect(english).toContain('data-testid="sample-banner"');
    expect(english).toContain("Editable sample · Everything stays on this device");
    expect(english).toContain('data-testid="clear-sample-morning"');
    expect(english).toContain("Clear &amp; start fresh");
    expect(english.indexOf("today-sample-banner")).toBeLessThan(english.indexOf("today-greet"));
    expect(english).not.toContain("●");

    const french = renderToStaticMarkup(<SampleBanner lang="fr" onClear={clear} />);
    expect(french).toContain("Aperçu modifiable · Tout reste sur cet appareil");
    expect(french).toContain("Effacer et partir de zéro");
    expect(french).toContain("min-h-11");

    const plain = renderToStaticMarkup(<TodayHeader {...props} reducedMotion />);
    expect(plain).not.toContain("today-sample-banner");
    expect(plain).not.toContain('data-testid="clear-sample-morning"');
  });
});

describe("the briefing layout rules", () => {
  it("marks a token with a 1 px dotted underline in its own ink", () => {
    expect(todayCss).toMatch(/\.today-token \{[^}]*color: var\(--ink-data, var\(--fg\)\)/u);
    expect(todayCss).toMatch(/\.today-token \{[^}]*text-decoration-style: dotted/u);
    expect(todayCss).toMatch(/text-decoration-thickness: 1px/u);
    expect(todayCss).toMatch(/text-underline-offset: 5px/u);
    expect(todayCss).toMatch(/text-decoration-color: color-mix\(in srgb, currentColor 22%, transparent\)/u);
    expect(todayCss).toContain(".today-token:hover { text-decoration-style: solid; text-decoration-color: currentColor; }");
    expect(todayCss).not.toMatch(/\.today-token-text \{[^}]*background-size/u);
  });

  it("keeps the connector a muted inline word and gives the briefing the whole row", () => {
    expect(todayCss).toMatch(/\.today-join \{[^}]*display: inline/u);
    expect(todayCss).toMatch(/\.today-join \{[^}]*color: var\(--fg-muted\)/u);
    expect(todayCss).toContain("text-wrap: balance");
    expect(todayCss).toContain(".fs-home[data-returning=true] .fs-workshop-heading:has(> .today-head)");
    expect(todayCss).toContain(".fs-home[data-returning=true] .fs-home-inputs:has(.today-head) .fs-compose");
    expect(todayCss).toMatch(/grid-template-columns: 3px minmax\(0, 1fr\) auto/u);
  });
});
