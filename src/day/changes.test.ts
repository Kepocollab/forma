import { describe, expect, it } from "vitest";
import { parseDayChange } from "./changes";
import { buildDayProgram, daySummary, readDay } from "./program";
import { localToday } from "./clock";

const state = buildDayProgram("2026-12-10. Il est 15h. Livraison à 18h. Montage 90 min, sous-titres 30 min, export 25 min, publication 10 min. Réunion de 16h à 16h30.")!.initialState;
const twice = { ...state, $dayBusy: "16:00-16:30 Réunion|17:00-17:15 Réunion" };
const ask = (text: string, previous = state) => parseDayChange(text, previous, "2026-12-12");
const preview = (text: string, previous = state) => readDay({ ...previous, ...ask(text, previous)?.changes });

describe("Daily revisions", () => {
  it("uses the current local day for tomorrow, retaining the chosen durations", () => {
    expect(localToday(new Date(2026, 11, 12, 0, 5))).toBe("2026-12-12");
    expect(ask("Décaler à demain")?.changes).toEqual({ $dayDate: "2026-12-13" });
    expect(ask("Reprends ce planning aujourd’hui")?.changes).toEqual({ $dayDate: "2026-12-12" });
    expect(ask("Move to 2027-01-03")?.changes).toEqual({ $dayDate: "2027-01-03" });
    expect(ask("Reporte au 23 décembre 2026")?.changes).toEqual({ $dayDate: "2026-12-23" });
  });

  it.each(["Montage 75 min", "Le montage passe à 75 minutes.", "Réduis le montage de 15 min.", "Montage 1h15"])("updates only one task via %s", (text) => {
    const patch = ask(text);
    expect(patch?.changes).toEqual({ $dayTasks: "75 Montage|30 Sous-titres|25 Export|10 Publication" });
    expect(patch?.summary).toContain("75 min");
    expect(daySummary({ ...state, ...patch?.changes })).toContain("17:50");
    expect(daySummary(state)).toContain("18:05");
  });

  it("handles English assignment, adjustments and missing input without guessing", () => {
    const en = { ...state, $dayLang: "en", $dayTasks: "90 Edit|? Review" };
    expect(preview("Set review to 15 min", en).tasks[1]).toEqual({ label: "Review", minutes: 15 });
    expect(preview("Add 10 minutes to edit", en).tasks[0]?.minutes).toBe(100);
    expect(ask("Add 10 minutes to review", en)).toBeNull();
  });

  it("adjusts the clock without fabricating a date or task", () => {
    expect(ask("Début à 14h30")?.changes).toEqual({ $dayStart: "14:30" });
    expect(ask("Repousse la limite à 18:15")?.changes).toEqual({ $dayDeadline: "18:15" });
    expect(ask("Deadline 7 PM")?.changes).toEqual({ $dayDeadline: "19:00" });
    expect(ask("Commence à 19h")).toBeNull();
  });

  it("revises the confirmed meeting range, preserving the original in memory", () => {
    const patch = ask("Réunion de 16 h à 17 h");
    expect(patch?.changes).toEqual({ $dayBusy: "16:00-17:00 Réunion" });
    expect(patch?.summary).toContain("16:00–16:30");
    expect(daySummary({ ...state, ...patch?.changes })).toContain("18:35");
    expect(ask("Réunion de 16 h à 17 h", { ...state, ...patch?.changes })).toBeNull();
  });

  it.each(["Décale la réunion de 16h à 17h", "Déplace la réunion à 17h", "La réunion de 16h passe à 17h", "Décale la réunion de 60 min"])("shifts the same meeting via %s", (text) => {
    expect(ask(text)?.changes).toEqual({ $dayBusy: "17:00-17:30 Réunion" });
  });

  it("rejects ambiguous targets and honours explicit ones", () => {
    expect(ask("Annule la réunion", twice)).toBeNull();
    expect(ask("Déplace la réunion à 15h30", twice)).toBeNull();
    expect(ask("Retire la réunion de 16h", twice)?.changes).toEqual({ $dayBusy: "17:00-17:15 Réunion" });
    expect(ask("La réunion de 17h est annulée", twice)?.changes).toEqual({ $dayBusy: "16:00-16:30 Réunion" });
    expect(ask("Décale la réunion de 17h à 17h30", twice)?.changes).toEqual({ $dayBusy: "16:00-16:30 Réunion|17:30-17:45 Réunion" });
    expect(ask("Retire la réunion de 16h à 16h15", twice)).toBeNull();
  });

  it("adds a genuinely new busy slot and ignores a duplicate", () => {
    const en = { ...state, $dayLang: "en", $dayBusy: "16:00-16:30 Meeting" };
    const patch = ask("Add a call from 5 pm to 5:15 pm", en);
    expect(patch?.changes).toEqual({ $dayBusy: "16:00-16:30 Meeting|17:00-17:15 Call" });
    const updated = { ...en, ...patch?.changes };
    expect(ask("Add a call from 5 pm to 5:15 pm", updated)).toBeNull();
    expect(ask("Remove the meeting at 4 pm", updated)?.changes).toEqual({ $dayBusy: "17:00-17:15 Call" });
  });

  it("preserves an existing reversible trim on a repeated task value", () => {
    const trimmed = { ...state, $dayTasks: "85~90 Montage|25 Export" };
    expect(ask("Montage 85 min", trimmed)).toBeNull();
    expect(ask("Montage 75 min", { ...state, $dayTasks: "20 Montage|30 Montage" })).toBeNull();
  });

  it("keeps the name of a newly blocked period in the interface language", () => {
    const incoming = preview("Ajoute une réunion de 17h à 17h15");
    expect(incoming.busy[1]).toEqual({ label: "Réunion", start: 1020, end: 1035 });
  });

  it("does not turn a question or a conditional into a proposed deletion", () => {
    expect(ask("La réunion sera-t-elle annulée ?")).toBeNull();
    expect(ask("Ajoute une réunion annulée")).toBeNull();
    expect(ask("Décale la réunion de 16h à 16h30 si possible sinon annule")).toBeNull();
  });

  it.each([
    "Il faudrait s'organiser demain", "Ne décale pas la réunion", "Réunion demain à 14h", "Aucune réunion",
    "Montage 30 min et export 10 min", "Décale le montage à 17h", "Réunion de 20h à 19h",
    "Annule la réunion de 15h", "Retire la réunion de 15h30", "Montage 90 min",
    "Déplace à 2027-02-29", "Écris à mon collègue pour la réunion", "Is it sensible to trim 15 min?",
  ])("returns no patch on an ambiguous, unsupported, or repeated change %s", (text) => {
    expect(ask(text)).toBeNull();
  });
});
