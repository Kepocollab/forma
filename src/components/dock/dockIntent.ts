import type { ContextLang } from "@/context/types";
import type { StreamMode } from "@/engine/types";

export function dockIntent(code: string, lang: ContextLang, mode: StreamMode) {
  const fr = lang === "fr";
  if (code.includes("DayPlanner(")) return fr
    ? { label: "Ajuster ma journée", hint: "Début à 10 h 30" }
    : { label: "Adjust my day", hint: "Start at 10:30 am" };
  if (code.includes("MonthlyLedger(")) return fr
    ? { label: "Mettre à jour", hint: "Budget à 750" }
    : { label: "Update spending", hint: "Set budget to 750" };
  if (code.includes("QuoteDecision(")) return fr
    ? { label: "Ajuster mes devis", hint: "Sous 3 jours" }
    : { label: "Update quotes", hint: "Within 3 days" };
  if (code.includes("EvidenceGrid(")) return fr
    ? { label: "Ajouter des mesures", hint: "Nom, prix ou mesure" }
    : { label: "Add measurements", hint: "Name, price or result" };
  if (code.includes("ProjectPlan(")) return fr
    ? { label: "Ajuster le planning", hint: "Colle un changement de délai" }
    : { label: "Adjust schedule", hint: "Paste a schedule change" };
  if (code.includes("AssignmentBoard(")) return fr
    ? { label: "Modifier la répartition", hint: "Ajoute le choix du menu pour chaque personne." }
    : { label: "Edit assignments", hint: "Add a menu choice for each person." };
  if (mode === "live") return fr
    ? { label: "Modifier avec l’IA", hint: "Que veux-tu modifier ?" }
    : { label: "Edit with AI", hint: "What should change?" };
  return fr ? { label: "Modifier l’espace", hint: "Que veux-tu modifier ?" }
    : { label: "Edit this space", hint: "What should change?" };
}
