/** A fictional local Git repository for the demo. Everything here is invented. */
export const GIT_REPO = "portfolio-site";

export const GIT_WORDS = /\b(git|commits?|branches?|merge|diff|stash|rebase|modifs?|modifications?|staged?)\b/i;

export function gitContext(): string {
  return [
    `Dépôt local « ${GIT_REPO} », branche courante : feature/etude-lumen (2 commits en avance sur origin, 0 en retard).`,
    "Fichiers modifiés non commités : src/pages/index.astro, src/content/lumen.md. Non suivi : public/lumen-cover.webp.",
    "Stash : 1 entrée « wip: mode sombre » (il y a 5 jours).",
    "Derniers commits :",
    "- a41c9e2 (hier) feat: étude de cas Lumen — première version",
    "- 7d02b11 (hier) fix: marges mobiles de la grille projets",
    "- 3fe8a50 (il y a 3 jours) chore: mise à jour d'Astro",
    "- c19b7d4 (il y a 6 jours) feat: page contact",
    "Autres branches : main, feature/mode-sombre (12 jours sans commit).",
  ].join("\n");
}
