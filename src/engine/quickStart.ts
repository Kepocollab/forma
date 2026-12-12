import type { EverydayTool } from "./homePreview";

// Exact short requests only. A duration, amount or name belongs to the parser.
const starts: [EverydayTool, RegExp][] = [
  ["day", /^(?:(?:planifi[eê]|organise|organiser|preparer?|planifier|gere|gerer) )?(?:(?:ma|la|une) )?journee(?: de travail)?$/],
  ["day", /^(?:(?:plan|organize|organise|schedule) )?(?:my |a )?day$/],
  ["ledger", /^(?:(?:suivre|gerer|gere|suivre le montant de|ajouter) )?(?:(?:mes|mon|les|le) )?(?:comptes|depenses|budget (?:mensuel|du mois))(?: du mois| mensuelles)?$/],
  ["ledger", /^(?:track |manage )?(?:my )?(?:monthly )?(?:spending|expenses|accounts|monthly budget)$/],
  ["project", /^(?:(?:planifier?|organiser?|creer?|nouveau|planning (?:de|du)) )?(?:(?:mon|un|le) )?(?:nouveau )?projet$/],
  ["project", /^(?:(?:plan|start|create|organize) )?(?:my |a )?(?:new )?project(?: plan)?$/],
  ["quotes", /^(?:(?:comparer?|comparaison de|analyser?) )?(?:(?:mes|les|des|deux) )?(?:devis|offres)$/],
  ["quotes", /^(?:compare |review )?(?:my |two )?(?:offers|quotes|estimates)$/],
];

export function quickStart(input: string): EverydayTool | undefined {
  const clean = input.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[.!? ]+$/, "").replace(/\s+/g, " ").replace(/^(?:je veux |je voudrais |please |i want to )/, "");
  return starts.find(([, pattern]) => pattern.test(clean))?.[0];
}
