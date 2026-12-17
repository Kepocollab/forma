/** A fictional GitHub account for the demo. Everything here is invented. */
export const GITHUB_HANDLE = "alex-martin-demo";

const REPOS = [
  { name: "portfolio-site", stars: 42, lang: "TypeScript", note: "Site perso (Astro). 2 PR ouvertes, 3 issues." },
  { name: "budget-cli", stars: 7, lang: "Rust", note: "Petit outil de budget en ligne de commande. CI en échec depuis le 12/12 (test de parsing CSV)." },
  { name: "design-tokens", stars: 118, lang: "JSON", note: "Tokens partagés de Pixelle. 1 PR en attente de review." },
];
const ACTIVITY = [
  "PR #14 portfolio-site « Ajout étude de cas Lumen » — ouverte, 2 commentaires de review à traiter.",
  "PR #15 portfolio-site « Mode sombre » — brouillon.",
  "PR #61 design-tokens « Couleurs d'alerte AA » — review demandée à Alex par @sam-k (exemple) il y a 3 jours.",
  "Issue #9 budget-cli « Les montants avec espace insécable cassent l'import » — ouverte, assignée à Alex.",
  "Issue #22 portfolio-site « Images lentes sur mobile » — ouverte.",
  "Notification : la CI de budget-cli échoue sur main (test csv::parses_french_amounts).",
];

export const GITHUB_WORDS = /\b(github|pull requests?|prs?|issues?|repos?|d[ée]p[oô]ts?|reviews?|ci|stars?)\b/i;

export function githubContext(): string {
  return [
    ...REPOS.map((r) => `- ${GITHUB_HANDLE}/${r.name} · ${r.lang} · ★${r.stars} — ${r.note}`),
    "",
    ...ACTIVITY.map((a) => `- ${a}`),
  ].join("\n");
}
