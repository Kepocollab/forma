import { describe, expect, it } from "vitest";
import { asksForVerticalDays, hasVerticalDayControl } from "./verticalIntent";

const shape = 'meter = DayMeasure("Durée", $days, 30, "fr")';
const valid = 'root = Surface([meter])\n$days = 2\n' + shape;

describe("the user's vertical day chart", () => {
  it.each([
    "Fais moi un espace ou je peux manipulé un graphique de haut en bas poir ajouter des jours",
    "Let me drag the vertical bar to add or remove days.",
    "Graphique vertical : je veux retirer des jours en glissant.",
  ])("detects explicit interaction in %s", request => expect(asksForVerticalDays(request)).toBe(true));
  it.each([
    "Make me a day planner with a chart.",
    "Slide a timeline with 7 days.",
    "Je veux une barre verticale pour régler un niveau audio.",
    "Je veux ajouter des jours, sans graphique vertical.",
  ])("does not divert a different intention: %s", request => expect(asksForVerticalDays(request)).toBe(false));
  it("requires a reachable, writable measure, not a component mentioned in a title", () => {
    expect(hasVerticalDayControl(valid)).toBe(true);
    expect(hasVerticalDayControl(valid.replace("[meter]", "[header]") + '\nheader = SurfaceHeader("DayMeasure")')).toBe(false);
    expect(hasVerticalDayControl(valid.replace("$days = 2", '$days = "2"'))).toBe(false);
    expect(hasVerticalDayControl(valid.replace(shape, shape.replace("$days", "2")))).toBe(false);
  });
});
