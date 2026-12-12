import { describe, expect, it } from "vitest";
import { parseDayPrompt } from "./prompt";
import { scheduleDay } from "./schedule";

const today = "2026-12-12";
const parse = (prompt: string) => parseDayPrompt(prompt, today);

describe("Day intent", () => {
  it("recognises the French brief including the real blocked time and question", () => {
    const day = parse("Je dois poster ma démo à 18 h. Il est 15 h. Montage 90 min, sous-titres 30 min, export 25 min, publication 10 min. Je suis en réunion de 16 h à 16 h 30. Est-ce que ça passe ?");
    expect(day).toMatchObject({
      start: 900, deadline: 1080, date: today, lang: "fr", split: true,
      tasks: [
        { minutes: 90, label: "Montage" }, { minutes: 30, label: "Sous-titres" },
        { minutes: 25, label: "Export" }, { minutes: 10, label: "Publication" },
      ],
      busy: [{ label: "Réunion", start: 960, end: 990 }],
    });
    expect(scheduleDay(day!)).toMatchObject({ finish: 1085, available: 150, required: 155 });
  });

  it("uses a 12-hour clock, a different word order and decimal hours", () => {
    const day = parse("It's 9:15 am. Send by noon tomorrow. Edit 1.5 hours, 30 min for review and send 5 mins. Meeting from 10 AM to 10:20 AM.");
    expect(day).toMatchObject({
      start: 555, deadline: 720, date: "2026-12-13", lang: "en", split: true,
      tasks: [{ label: "Edit", minutes: 90 }, { label: "Review", minutes: 30 }, { label: "Send", minutes: 5 }],
      busy: [{ start: 600, end: 620 }],
    });
    expect(scheduleDay(day!)).toMatchObject({ finish: 700, available: 145, required: 125 });
  });

  it("distinguishes a work window from two meetings and an hour-long task", () => {
    const day = parse("Demain, je travaille de 08h30 à 11h30. Réunion 9h-9h15, rdv 10:45–11:00. Lecture 1h10, trajet 20 min. Sans interruption.");
    expect(day).toMatchObject({
      start: 510, deadline: 690, date: "2026-12-13", split: false,
      busy: [{ start: 540, end: 555 }, { start: 645, end: 660 }],
      tasks: [{ minutes: 70 }, { minutes: 20 }],
    });
    expect(scheduleDay(day!)).toMatchObject({ finish: 645, available: 150 });
  });

  it("keeps labels on minute-first tasks and recognises dates and 1h30 min", () => {
    const day = parse("Le 18 décembre 2026 de 14h à 16h, 1 h 30 min de recherche puis 15 min de relecture.");
    expect(day).toMatchObject({
      start: 840, deadline: 960, date: "2026-12-18",
      tasks: [{ minutes: 90, label: "Recherche" }, { minutes: 15, label: "Relecture" }],
    });
  });

  it("parses PM hours including a lunch break after noon without confusing durations", () => {
    const day = parse("2027-01-01. Start at 12 pm. Deadline 4:30 pm. Lunch 12:15 pm-1 pm. Writing 2h, edits 45min.");
    expect(day).toMatchObject({
      start: 720, deadline: 990, date: "2027-01-01", lang: "en", busy: [{ start: 735, end: 780 }],
      tasks: [{ minutes: 120, label: "Writing" }, { minutes: 45, label: "Edits" }],
    });
  });

  it("leaves a missing or invalid constraint to the user", () => {
    expect(parse("À livrer avant 17h, correction 20 min.")).toMatchObject({ start: null, deadline: 1020 });
    expect(parse("Il est 15h. Lire 35 min, écrire 45 min.")).toMatchObject({ start: 900, deadline: null });
    expect(parse("Il est 16h, fin à 18:75. Transport 20min.")).toMatchObject({ start: 960, deadline: null });
    expect(parse("From 3 pm to 6 pm. Meeting at 4 pm. Revision 45 min.")).toMatchObject({ busy: [{ start: 960, end: null }] });
  });

  it("uses a meeting length when the end is given as a duration", () => {
    const day = parse("Il est 15h. Je dois rendre le dossier avant 18h. Appel à 16h pour 30 min. Rédaction 2 h, envoi 15 min.");
    expect(day).toMatchObject({
      start: 900, deadline: 1080, busy: [{ start: 960, end: 990 }],
      tasks: [{ label: "Rédaction", minutes: 120 }, { label: "Envoi", minutes: 15 }],
    });
  });

  it("keeps explicitly unknown and negative durations open", () => {
    const day = parse("De 9h à 12h. Révision 45 min, scan : ?, correction -15 min.");
    expect(day?.tasks).toEqual([
      { label: "Révision", minutes: 45 }, { label: "Scan", minutes: null }, { label: "Correction", minutes: null },
    ]);
    expect(scheduleDay(day!)).toMatchObject({ ready: false, issue: "task" });
  });

  it("handles English date ranges without inferring the time zone", () => {
    const day = parse("Tomorrow from 3 to 6 pm. Writing 1h 15min. Meeting 3:30 to 4 pm.");
    expect(day).toMatchObject({ start: 900, deadline: 1080, busy: [{ start: 930, end: 960 }] });
  });

  it("keeps a bare list with French clock punctuation in French", () => {
    const day = parse("15h–18h, lecture 50 min, recherche 40 min. Pause 16h-16h30");
    expect(day).toMatchObject({ lang: "fr", start: 900, deadline: 1080 });
  });

  it("does not mistake the full workday for an adjacent meeting", () => {
    const day = parse("Demain de 9h à 17h avec réunion entre 10h et 11h, analyse 90 min et appel 20 min");
    expect(day).toMatchObject({
      start: 540, deadline: 1020, busy: [{ label: "Réunion", start: 600, end: 660 }],
      tasks: [{ label: "Analyse", minutes: 90 }, { label: "Appel", minutes: 20 }],
    });
  });

  it("separates adjacent ranges for a blocked slot and a work window", () => {
    const day = parse("I am free from 10:00 to 12:00 except for a call 10:30–10:45. Edit 90 min, publish 20 min.");
    expect(day).toMatchObject({ start: 600, deadline: 720, busy: [{ start: 630, end: 645 }] });
    expect(scheduleDay(day!)).toMatchObject({ available: 105, finish: 725 });
  });

  it("keeps a natural-language task name free of duration verbs", () => {
    const day = parse("It's 2p.m. We need to finish by 5:30p.m. Writing takes 80 minutes, review takes 20 minutes.");
    expect(day).toMatchObject({
      start: 840, deadline: 1050, lang: "en",
      tasks: [{ label: "Writing", minutes: 80 }, { label: "Review", minutes: 20 }],
    });
  });

  it("does not count the work window a second time as a task", () => {
    const day = parse("Il est 14h. Fin à 17h. Je dispose de 3 h pour réussir. Écriture 2 h, présentation 30 min.");
    expect(day?.tasks).toEqual([{ label: "Écriture", minutes: 120 }, { label: "Présentation", minutes: 30 }]);
  });

  it("keeps a missing end open for a single timed appointment", () => {
    const day = parse("De 14h à 18h. Réunion 16h. Export 30 min.");
    expect(day).toMatchObject({ busy: [{ start: 960, end: null }], tasks: [{ label: "Export", minutes: 30 }] });
  });

  it("does not mistake two duration-only tasks for a window", () => {
    expect(parse("Montage 1h et 1h30 de relecture, écrire 30 min.")).toBeNull();
  });

  it("asks the user to resolve competing deadlines", () => {
    const day = parse("Début 15h. Livraison à 17h ou 18h. Lecture 30 min.");
    expect(day).toMatchObject({ start: 900, deadline: null, tasks: [{ label: "Lecture", minutes: 30 }] });
  });

  it("keeps a missing duration in the middle of a task list open", () => {
    const day = parse("De 14h à 16h. Montage 90 min, sous-titres, export 15 min, publication 5 min.");
    expect(day?.tasks).toEqual([
      { label: "Montage", minutes: 90 }, { label: "Sous-titres", minutes: null },
      { label: "Export", minutes: 15 }, { label: "Publication", minutes: 5 },
    ]);
  });

  it("never substitutes today's date for an explicitly impossible day", () => {
    expect(parse("Le 30 février 2027 de 10h à 12h. Révisions 30 min.")?.date).toBe("");
    expect(parse("2027-02-29 from 10:00 to noon. Read 30 min.")?.date).toBe("");
  });

  it("does not schedule the fractional tail of a duration as a standalone task", () => {
    expect(parse("De 9h à 11h. Lecture 30,5 minutes, écriture 15 min.")?.tasks[0]).toEqual({
      label: "Lecture", minutes: null,
    });
  });

  it.each([
    "Daily planner",
    "Plan a 5 week launch. Design 5 days, build 3 days, release at 10:00.",
    "Je cours 45 min tous les deux jours et je nage 30 min le dimanche.",
    "Montage 1 h, sous-titres 30 min, export 25 min.",
    "Compare les délais de livraison de 3 à 5 jours",
    "Running 30 min and yoga 40 min. Completed 2 of 5.",
    "Je dois livrer à 18h.",
    "I have 3 hours to plan a trip.",
  ])("defers prompts without an hourly task list such as %s", (text) => {
    expect(parse(text)).toBeNull();
  });
});
