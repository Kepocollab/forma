import { describe, expect, it } from "vitest";
import {
  clauseConnector, dayFacts, moneyFacts, overFacts, projectFacts, projectName, sentenceText, sentenceStart,
} from "./todaySentence";

const flat = (text: string) => text.replace(/[\u00A0\u202F\u2009]/gu, " ");
const MINUTE = { noon: 720, evening: 1080 };

describe("one fact per space, written to join", () => {
  it("states the finish, the overrun and the closed day without a workspace title", () => {
    expect(dayFacts("ok", MINUTE.evening - 20, MINUTE.evening, "en"))
      .toEqual({ fact: "you can finish by 17:40", lead: "you can finish by 17:40" });
    expect(dayFacts("ok", MINUTE.evening - 20, MINUTE.evening, "fr").fact).toBe("vous pouvez finir à 17:40");
    expect(dayFacts("late", MINUTE.evening + 25, MINUTE.evening, "en").fact).toBe("you’re 25 min over by 18:00");
    expect(dayFacts("late", MINUTE.evening + 25, MINUTE.evening, "fr").fact).toBe("vous finissez 25 min après 18:00");
    expect(dayFacts("done", MINUTE.evening, MINUTE.evening, "en").fact).toBe("your day is done");
    expect(dayFacts("done", MINUTE.evening, MINUTE.evening, "fr").fact).toBe("votre journée est terminée");
  });

  it("keeps a balance whole from ten up and the cents below ten", () => {
    expect(moneyFacts(1800, "EUR", "en")).toEqual({
      fact: "have €18 safe to spend today", lead: "you have €18 safe to spend today",
    });
    expect(moneyFacts(4328, "EUR", "en")?.fact).toBe("have €43 safe to spend today");
    const small = moneyFacts(840, "EUR", "en");
    expect(small).toEqual({ fact: "have €8.40 safe to spend today", lead: "you have €8.40 safe to spend today", cents: ".40" });
    expect(small!.fact).toContain(small!.cents!);
    expect(moneyFacts(840, "EUR", "fr")).toMatchObject({ cents: ",40" });
    expect(moneyFacts(840, "EUR", "fr")?.fact).toMatch(/^avoir 8,40\s€ disponibles aujourd’hui$/u);
    expect(moneyFacts(Number.NaN, "EUR", "en")).toBeNull();
    expect(moneyFacts(1800, "", "en")).toBeNull();
  });

  it("states an overrun instead of hiding it", () => {
    expect(overFacts(4200, "EUR", "en")).toMatchObject({ fact: "you’re €42 over budget", lead: "you’re €42 over budget" });
    expect(overFacts(4200, "EUR", "fr")?.fact).toMatch(/^vous dépassez le budget de 42\s€$/u);
    expect(overFacts(0, "EUR", "en")).toBeNull();
    expect(overFacts(Number.NaN, "EUR", "en")).toBeNull();
  });

  it("names a project with its article and never keeps a synthetic prefix", () => {
    expect(projectName("Example · launch", "en")).toBe("the launch");
    expect(projectName("Exemple · lancement", "fr")).toBe("le lancement");
    expect(projectName("Website launch", "en")).toBe("the website launch");
    expect(projectName("The website launch", "en")).toBe("the website launch");
    expect(projectName("IBM plan", "en")).toBe("the IBM plan");
    expect(projectName("L’atelier", "fr")).toBe("l’atelier");
    expect(projectName("  ", "fr")).toBe("le projet");
  });
});

describe("the project date is never cut", () => {
  it("holds a future release and dates a finished one", () => {
    expect(projectFacts("Example · launch", "January 11", true, "en").fact)
      .toBe("the launch still holds January 11");
    expect(projectFacts("Exemple · lancement", "11 janvier", true, "fr").fact)
      .toBe("le lancement tient toujours le 11 janvier");
    expect(projectFacts("Website launch", "November 3", false, "en").fact)
      .toBe("the website launch ends November 3");
    expect(projectFacts("Lancement du site", "3 novembre", false, "fr").fact)
      .toBe("le lancement du site se termine le 3 novembre");
  });

  it("shortens a long name to protect the date", () => {
    const long = projectFacts("Ä".repeat(300), "December 24", true, "en");
    expect(long.fact.length).toBeLessThanOrEqual(48);
    expect(long.fact).toContain("…");
    expect(long.fact).toContain("still holds December 24");
    const veryLongDate = projectFacts("Launch", "Wednesday, December 24, 2026", true, "en");
    expect(veryLongDate.fact).toContain("Wednesday, December 24, 2026");
  });
});

describe("the sentence itself", () => {
  const day = { fact: "you can finish by 17:40", lead: "you can finish by 17:40" };
  const money = { fact: "have €18 safe to spend today", lead: "you have €18 safe to spend today" };
  const project = { fact: "the launch still holds January 11", lead: "the launch still holds January 11" };

  it("opens with one capital and closes with one full stop", () => {
    expect(sentenceText([day], "en")).toBe("You can finish by 17:40.");
    expect(sentenceText([money], "en")).toBe("You have €18 safe to spend today.");
    expect(sentenceText([project], "en")).toBe("The launch still holds January 11.");
    expect(sentenceStart("  you  can  ")).toBe("You can");
    expect(sentenceText([], "en")).toBe("");
  });

  it("joins two and three facts with inline connectors", () => {
    expect(flat(sentenceText([day, project], "en")))
      .toBe("You can finish by 17:40 and the launch still holds January 11.");
    const french = sentenceText([
      { fact: "vous pouvez finir à 17:40", lead: "vous pouvez finir à 17:40" },
      { fact: "avoir 18\u202F€ disponibles aujourd’hui", lead: "vous avez 18\u202F€ disponibles aujourd’hui" },
    ], "fr");
    expect(flat(french)).toBe("Vous pouvez finir à 17:40 et avoir 18 € disponibles aujourd’hui.");
    const three = sentenceText([day, money, project], "en");
    expect(flat(three)).toBe(
      "You can finish by 17:40, have €18 safe to spend today, and the launch still holds January 11.",
    );
    expect(three.endsWith(".")).toBe(true);
    expect(three.match(/\./gu)).toHaveLength(1);
    expect(flat(three)).not.toContain(",,");
  });

  it("uses French connectors and a narrow no-break space before the last clause", () => {
    const french = sentenceText([
      { fact: "vous pouvez finir à 17:40", lead: "vous pouvez finir à 17:40" },
      { fact: "avoir 18\u202F€ disponibles aujourd’hui", lead: "vous avez 18\u202F€ disponibles aujourd’hui" },
      { fact: "le lancement tient toujours le 11 janvier", lead: "le lancement tient toujours le 11 janvier" },
    ], "fr");
    expect(french).toContain(", et\u00A0le lancement");
    expect(flat(french)).toBe(
      "Vous pouvez finir à 17:40, avoir 18 € disponibles aujourd’hui, et le lancement tient toujours le 11 janvier.",
    );
  });

  it("wraps a connector with the clause it introduces", () => {
    expect(clauseConnector(0, 1, "en")).toBe("");
    expect(clauseConnector(1, 2, "en")).toBe(" and\u00A0");
    expect(clauseConnector(1, 2, "fr")).toBe(" et\u00A0");
    expect(clauseConnector(1, 3, "en")).toBe(", ");
    expect(clauseConnector(2, 3, "en")).toBe(", and\u00A0");
    expect(clauseConnector(2, 3, "fr")).toBe(", et\u00A0");
  });
});
