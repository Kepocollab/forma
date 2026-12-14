import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { IntentLayer } from "./IntentLayer";
import { IntentChips, buildChips, selectRange } from "./IntentChips";
import { IntentPreview } from "./IntentPreview";
import { analyzeIntent, assumedStartAt, createAnnouncer, hasBareTaskCount, spanLabel, ANNOUNCE_DELAY } from "./useIntent";
import { dayIntent } from "@/day/dayIntent";
import { intentTokens } from "@/engine/intentTokens";

const at = (hours: number, minutes: number, seconds = 0) => new Date(2026, 11, 14, hours, minutes, seconds);
const DAY_TEXT = "Can I finish my video by 18:00? Editing 90 min, subtitles 30, export 25";

function layer(text: string, lang: "en" | "fr" = "en") {
  return renderToStaticMarkup(<IntentLayer text={text} textareaRef={createRef<HTMLTextAreaElement>()} lang={lang} />);
}

function preview(text: string, lang: "en" | "fr" = "en", now = at(15, 5)) {
  return renderToStaticMarkup(
    <IntentPreview text={text} lang={lang} now={now} fallback={<span data-testid="fallback">dial</span>} />,
  );
}

describe("IntentLayer mirror", () => {
  it("underlines exactly the deadline and task the local planner counted", () => {
    const html = layer(DAY_TEXT);
    expect(html).toContain('data-kind="deadline"');
    expect(html).toContain("by 18:00");
    expect(html).toContain("Editing 90 min");
    expect(html.match(/class="intent-token"/g)).toHaveLength(2);
    expect(html).not.toMatch(/data-kind="[^"]*">subtitles|data-kind="[^"]*">export/);
  });

  it("keeps the same recognised offsets on accents and emoji", () => {
    const text = "🎬 Je dois finir avant 18h : montage 90 min";
    const html = layer(text, "fr");
    expect(html).toContain("avant 18h");
    expect(html).toContain("montage 90 min");
    expect(html.match(/data-kind="deadline"/g)).toHaveLength(1);
    expect(html.match(/data-kind="task"/g)).toHaveLength(1);
  });

  it("renders nothing but the sentence when the day planner has no intent", () => {
    const html = layer("Lisbon vs Tokyo vs Berlin");
    expect(html).toContain("Lisbon vs Tokyo vs Berlin");
    expect(html).not.toContain("intent-token");
  });
});

describe("IntentPreview", () => {
  it("renders the fallback alone for non-day text", () => {
    const html = preview("Lisbon vs Tokyo vs Berlin");
    expect(html).toContain('data-testid="fallback"');
    expect(html).not.toContain('data-testid="intent-preview"');
  });

  it("answers a fitting day with the exact schedule, ribbon, tasks and Enter caption", () => {
    const html = preview("From 16:30, editing 55 min, finish by 18:00");
    expect(html).toContain('data-testid="intent-preview"');
    expect(html).toContain("Yes. Finish at 17:25");
    expect(html).toContain("35 min before 18:00");
    expect(html).toContain("Press Enter to open it");
    expect(html).toContain("Editing");
    expect(html).toContain("55 min");
    expect(html).toContain('data-testid="day-ruler"');
    expect(html).toContain('aria-live="polite"');
    expect(html).not.toContain("Add a unit (min/h)");
    expect(html).not.toMatch(/\bAI\b|\bIA\b/);
  });

  it("explains a bare task number instead of silently dropping it", () => {
    const html = preview(DAY_TEXT);
    expect(html).toContain("Add a unit (min/h) to count it");
    expect(html).toContain("Editing");
    expect(html).not.toContain("Subtitles");
    expect(preview("Je dois finir avant 18h : montage 90 min, sous-titres 30", "fr"))
      .toContain("Ajoute une unité (min/h) pour le compter");
  });

  it("says late, passed and next-day without inventing an outcome", () => {
    expect(preview("Can I finish by 18:00? Editing 150 min", "en", at(16, 0)))
      .toContain("No. 30 min short of 18:00");
    expect(preview("Can I finish by 18:00? Editing 150 min", "en", at(19, 0)))
      .toContain("Deadline already passed");
    expect(preview("Editing 100 min by 23:59", "en", at(23, 0)))
      .toContain("Ends tomorrow 00:40");
  });

  it("speaks French with narrow no-break spaces and no AI wording", () => {
    const html = preview("Je dois finir avant 18h : montage 90 min", "fr");
    expect(html).toContain("Oui. Fin à 16:35");
    expect(html).toContain(`1\u202Fh 25 avant 18:00`);
    expect(html).toContain("Ma journée");
    expect(html).toContain("Appuie sur Entrée pour l’ouvrir");
    expect(html).not.toMatch(/\bAI\b|\bIA\b/);
  });
});

