const oldButton = 'checklistButton = ActionButton("Turn this into a checklist", "primary", @ToAssistant("Plan a shorter version of today with a checklist", { scenario: "planner" }))';

/** Older saved day planners contained this built-in promotion. Don't rewrite user storage. */
export function withoutRetiredPromotion(code: string): string {
  const match = /^root = Surface\(\[header, metrics, controls, actions\]\)$/m;
  if (!match.test(code) || !code.split(/\r?\n/).includes(oldButton) || !/^actions = ActionStrip\(\[checklistButton\]\)$/m.test(code)) return code;
  const lines = code.split(/\r?\n/);
  if (lines.filter(line => /=.*\b(actions|checklistButton)\b/.test(line)).length !== 2) return code;
  return lines.filter(line => line !== oldButton && line !== "actions = ActionStrip([checklistButton])").join("\n")
    .replace(match, "root = Surface([header, metrics, controls])");
}
