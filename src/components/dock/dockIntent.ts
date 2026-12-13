import type { ContextLang } from "@/context/types";
import type { StreamMode } from "@/engine/types";

export function dockIntent(code: string, lang: ContextLang, mode: StreamMode) {
  const fr = lang === "fr";
  if (/^[ \t]*[\w$]+[ \t]*=[ \t]*PlaceBoard\s*\(/mu.test(code)) return fr
    ? { label: "Modifier les lieux", hint: "Quel lieu ajouter, remplacer ou retirer ?" }
    : { label: "Edit places", hint: "Which place should I add, replace or remove?" };
  if (code.includes("DayPlanner(")) return fr
    ? { label: "Ajuster ma journée", hint: "Que veux-tu modifier ?" }
    : { label: "Adjust my day", hint: "What should change?" };
  if (code.includes("MonthlyLedger(")) return fr
    ? { label: "Mettre à jour", hint: "Que veux-tu modifier ?" }
    : { label: "Update spending", hint: "What should change?" };
  if (code.includes("QuoteDecision(")) return fr
    ? { label: "Ajuster mes devis", hint: "Que veux-tu modifier ?" }
    : { label: "Update quotes", hint: "What should change?" };
  if (code.includes("EvidenceGrid(")) return fr
    ? { label: "Ajouter des mesures", hint: "Quelle mesure ajouter ?" }
    : { label: "Add measurements", hint: "What measurement should change?" };
  if (code.includes("ProjectPlan(")) return fr
    ? { label: "Ajuster le planning", hint: "Que veux-tu modifier ?" }
    : { label: "Adjust schedule", hint: "What should change?" };
  if (code.includes("AssignmentBoard(")) return fr
    ? { label: "Modifier la répartition", hint: "Quel champ veux-tu ajouter ?" }
    : { label: "Edit assignments", hint: "What field should be added?" };
  if (mode === "live") return fr
    ? { label: "Modifier avec l’IA", hint: "Que veux-tu modifier ?" }
    : { label: "Edit with AI", hint: "What should change?" };
  return fr ? { label: "Modifier l’espace", hint: "Que veux-tu modifier ?" }
    : { label: "Edit this space", hint: "What should change?" };
}
