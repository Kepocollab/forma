/**
 * Offline entry is deliberately stricter than legacy template resolution.
 * A word in the subject of a sentence ("week", "today", "save") is not
 * the operation being requested. Don't let a topic choose a sample tool.
 */
export function preciseTemplate(id: string, normalized: string): boolean {
  normalized=normalized.normalize("NFD").replace(/\p{M}/gu, "");
  const both = (a: RegExp,b: RegExp) => a.test(normalized) && b.test(normalized);
  if (/\b(?:not|never|without|ni|sauf|sans|ne|pas)\b/u.test(normalized)) return false;
  switch (id) {
    case "rent-vs-buy":
      return both(/\b(?:rent(?:ing|al)?|lou(?:er|e)|location|loyer)\b/,/\b(?:buy(?:ing)?|ach(?:at|eter))\b/);
    case "subscriptions":
      return both(/\b(?:subscriptions?|abonnements?)\b/,/\b(?:monthly|mois|mensuel|cap|plafond|audit)\b/);
    case "travel":
      return both(/\b(?:trip|travel|stay|voyage|vacances|sejour)s?\b/u,/\b(?:budget|cost|spend|depenses|cout|prix)\b/u);
    case "laptop-checklist":
      return both(/\b(?:laptop|macbook|ordinateur)s?\b/,/\b(?:checklist|check list|avant achat)\b/);
    case "laptop":
      return both(/\b(?:laptops?|macbooks?|pc portable|ordinateurs?)\b/,/\b(?:compar(?:e|er|ez)|buy|acheter|choisir|pick)\b/);
    case "savings":
      return both(/\b(?:savings|saving|emergency fund|epargne|economies)\b/u,/\b(?:model|simulate|simule|project|calculer?|balance|runway|salaire|income|par mois)\b/);
    case "allocation":
      return both(/\b(?:portfolio|stocks|bonds|portefeuille|actions|obligations)\b/,/\b(?:allocation|allocate|rebalance|repartir|stress test)\b/u);
    case "sprint":
      return both(/\b(?:sprint|scrum|deep work)\b/,/\b(?:plan|build|capacity|workload|creer?|preparer?|planifier?|capacite|charge)\b/u);
    default: return false;
  }
}

// "For four days" can just as easily qualify a measurement, a journey or
// a calculation. A schedule needs a positive scheduling verb or noun.
export function asksForPlan(text: string): boolean {
  return /^(?:(?:please|help me|i need|i want|can you|could you)\s+)*(?:plan\b|(?:build|draft|design|create|prepare|give|make|a|an|my)\b[^.!?]*\b(?:schedule|timeline|plan)\b)/i.test(text);
}
