import { describe, expect, it } from "vitest";
import { dayIntent } from "./dayIntent";

const today = "2026-12-14";

describe("dayIntent", () => {
  it("accepts timed tasks with a deadline", () => {
    const plan = dayIntent("Can I finish my video by 18:00? Editing 90 min, subtitles 30 min, export 25 min", today);
    expect(plan?.deadline).toBe(18 * 60);
    expect(plan?.tasks.length).toBeGreaterThanOrEqual(3);
  });
  it("accepts French requests", () => {
    expect(dayIntent("Je dois finir avant 18h : montage 90 min, sous-titres 30 min", today)).not.toBeNull();
  });
  it("rejects money, trips and bare durations", () => {
    expect(dayIntent("€4,500 Japan trip", today)).toBeNull();
    expect(dayIntent("45 min focus", today)).toBeNull();
    expect(dayIntent("Lisbon vs Tokyo vs Berlin", today)).toBeNull();
  });
  it("rejects a clock time without any timed task", () => {
    expect(dayIntent("Meeting at 15:00", today)).toBeNull();
  });
});