describe("IntentChips", () => {
  it("offers the declared Start now assumption only when no start was given", () => {
    const assumed = renderToStaticMarkup(<IntentChips text="Editing 90 min by 18:00" lang="en" now={at(15, 5)} />);
    expect(assumed).toContain("Start now");
    expect(assumed).toContain('aria-label="Start now · 15:05"');
    expect(assumed).toContain('aria-label="Deadline 18:00"');
    expect(assumed).toContain('aria-label="Editing · 90 min"');
    const explicit = renderToStaticMarkup(<IntentChips text="Start 14:00, editing 90 min" lang="en" now={at(15, 5)} />);
    expect(explicit).not.toContain("Start now");
    expect(explicit).toContain("Start");
    expect(explicit).toContain("14:00");
  });

  it("caps at five chips and counts the remainder with Intl", () => {
    const text = "Deadline 18:00. Editing 90 min, subtitles 30 min, export 25 min, review 15 min, render 20 min";
    const tokens = intentTokens(text, "en");
    const plan = dayIntent(text);
    const chips = buildChips(tokens, plan, 905, "en");
    expect(chips).toHaveLength(7);
    expect(chips.map((chip) => chip.label)).toContain("Start now");
    const html = renderToStaticMarkup(<IntentChips text={text} lang="en" now={at(15, 5)} />);
    expect(html.match(/intent-chip-label/g)).toHaveLength(5);
    expect(html).toContain("+2");
  });

  it("selects the exact token range and focuses the field", () => {
    const field = { focus: vi.fn(), setSelectionRange: vi.fn() };
    selectRange(field, 7, 15);
    expect(field.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(field.setSelectionRange).toHaveBeenCalledWith(7, 15);
  });

  it("renders French chip copy", () => {
    const html = renderToStaticMarkup(<IntentChips text="Je dois finir avant 18h : montage 90 min" lang="fr" now={at(15, 5)} />);
    expect(html).toContain("Échéance");
    expect(html).toContain("Départ maintenant");
    expect(html).toContain("Montage");
    expect(html).toContain(`90\u202Fmin`);
  });
});

describe("pure intent helpers", () => {
  it("moves the assumed start to the next five-minute step, never past 23:59", () => {
    expect(assumedStartAt(at(15, 5))).toBe(905);
    expect(assumedStartAt(at(15, 5, 30))).toBe(910);
    expect(assumedStartAt(at(23, 59, 30))).toBe(1439);
  });

  it("labels durations through Intl and keeps French narrow spaces", () => {
    expect(spanLabel(45, "en")).toBe("45 min");
    expect(spanLabel(75, "en")).toBe("1 h 15");
    expect(spanLabel(75, "fr")).toBe(`1\u202Fh 15`);
    expect(spanLabel(1440, "fr")).toBe(`24\u202Fh`);
  });

  it("flags a bare number after a task-like word, but not a counted duration or a clock", () => {
    expect(hasBareTaskCount(DAY_TEXT, intentTokens(DAY_TEXT, "en"))).toBe(true);
    expect(hasBareTaskCount("Editing 90 min by 18:00", intentTokens("Editing 90 min by 18:00", "en"))).toBe(false);
    expect(hasBareTaskCount("Finir avant 18h : montage 90 min, sous-titres 30", intentTokens("Finir avant 18h : montage 90 min, sous-titres 30", "fr"))).toBe(true);
    expect(hasBareTaskCount("See you at 18:00", [])).toBe(false);
  });

  it("announces a burst once, 600 ms after the last keystroke", () => {
    vi.useFakeTimers();
    try {
      const emit = vi.fn();
      const writer = createAnnouncer(emit);
      writer.push("Understood: deadline");
      writer.push("Understood: deadline 18:00");
      writer.push("Understood: deadline 18:00, 1 task");
      vi.advanceTimersByTime(ANNOUNCE_DELAY - 1);
      expect(emit).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(emit).toHaveBeenCalledTimes(1);
      expect(emit).toHaveBeenCalledWith("Understood: deadline 18:00, 1 task");
      writer.cancel();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a 300-character prompt well inside a frame budget", () => {
    const filler = "We review the film with the client and note each retake before lunch. ";
    const text = `Can I finish my video by 18:00? Editing 90 min, subtitles 30, export 25. ${filler.repeat(4)}`;
    expect(text.length).toBeGreaterThan(300);
    for (let warm = 0; warm < 3; warm += 1) analyzeIntent(text, "en", at(15, 5));
    const started = performance.now();
    for (let run = 0; run < 40; run += 1) analyzeIntent(text, "en", at(15, 5));
    const average = (performance.now() - started) / 40;
    expect(average).toBeLessThan(4);
  });
});
