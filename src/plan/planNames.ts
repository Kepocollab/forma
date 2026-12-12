import { foldKey } from "./planTokens";

const ICON_RULES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["scan", ["cadrage", "cadre", "brief", "scope", "scoping", "recherche", "research", "discovery", "analyse", "analysis", "audit", "kickoff"]],
  ["box", ["prototype", "proto", "maquette", "design", "conception", "build", "mvp", "developpement", "dev", "development", "code"]],
  ["flask-conical", ["test", "tests", "qa", "recette", "validation", "beta", "testing", "review", "revue"]],
  ["clapperboard", ["film", "video", "tournage", "trailer", "teaser", "montage", "storyboard", "clip"]],
  ["flag", ["sortie", "lancement", "launch", "release", "livraison", "delivery", "golive", "jalon", "milestone"]],
  ["megaphone", ["communication", "marketing", "campagne", "campaign", "presse", "press", "annonce"]],
  ["pen-line", ["redaction", "contenu", "content", "copy", "writing", "texte", "doc", "documentation"]],
  ["users", ["formation", "training", "atelier", "workshop", "equipe", "team", "recrutement", "hiring"]],
];

export const PLAN_ICONS = ["scan", "box", "flask-conical", "clapperboard", "flag", "megaphone", "pen-line", "users", "circle-dot"] as const;
export type PlanIcon = (typeof PLAN_ICONS)[number];

export function iconForName(name: string): PlanIcon {
  const words = foldKey(name).split(/[^a-z0-9]+/).filter(Boolean);
  for (const [icon, keys] of ICON_RULES) {
    if (words.some((word) => keys.includes(word) || keys.includes(word.replace(/s$/, "")))) return icon as PlanIcon;
  }
  return "circle-dot";
}

/** Stable ASCII id from a display name; duplicates get -2, -3… */
export function slugId(name: string, taken: ReadonlySet<string>): string {
  const base = foldKey(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "tache";
  let id = base;
  let n = 2;
  while (taken.has(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  return id;
}

/** "tests-utilisateurs" → "TestsUtilisateurs" for $state names ($dTestsUtilisateurs). */
export function pascal(id: string): string {
  return id.split("-").filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
}
