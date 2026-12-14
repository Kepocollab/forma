import { describe, expect, it } from "vitest";
import { busyText, readDay } from "@/day/program";
import { parseIcsBusy, readIcsSource } from "./icsReader";

const DAY = "2026-12-14";
const pad = (value: number) => String(value).padStart(2, "0");
const localDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const localMinutes = (date: Date) => date.getHours() * 60 + date.getMinutes();

function calendar(...events: string[]): string {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].join("\r\n");
}

function event(...lines: string[]): string {
  return ["BEGIN:VEVENT", ...lines, "END:VEVENT"].join("\r\n");
}

describe("Read-only .ics calendar import", () => {
  it("reads floating times and unfolds RFC 5545 continuation lines", () => {
    const raw = calendar(
      event("DTSTART:20261214T093000", "DTEND:20261214T103000",
        "SUMMARY:Point \u00e9quipe avec un titre vraiment tr\u00e8s long qui", " est repli\u00e9"),
      event("DTSTART:20261214T140000", "DURATION:PT1H", "SUMMARY:Revue"),
    );
    const slots = parseIcsBusy(raw, DAY);
    expect(slots.map((slot) => [slot.start, slot.end])).toEqual([[570, 630], [840, 900]]);
    expect(slots[0]?.label).toContain("Point \u00e9quipe");
    expect(slots[0]?.label).toContain("repli\u00e9");
  });

  it("converts UTC and TZID events to the local wall clock, even for Windows zone names", () => {
    const utc = new Date("2026-12-14T08:30:00Z");
    const utcRaw = calendar(event("DTSTART:20261214T083000Z", "DTEND:20261214T093000Z", "SUMMARY:Appel"));
    expect(parseIcsBusy(utcRaw, localDay(utc))[0]).toMatchObject({ start: localMinutes(utc), end: localMinutes(utc) + 60 });

    const paris = new Date("2026-12-14T08:30:00Z"); // 09:30 in Paris during winter time
    const parisRaw = calendar(event("DTSTART;TZID=Europe/Paris:20261214T093000",
      "DTEND;TZID=Europe/Paris:20261214T103000", "SUMMARY:Atelier"));
    expect(parseIcsBusy(parisRaw, localDay(paris))[0]).toMatchObject({ start: localMinutes(paris), end: localMinutes(paris) + 60 });

    const windows = calendar(event("DTSTART;TZID=Romance Standard Time:20261214T093000",
      "DTEND;TZID=Romance Standard Time:20261214T103000", "SUMMARY:Atelier"));
    expect(parseIcsBusy(windows, DAY)[0]).toEqual({ label: "Atelier", start: 570, end: 630 });
  });

  it("never blocks holidays, cancelled or free events", () => {
    const raw = calendar(
      event("DTSTART;VALUE=DATE:20261214", "DTEND;VALUE=DATE:20261215", "SUMMARY:Anniversaire"),
      event("DTSTART:20261214T100000", "DTEND:20261214T110000", "STATUS:CANCELLED", "SUMMARY:Annul\u00e9"),
      event("DTSTART:20261214T110000", "DTEND:20261214T120000", "TRANSP:TRANSPARENT", "SUMMARY:Libre"),
    );
    expect(parseIcsBusy(raw, DAY)).toEqual([]);
  });

  it("expands simple RRULEs for the target day only, respecting UNTIL and EXDATE", () => {
    const daily = calendar(event("DTSTART:20261212T080000", "DTEND:20261212T083000",
      "RRULE:FREQ=DAILY;INTERVAL=2;UNTIL=20261216T000000Z", "SUMMARY:Stand-up"));
    expect(parseIcsBusy(daily, "2026-12-14").map((slot) => slot.start)).toEqual([480]);
    expect(parseIcsBusy(daily, "2026-12-15")).toEqual([]);
    expect(parseIcsBusy(daily, "2026-12-18")).toEqual([]);

    const weekly = calendar(event("DTSTART:20261207T170000", "DTEND:20261207T180000",
      "RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "EXDATE:20261216T170000", "SUMMARY:Yoga"));
    expect(parseIcsBusy(weekly, "2026-12-16")).toEqual([]);
    expect(parseIcsBusy(weekly, "2026-12-21").map((slot) => slot.start)).toEqual([1020]);
  });

  it("caps, sorts and deduplicates busy slots at 24", () => {
    const events = Array.from({ length: 30 }, (_, index) => {
      const hour = 8 + Math.floor(index / 2);
      const minute = index % 2 ? 30 : 0;
      return event(`DTSTART:20261214T${pad(hour)}${pad(minute)}00`, `DTEND:20261214T${pad(hour)}${pad(minute + 10)}00`, `SUMMARY:R${index}`);
    });
    const slots = parseIcsBusy(calendar(...events), DAY);
    expect(slots).toHaveLength(24);
    expect(slots.every((slot, index) => index === 0 || slots[index - 1]!.start <= slot.start)).toBe(true);
    expect(parseIcsBusy(calendar(events[0]!, events[0]!), DAY)).toHaveLength(1);
  });

  it("builds a ready calendar source whose excerpt parses as a real $dayBusy", () => {
    const raw = calendar(event("DTSTART:20261214T090000", "DTEND:20261214T100000", "SUMMARY:Atelier"));
    const { source, excerpts } = readIcsSource({
      ownerWorkspaceId: "ws-day", title: "agenda.ics", rawText: raw, sizeBytes: raw.length, targetDate: DAY, lang: "en",
    });
    expect(source.kind).toBe("text");
    expect(source.mimeType).toBe("text/calendar");
    expect(source.rowCount).toBe(1);
    expect(source.rawText).toBe(raw);
    expect(excerpts[0]?.text).toBe("09:00-10:00 Atelier");
    expect(excerpts[0]?.selected).toBe(true);

    const restored = readDay({
      $dayDate: DAY, $dayStart: "09:00", $dayTasks: "30 Focus",
      $dayBusy: busyText([{ label: "Atelier", start: 540, end: 600 }]),
    });
    expect(restored.busy[0]).toMatchObject({ label: "Atelier", start: 540, end: 600 });
  });
});
