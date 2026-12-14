import { describe, expect, it } from "vitest";
import { intentSummary, intentTokens } from "./intentTokens";
import { dayIntent } from "@/day/dayIntent";

const today = "2026-12-14";

function read(text: string, lang: "en" | "fr" = "en", day = today) {
  return intentTokens(text, lang, day).map((token) => ({ ...token, text: text.slice(token.start, token.end) }));
}

describe("intentTokens", () => {
  it("underlines the deadline and the one task the parser really counted", () => {
    const text = "Can I finish my video by 18:00? Editing 90 min, subtitles 30, export 25";
    const tokens = read(text);
    expect(tokens.map((token) => `${token.kind}:${token.text}`)).toEqual(["deadline:by 18:00", "task:Editing 90 min"]);
    expect(tokens[0]).toMatchObject({ label: "18:00", minutes: 1080 });
    expect(tokens[1]).toMatchObject({ label: "Editing", minutes: 90 });
    expect(tokens.some((token) => token.text === "30" || token.text === "25")).toBe(false);
  });

  it("leaves a fixed meeting on the ruler, not in the understood tokens", () => {
    const text = "Meeting 15:00 to 15:30, editing 90 min, finish by 18:00";
    const tokens = read(text);
    expect(tokens.map((token) => `${token.kind}:${token.text}`)).toEqual(["task:editing 90 min", "deadline:by 18:00"]);
  });

  it("falls back to a duration token when the label is not glued to its number", () => {
    const text = "Editing for 90 min, finish by 18:00";
    const tokens = read(text);
    expect(tokens.map((token) => `${token.kind}:${token.text}`)).toEqual(["duration:90 min", "deadline:by 18:00"]);
    expect(tokens[0]).toMatchObject({ label: "Editing", minutes: 90 });
  });

  it("counts every task once the units are written, and summarises the plan", () => {
    const text = "Can I finish my video by 18:00? Editing 90 min, subtitles 30 min, export 25 min";
    const tokens = read(text);
    expect(tokens.map((token) => token.text)).toEqual(["by 18:00", "Editing 90 min", "subtitles 30 min", "export 25 min"]);
    expect(tokens.map((token) => token.label)).toEqual(["18:00", "Editing", "Subtitles", "Export"]);
    const plan = dayIntent(text, today);
    expect(intentSummary(tokens, plan, "en")).toBe("Understood: deadline 18:00, 3 tasks");
  });

  it("reads French cues and accents without inventing anything", () => {
    const text = "Je dois finir avant 18h : montage 90 min, sous-titres 30 min";
    const tokens = read(text, "fr");
    expect(tokens.map((token) => `${token.kind}:${token.text}`)).toEqual([
      "deadline:avant 18h", "task:montage 90 min", "task:sous-titres 30 min",
    ]);
    expect(intentSummary(tokens, dayIntent(text, today), "fr")).toBe("Compris\u202F: échéance 18:00, 2 tâches");
  });

  it("marks a start time only when the plan starts there", () => {
    const text = "From 14:00, editing 90 min";
    const tokens = read(text);
    expect(tokens.map((token) => token.text)).toEqual(["From 14:00", "editing 90 min"]);
    expect(tokens[0]).toMatchObject({ kind: "start", minutes: 840, label: "14:00" });
    expect(dayIntent(text, today)?.start).toBe(840);
  });

  it("keeps the original offsets for tomorrow and a 12-hour clock", () => {
    const tomorrow = "Tomorrow from 9am, editing 90 min";
    expect(dayIntent(tomorrow, today)?.date).toBe("2026-12-15");
    const start = read(tomorrow)[0];
    expect(start).toMatchObject({ kind: "start", minutes: 540 });
    expect(tomorrow.slice(start!.start, start!.end)).toBe("from 9am");

    const evening = "Editing 90 min, done by 6pm";
    const deadline = read(evening).find((token) => token.kind === "deadline");
    expect(deadline).toMatchObject({ kind: "deadline", minutes: 1080, label: "18:00" });
    expect(evening.slice(deadline!.start, deadline!.end)).toBe("by 6pm");
  });

  it("indexes UTF-16 offsets on the original sentence, emoji and accents included", () => {
    const text = "🎬 Je dois finir avant 18h : montage 90 min, sous-titres 30 min";
    const tokens = read(text, "fr");
    expect(tokens.map((token) => token.text)).toEqual(["avant 18h", "montage 90 min", "sous-titres 30 min"]);
    expect(tokens[0]?.start).toBe(text.indexOf("avant 18h"));
    let edge = 0;
    for (const token of tokens) {
      expect(token.start).toBeGreaterThanOrEqual(edge);
      expect(token.end).toBeGreaterThan(token.start);
      edge = token.end;
    }
  });

  it("returns nothing when the local planner has no intent", () => {
    expect(read("Lisbon vs Tokyo vs Berlin")).toEqual([]);
    expect(intentSummary([], null, "en")).toBe("");
  });

  it("stays quick on a long brief", () => {
    const filler = "We walk through every shot with the client and note each retake before lunch. ";
    const text = `Start 09:00, finish by 18:00. Editing 90 min, subtitles 30 min, export 25 min. ${filler.repeat(30)}`;
    expect(text.length).toBeGreaterThan(2000);
    expect(dayIntent(text, today)).not.toBeNull();
    expect(intentTokens(text, "en", today).length).toBeGreaterThan(0);
    const started = performance.now();
    for (let run = 0; run < 5; run += 1) intentTokens(text, "en", today);
    expect((performance.now() - started) / 5).toBeLessThan(25);
    expect(intentTokens(text, "en", today).length).toBeGreaterThan(0);
  });
});
