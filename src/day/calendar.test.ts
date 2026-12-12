import { describe, expect, it } from "vitest";
import { dayCalendar } from "./calendar";
import type { DayPlan } from "./schedule";

const work: DayPlan = {
  date: "2026-12-31", start: 1320, deadline: 1430, lang: "fr", split: true,
  tasks: [{ label: "Rédaction", minutes: 90 }, { label: "Envoi", minutes: 15 }],
  busy: [{ label: "Réunion privée", start: 1350, end: 1380 }],
};

describe("Local calendar export", () => {
  it("exports the actual task intervals, split around meetings and across year end", () => {
    const file = dayCalendar(work, "test-workspace", new Date("2026-12-30T14:12:34Z"))!;
    expect(file).toContain("DTSTAMP:20261230T141234Z");
    expect(file).not.toContain("Réunion privée");
    expect(file).not.toContain("test-workspace");
    expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(file).toContain("DTSTART:20261231T220000\r\nDTEND:20261231T223000");
    expect(file).toContain("DTSTART:20261231T230000\r\nDTEND:20270101T000000");
    expect(file).toContain("DTSTART:20270101T000000\r\nDTEND:20270101T001500");
    const uids = (s: string) => s.match(/^UID:.*$/gm);
    expect(new Set(uids(file)).size).toBe(3);
    expect(uids(dayCalendar(work, "test-workspace")!)).toEqual(uids(file));
    expect(uids(dayCalendar(work, "other-workspace")!)).not.toEqual(uids(file));
    expect(file.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("escapes event text and folds multibyte labels by octet", () => {
    const label = "Photo, vidéo; \\\r\nBEGIN:VALARM " + "é".repeat(95);
    const file = dayCalendar({ ...work, tasks: [{ label, minutes: 15 }] }, "x")!;
    expect(file).not.toContain("\r\nBEGIN:VALARM");
    expect(file).toContain("SUMMARY:Photo\\, vidéo\\; \\\\\\nBEGIN:VALARM");
    for (const line of file.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(file.replaceAll("\r\n ", "")).toContain("é".repeat(95));
  });

  it("will not create an appointment on an invalid day or with an incomplete schedule", () => {
    expect(dayCalendar({ ...work, date: "2026-02-29" }, "x")).toBeNull();
    expect(dayCalendar({ ...work, start: null }, "x")).toBeNull();
  });
});
