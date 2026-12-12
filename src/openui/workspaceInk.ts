const INKS = ["amber", "steel", "iris", "teal"] as const;
export type Ink = typeof INKS[number];

interface InkSource {
  id: string;
  scenarioId?: string | null;
  kind?: string;
  code?: string;
  ink?: Ink;
}

const families: Record<Ink, readonly string[]> = {
  amber: ["day", "planner", "sprint", "DayPlanner", "DayMeasure", "ReviewDeck"],
  steel: ["ledger", "subscriptions", "savings", "income", "travel", "allocation", "MonthlyLedger", "BudgetSplit", "EnvelopeBoard"],
  iris: ["project", "manual-project", "plan", "running", "storyboard", "film", "ProjectPlan", "StoryBoard", "TimelineBoard", "MarkupBoard"],
  teal: ["quotes", "evidence", "laptop", "laptop-checklist", "cities", "place-board", "rent-vs-buy",
    "QuoteDecision", "EvidenceGrid", "WeightedMatrix", "ComparisonBoard", "PlaceBoard"],
};

function family(name?: string | null): Ink | undefined {
  return name ? INKS.find(ink => families[ink].includes(name)) : undefined;
}

/** Never use display copy, list order or the currently selected view as an identity. */
export function workspaceInk({ id, scenarioId, kind, code, ink }: InkSource): Ink {
  const known = INKS.find(key => key === ink) ?? family(scenarioId) ?? family(kind);
  if (known) return known;
  if (code) {
    // Match declarations, not mentions of component names inside a prompt or title.
    const found = new Set<Ink>();
    for (const match of code.matchAll(/^[ \t]*[\w$]+[ \t]*=[ \t]*(\w+)\(/gm)) {
      const matchInk = family(match[1]);
      if (matchInk) found.add(matchInk);
    }
    if (found.size === 1) return found.values().next().value!;
  }
  // Old, mixed and custom programs without a known activity still share a stable preview.
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return INKS[(hash >>> 0) % INKS.length]!;
}
