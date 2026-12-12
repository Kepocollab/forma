import { expect, it } from "vitest";
import { withoutRetiredPromotion } from "./legacyPrompts";

it("removes precisely the built-in checklist promotion, not customer actions", () => {
  const old = 'root = Surface([header, metrics, controls, actions])\nactions = ActionStrip([checklistButton])\nchecklistButton = ActionButton("Turn this into a checklist", "primary", @ToAssistant("Plan a shorter version of today with a checklist", { scenario: "planner" }))';
  expect(withoutRetiredPromotion(old)).toBe("root = Surface([header, metrics, controls])");
  const userAuthored = old.replace("Plan a shorter version of today with a checklist", "Make my checklist");
  expect(withoutRetiredPromotion(userAuthored)).toBe(userAuthored);
  const shared = old + '\nextras = ActionStrip([checklistButton])';
  expect(withoutRetiredPromotion(shared)).toBe(shared);
});
